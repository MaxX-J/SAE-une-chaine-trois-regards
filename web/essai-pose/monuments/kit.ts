// Kit des monuments détaillés (09/12, demande de Rahim : « un gros niveau de détail / fidélité
// pour les bâtiments importants »). Un monument est modélisé pièce par pièce dans son propre
// repère (u le long de son axe, v à sa gauche, z vers le haut depuis son sol), puis posé sur la
// ville. Le détail fin (remplages, balustrades ajourées, abat-sons, joints) est dessiné par le
// shader sur des pièces simples : beaucoup de détail pour peu de triangles.
import * as THREE from 'three';
import { glsl, versDonnees, B } from '../donnees';
import { GLSL_JOUR, GLSL_TETES, U_JOUR, U_TETES } from '../jour';

/** Matières : le shader choisit l'albedo et le motif selon ce numéro. */
export const M = {
  pierre: 0,
  sombre: 1, // embrasure, fond d'arcade
  lancette: 2, // baie gothique à deux lancettes et remplage
  rosace: 3,
  dalles: 4, // couverture en dalles de pierre, faible pente
  tuiles: 5,
  fer: 6,
  horloge: 7,
  porte: 8,
  balustrade: 9, // ajourée
  abatSon: 10, // baie de clocher, lames d'abat-son
  arcature: 11, // arcature aveugle
  cour: 12, // sol d'un cloître
  meurtriere: 13,
  fenetre: 14, // fenêtre carrée ordinaire
  arcade: 15, // arcade ouverte de cloître (fond sombre, arc brisé)
  romane: 16, // baie en plein cintre
} as const;

type V3 = [number, number, number];
type V2 = [number, number];

/** Repère d'un monument : origine (est, nord), angle de son axe depuis l'est, sol. */
export interface Pose {
  e0: number;
  n0: number;
  angle: number;
  z0: number;
}

export class Maille {
  pos: number[] = [];
  nor: number[] = [];
  mat: number[] = [];
  aux: number[] = [];
  index: number[] = [];
  private nv = 0;
  private c: number;
  private s: number;
  constructor(private p: Pose) {
    this.c = Math.cos(p.angle);
    this.s = Math.sin(p.angle);
  }
  /** repère du monument -> données */
  versDonnees(u: number, v: number, z: number): V3 {
    const e = this.p.e0 + this.c * u - this.s * v;
    const n = this.p.n0 + this.s * u + this.c * v;
    const [x, y] = versDonnees(e, n);
    return [x, y, this.p.z0 + z];
  }
  private dir(nu: number, nv: number, nz: number): V3 {
    const e = this.c * nu - this.s * nv;
    const n = this.s * nu + this.c * nv;
    const [x, y] = versDonnees(e, n);
    return [x, y, nz];
  }
  sommet(p: V3, n: V3, mat: number, aux: [number, number, number, number]) {
    this.pos.push(...this.versDonnees(p[0], p[1], p[2]));
    this.nor.push(...this.dir(n[0], n[1], n[2]));
    this.mat.push(mat);
    this.aux.push(...aux);
    return this.nv++;
  }

  /** Quadrilatère p0 p1 p2 p3 (p0→p1 = largeur, p0→p3 = hauteur), aux = (s, t, largeur, hauteur). */
  face(p0: V3, p1: V3, p2: V3, p3: V3, mat: number, n?: V3) {
    const a = sub(p1, p0);
    const b = sub(p3, p0);
    const w = len(a);
    const h = len(b);
    const nn = n ?? norm(cross(a, b));
    // pour la pierre, t = hauteur réelle (joints horizontaux, projecteurs)
    const pierre = mat === M.pierre || mat === M.sombre;
    const t = (p: V3, k: number) => (pierre ? p[2] : k);
    const i0 = this.sommet(p0, nn, mat, [0, t(p0, 0), w, h]);
    const i1 = this.sommet(p1, nn, mat, [w, t(p1, 0), w, h]);
    const i2 = this.sommet(p2, nn, mat, [w, t(p2, h), w, h]);
    const i3 = this.sommet(p3, nn, mat, [0, t(p3, h), w, h]);
    this.index.push(i0, i1, i2, i0, i2, i3);
  }

  tri(p0: V3, p1: V3, p2: V3, mat: number) {
    const n = norm(cross(sub(p1, p0), sub(p2, p0)));
    // coordonnées dans le plan : s horizontal le long de la face, t = hauteur (à plat : u, v)
    const plat = Math.abs(n[2]) > 0.9;
    const th = plat ? ([1, 0, 0] as V3) : norm([-n[1], n[0], 0]);
    const st = (p: V3): [number, number, number, number] =>
      plat ? [p[0], p[1], 1, 1] : [p[0] * th[0] + p[1] * th[1], p[2], 1, 1];
    const a = this.sommet(p0, n, mat, st(p0));
    const b = this.sommet(p1, n, mat, st(p1));
    const c = this.sommet(p2, n, mat, st(p2));
    this.index.push(a, b, c);
  }

  /** Mur plan de a à b (extérieur à droite) dont le contour est donné en (s, z) : s le long de
   *  a→b, z la hauteur. Les trous (même repère) sont percés. decal : avancée devant le mur. */
  murProfil(a: V2, b: V2, contour: V2[], mat: number = M.pierre, trous: V2[][] = [], decal = 0) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const d: V2 = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    const n: V3 = [d[1], -d[0], 0];
    const v2 = (q: V2[]) => q.map(([x, y]) => new THREE.Vector2(x, y));
    const c = v2(contour);
    const h = trous.map(v2);
    const tris = THREE.ShapeUtils.triangulateShape(c, h);
    const tous = [...c, ...h.flat()];
    const id = tous.map((p) =>
      this.sommet(
        [a[0] + d[0] * p.x + n[0] * decal, a[1] + d[1] * p.x + n[1] * decal, p.y],
        n,
        mat,
        [p.x, p.y, L, 1],
      ),
    );
    for (const [i, j, k] of tris) this.index.push(id[i!]!, id[j!]!, id[k!]!);
  }

  /** Portail à voussures dans le mur a→b : ordres de demi-largeurs rs (de la façade vers le fond),
   *  creusés sur la profondeur prof ; au fond, le tympan de pierre et les deux vantaux. */
  voussures(a: V2, b: V2, sc: number, rs: number[], prof: number, hp: number, z0 = 0) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const d: V2 = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    const n: V2 = [d[1], -d[0]];
    const P = (s: number, z: number, p: number): V3 => [
      a[0] + d[0] * s - n[0] * p,
      a[1] + d[1] * s - n[1] * p,
      z,
    ];
    const k = rs.length;
    for (let i = 0; i < k; i++) {
      const p0 = (prof * i) / k;
      const p1 = (prof * (i + 1)) / k;
      const o = contourArc(sc, rs[i]!, z0, hp);
      // intrados de l'ordre i (le contour tourne dans le sens horaire : l'intérieur est à droite)
      for (let j = 0; j + 1 < o.length; j++) {
        const [s0, t0] = o[j]!;
        const [s1, t1] = o[j + 1]!;
        const l = Math.hypot(s1 - s0, t1 - t0) || 1;
        const ns = (t1 - t0) / l;
        const nz = -(s1 - s0) / l;
        this.face(P(s0, t0, p0), P(s1, t1, p0), P(s1, t1, p1), P(s0, t0, p1), M.pierre, [
          d[0] * ns,
          d[1] * ns,
          nz,
        ]);
      }
      // front de l'ordre suivant (ou tympan au fond)
      const q = i + 1 < k ? contourArc(sc, rs[i + 1]!, z0, hp) : null;
      if (q)
        for (let j = 0; j + 1 < o.length; j++)
          this.face(
            P(o[j]![0], o[j]![1], p1),
            P(o[j + 1]![0], o[j + 1]![1], p1),
            P(q[j + 1]![0], q[j + 1]![1], p1),
            P(q[j]![0], q[j]![1], p1),
            M.pierre,
            [n[0], n[1], 0],
          );
    }
    // fond : tympan (pierre) et vantaux
    const r = rs[k - 1]!;
    const fond = contourArc(sc, r, z0, hp);
    const tris = THREE.ShapeUtils.triangulateShape(
      fond.map(([x, y]) => new THREE.Vector2(x, y)),
      [],
    );
    const id = fond.map(([s, z]) =>
      this.sommet(P(s, z, prof), [n[0], n[1], 0], M.pierre, [s, z, 1, 1]),
    );
    for (const [i, j, l] of tris) this.index.push(id[i!]!, id[j!]!, id[l!]!);
    const c = P(sc, z0, prof);
    this.decor(c[0], c[1], n, z0, 2 * r - 0.35, hp - 0.25, M.porte, 0.05);
  }

  /** Gâble : pignon de pierre ajouré par un arc brisé, en avant du mur a→b. */
  gable(
    a: V2,
    b: V2,
    sc: number,
    r: number,
    hp: number,
    z0: number,
    zSommet: number,
    saillie = 0.4,
    deborde = 0.7,
  ) {
    const arc = contourArc(sc, r, z0, hp).slice(1, -1);
    const g: V2 = [sc - r - deborde, z0 + hp];
    const dr: V2 = [sc + r + deborde, z0 + hp];
    const contour: V2[] = [g, ...arc, dr, [sc, zSommet]];
    this.murProfil(a, b, contour, M.pierre, [], saillie);
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const d: V2 = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    const n: V2 = [d[1], -d[0]];
    const P = (s: number, z: number, p: number): V3 => [
      a[0] + d[0] * s + n[0] * p,
      a[1] + d[1] * s + n[1] * p,
      z,
    ];
    // rampants et intrados
    const bord = (s0: number, t0: number, s1: number, t1: number) => {
      const l = Math.hypot(s1 - s0, t1 - t0) || 1;
      const ns = -(t1 - t0) / l;
      const nz = (s1 - s0) / l;
      this.face(P(s0, t0, 0), P(s1, t1, 0), P(s1, t1, saillie), P(s0, t0, saillie), M.pierre, [
        d[0] * ns,
        d[1] * ns,
        nz,
      ]);
    };
    bord(g[0], g[1], sc, zSommet);
    bord(sc, zSommet, dr[0], dr[1]);
    for (let j = 0; j + 1 < arc.length; j++)
      bord(arc[j + 1]![0], arc[j + 1]![1], arc[j]![0], arc[j]![1]);
    const top = P(sc, zSommet, saillie / 2);
    this.pyramide(
      top[0],
      top[1],
      0.55,
      zSommet - 0.3,
      zSommet + 1.6,
      M.pierre,
      Math.atan2(d[1], d[0]),
    );
  }

  /** Mur vertical de a à b (vu de l'extérieur, l'extérieur est à droite de a→b). */
  mur(a: V2, b: V2, z0: number, z1: number, mat: number = M.pierre) {
    const d = norm([b[0] - a[0], b[1] - a[1], 0]);
    const n: V3 = [d[1], -d[0], 0];
    this.face([a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1], [a[0], a[1], z1], mat, n);
  }

  /** Polygone (sens trigonométrique) extrudé de z0 à z1, avec un dessus plat (ou non). */
  prisme(
    poly: V2[],
    z0: number,
    z1: number,
    mat: number = M.pierre,
    dessus: number | null = M.pierre,
  ) {
    const k = poly.length;
    const ccw = aire(poly) > 0;
    for (let i = 0; i < k; i++) {
      const a = poly[i]!;
      const b = poly[(i + 1) % k]!;
      if (ccw) this.mur(a, b, z0, z1, mat);
      else this.mur(b, a, z0, z1, mat);
    }
    if (dessus !== null) this.dalle(poly, z1, dessus);
  }

  /** Surface horizontale (polygone) à la hauteur z, normale vers le haut. */
  dalle(poly: V2[], z: number, mat: number) {
    const tris = THREE.ShapeUtils.triangulateShape(
      poly.map(([u, v]) => new THREE.Vector2(u, v)),
      [],
    );
    for (const [a, b, c] of tris) {
      const pa = poly[a!]!;
      const pb = poly[b!]!;
      const pc = poly[c!]!;
      const ia = this.sommet([pa[0], pa[1], z], [0, 0, 1], mat, [pa[0], pa[1], 1, 1]);
      const ib = this.sommet([pb[0], pb[1], z], [0, 0, 1], mat, [pb[0], pb[1], 1, 1]);
      const ic = this.sommet([pc[0], pc[1], z], [0, 0, 1], mat, [pc[0], pc[1], 1, 1]);
      this.index.push(ia, ib, ic);
    }
  }

  /** Boîte centrée en (u, v), de z0 à z1, tournée de ang autour de z (dans le repère du monument). */
  boite(
    u: number,
    v: number,
    du: number,
    dv: number,
    z0: number,
    z1: number,
    ang = 0,
    mat: number = M.pierre,
    dessus: number | null = mat,
  ) {
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    const P = (a: number, b: number): V2 => [u + c * a - s * b, v + s * a + c * b];
    this.prisme(
      [P(-du / 2, -dv / 2), P(du / 2, -dv / 2), P(du / 2, dv / 2), P(-du / 2, dv / 2)],
      z0,
      z1,
      mat,
      dessus,
    );
  }

  /** Pyramide (pinacle, toit de tourelle) sur un carré centré, de côté d, de z0 à z1. */
  pyramide(
    u: number,
    v: number,
    d: number,
    z0: number,
    z1: number,
    mat: number = M.pierre,
    ang = 0,
  ) {
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    const P = (a: number, b: number): V3 => [u + c * a - s * b, v + s * a + c * b, z0];
    const q = [P(-d / 2, -d / 2), P(d / 2, -d / 2), P(d / 2, d / 2), P(-d / 2, d / 2)];
    const top: V3 = [u, v, z1];
    for (let i = 0; i < 4; i++)
      if (z1 >= z0) this.tri(q[i]!, q[(i + 1) % 4]!, top, mat);
      else this.tri(q[(i + 1) % 4]!, q[i]!, top, mat);
  }

  /** Cylindre à n pans (tour ronde, tourelle), avec ou sans dessus. */
  cylindre(
    u: number,
    v: number,
    r: number,
    z0: number,
    z1: number,
    n = 16,
    mat: number = M.pierre,
    dessus: number | null = mat,
  ) {
    const poly: V2[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      poly.push([u + r * Math.cos(a), v + r * Math.sin(a)]);
    }
    this.prisme(poly, z0, z1, mat, dessus);
  }

  /** Barre droite de section carrée (ferronnerie, arcs-boutants), de a à b. */
  barre(a: V3, b: V3, l: number, mat: number) {
    const d = sub(b, a);
    const L = len(d);
    if (L < 1e-3) return;
    const t = norm(d);
    const up: V3 = Math.abs(t[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
    const x = norm(cross(t, up));
    const y = cross(x, t);
    const h = l / 2;
    const c = [
      add(a, add(scale(x, -h), scale(y, -h))),
      add(a, add(scale(x, h), scale(y, -h))),
      add(a, add(scale(x, h), scale(y, h))),
      add(a, add(scale(x, -h), scale(y, h))),
    ];
    const e = c.map((p) => add(p, d));
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      const m = scale(add(c[i]!, c[j]!), 0.5);
      this.face(c[i]!, c[j]!, e[j]!, e[i]!, mat, norm(sub(m, a)));
    }
    // bout
    this.face(e[0]!, e[1]!, e[2]!, e[3]!, mat, t);
  }

  /** Décor plaqué sur un mur : rectangle de largeur w, hauteur h, posé à d m devant le mur.
   *  (u, v) = milieu du bas du décor sur le mur, n = normale du mur (dans le plan), z = bas. */
  decor(u: number, v: number, n: V2, z: number, w: number, h: number, mat: number, d = 0.06) {
    const t: V2 = [-n[1], n[0]]; // vers la droite quand on regarde le mur
    const ou = u + n[0] * d;
    const ov = v + n[1] * d;
    const p0: V3 = [ou - (t[0] * w) / 2, ov - (t[1] * w) / 2, z];
    const p1: V3 = [ou + (t[0] * w) / 2, ov + (t[1] * w) / 2, z];
    this.face(p0, p1, [p1[0], p1[1], z + h], [p0[0], p0[1], z + h], mat, [n[0], n[1], 0]);
  }

  /** Merlons le long d'un segment (créneaux), sur l'épaisseur ep, côté intérieur à gauche. */
  creneaux(a: V2, b: V2, z: number, h: number, ep: number, pas = 2.2, plein = 1.3) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const nl: V2 = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L];
    const k = Math.max(1, Math.round(L / pas));
    const p = L / k;
    for (let i = 0; i < k; i++) {
      const s = (i + 0.5) * p;
      const u = a[0] + ((b[0] - a[0]) * s) / L + (nl[0] * ep) / 2;
      const v = a[1] + ((b[1] - a[1]) * s) / L + (nl[1] * ep) / 2;
      this.boite(u, v, Math.min(plein, p * 0.62), ep, z, z + h, ang);
    }
  }

  /** Balustrade ajourée (parapet de remplage) le long d'un segment, posée sur z. */
  balustrade(a: V2, b: V2, z: number, h = 1.1, ep = 0.22) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const d: V2 = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    const nr: V2 = [d[1], -d[0]];
    const e = ep / 2;
    const a1: V2 = [a[0] + nr[0] * e, a[1] + nr[1] * e];
    const b1: V2 = [b[0] + nr[0] * e, b[1] + nr[1] * e];
    const a2: V2 = [a[0] - nr[0] * e, a[1] - nr[1] * e];
    const b2: V2 = [b[0] - nr[0] * e, b[1] - nr[1] * e];
    this.face(
      [a1[0], a1[1], z],
      [b1[0], b1[1], z],
      [b1[0], b1[1], z + h],
      [a1[0], a1[1], z + h],
      M.balustrade,
      [nr[0], nr[1], 0],
    );
    this.face(
      [b2[0], b2[1], z],
      [a2[0], a2[1], z],
      [a2[0], a2[1], z + h],
      [b2[0], b2[1], z + h],
      M.balustrade,
      [-nr[0], -nr[1], 0],
    );
    // main courante
    this.face(
      [a2[0], a2[1], z + h],
      [b2[0], b2[1], z + h],
      [b1[0], b1[1], z + h],
      [a1[0], a1[1], z + h],
      M.pierre,
      [0, 0, 1],
    );
  }

  /** Cordon (bandeau mouluré) : une fine boîte en saillie le long d'un segment. */
  cordon(a: V2, b: V2, z: number, saillie = 0.25, h = 0.3) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const d: V2 = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    const nr: V2 = [d[1], -d[0]];
    const ang = Math.atan2(d[1], d[0]);
    this.boite(
      (a[0] + b[0]) / 2 + (nr[0] * saillie) / 2,
      (a[1] + b[1]) / 2 + (nr[1] * saillie) / 2,
      L + saillie,
      saillie + 0.1,
      z,
      z + h,
      ang,
    );
  }

  geometrie() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('aN', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('aMat', new THREE.Float32BufferAttribute(this.mat, 1));
    g.setAttribute('aAux', new THREE.Float32BufferAttribute(this.aux, 4));
    g.setIndex(this.index);
    g.computeBoundingSphere();
    return g;
  }
}

// ---------- petites fonctions de vecteurs ----------
function sub(a: V3, b: V3): V3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function add(a: V3, b: V3): V3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}
function scale(a: V3, k: number): V3 {
  return [a[0] * k, a[1] * k, a[2] * k];
}
function cross(a: V3, b: V3): V3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function len(a: V3) {
  return Math.hypot(a[0], a[1], a[2]);
}
function norm(a: V3): V3 {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}
/** Contour d'un arc brisé équilatéral centré en s = c, de demi-largeur r, piédroits de hauteur hp,
 *  du bas gauche au bas droit (sens horaire, s vers la droite, z vers le haut). */
export function contourArc(c: number, r: number, z0: number, hp: number, n = 6): V2[] {
  const p: V2[] = [
    [c - r, z0],
    [c - r, z0 + hp],
  ];
  for (let i = 1; i <= n; i++) {
    const a = Math.PI - ((Math.PI / 3) * i) / n;
    p.push([c + r + 2 * r * Math.cos(a), z0 + hp + 2 * r * Math.sin(a)]);
  }
  for (let i = 1; i <= n; i++) {
    const a = Math.PI / 3 - ((Math.PI / 3) * i) / n;
    p.push([c - r + 2 * r * Math.cos(a), z0 + hp + 2 * r * Math.sin(a)]);
  }
  p.push([c + r, z0]);
  return p;
}

export function aire(p: V2[]) {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i]!;
    const b = p[(i + 1) % p.length]!;
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

// ---------- le matériau ----------
const VERTEX = /* glsl */ `
  attribute vec3 aN;
  attribute float aMat;
  attribute vec4 aAux;
  varying vec3 vP;
  varying vec3 vN;
  varying float vMat;
  varying vec4 vAux;
  varying float vDist;
  void main() {
    vP = position;
    vN = aN;
    vMat = aMat;
    vAux = aAux;
    vec4 m = modelMatrix * vec4(position, 1.0);
    vDist = distance(m.xyz, cameraPosition);
    gl_Position = projectionMatrix * viewMatrix * m;
  }
`;

const FRAGMENT = /* glsl */ `
  uniform sampler2D uLampes;
  uniform sampler2D uTraces;
  uniform vec2 uCentre;
  uniform float uBase;
  varying vec3 vP;
  varying vec3 vN;
  varying float vMat;
  varying vec4 vAux;
  varying float vDist;
  ${GLSL_JOUR}
  ${GLSL_TETES}

  vec2 uvSol(vec2 p) { return (p + ${B.toFixed(1)}) / ${(2 * B).toFixed(1)}; }
  float h11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
  float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  // trait filtré : 1 sur une bande de demi-largeur w autour de 0, adouci sur la taille du pixel
  float trait(float d, float w, float px) { return 1.0 - smoothstep(w - px, w + px, abs(d)); }
  // arc brisé (baie gothique) : dedans si sous l'arc ; s centré, t depuis le bas, demi-largeur r
  float arcBrise(vec2 p, float r, float hp) {
    // hp : hauteur des piédroits ; les deux arcs ont pour rayon la largeur (2r)
    if (p.y < hp) return step(abs(p.x), r);
    vec2 q = vec2(abs(p.x), p.y - hp);
    return step(length(q - vec2(-r, 0.0)), 2.0 * r);
  }
  float arcBriseD(vec2 p, float r, float hp) {
    // distance signée approchée au bord de l'arc (négative dedans)
    if (p.y < hp) return abs(p.x) - r;
    vec2 q = vec2(abs(p.x), p.y - hp);
    return length(q - vec2(-r, 0.0)) - 2.0 * r;
  }
  vec3 couleurVitrail(vec2 cel) {
    float h = h21(cel);
    vec3 c = h < 0.38 ? ${glsl('#2F57C8')} : h < 0.6 ? ${glsl('#C8322E')} : h < 0.8 ? ${glsl('#E2A93A')} : h < 0.92 ? ${glsl('#3B9A6A')} : ${glsl('#8A4FC2')};
    return c;
  }

  void main() {
    float mat = floor(vMat + 0.5);
    vec3 n = normalize(vN);
    vec2 qe = quartierEn(vP.xy);
    vec3 e = etats(qe.x);
    float allumage = smoothstep(0.2, 0.55, qe.x);
    float h = vP.z - uBase; // hauteur au-dessus du sol du monument
    vec2 a = vAux.xy;
    vec2 taille = vAux.zw;
    vec2 px = fwidth(a);
    float pxm = max(px.x, px.y);

    // pierre : calcaire clair et doré, un peu nuancé d'un bloc à l'autre
    float bloc = h21(floor(vec2(a.x / 0.9 + floor(a.y / 0.45) * 0.5, a.y / 0.45)));
    vec3 pierre = mix(${glsl('#CDBD9A')}, ${glsl('#D8CAAA')}, bloc) * mix(0.93, 1.0, h21(floor(vP.xy * 0.5)));
    vec3 alb = pierre;
    vec3 emis = vec3(0.0);
    float rugueux = 1.0;
    float vitre = 0.0; // part de verre (reflet du ciel le jour, lumière dedans la nuit)
    vec3 dedans = vec3(0.0); // couleur de la lumière intérieure

    if (mat < 0.5) {
      // joints des assises (tous les 45 cm) et des blocs, effacés de loin
      float j = trait(fract(a.y / 0.45) - 0.5, 0.47, px.y / 0.45 * 0.7);
      float jv = trait(fract(a.x / 0.9 + floor(a.y / 0.45) * 0.5) - 0.5, 0.48, px.x / 0.9 * 0.7);
      float joint = (1.0 - j * jv) * (1.0 - smoothstep(0.05, 0.18, pxm));
      alb *= 1.0 - 0.16 * joint;
    } else if (mat < 1.5) {
      alb = pierre * 0.42;
    } else if (mat < 2.5) {
      // baie : deux lancettes, un meneau, un oculus trilobé dans l'arc, résille de plomb
      vec2 p = vec2(a.x - taille.x * 0.5, a.y);
      float r = taille.x * 0.5;
      float hp = taille.y - r * 1.73;
      float dOut = arcBriseD(p, r, hp);
      if (dOut > 0.0) discard;
      float cadre = 1.0 - smoothstep(-0.28 - pxm, -0.28 + pxm, dOut); // 1 dans le verre
      float rl = r * 0.5 - 0.09;
      float hl = hp + rl * 0.2;
      float l1 = arcBrise(p - vec2(-r * 0.5, 0.0), rl, hl);
      float l2 = arcBrise(p - vec2(r * 0.5, 0.0), rl, hl);
      vec2 oc = vec2(0.0, hp + r * 0.95);
      float ro = r * 0.42;
      float doc = length(p - oc);
      float lobe = 0.0;
      for (int i = 0; i < 3; i++) {
        float an = 1.5708 + float(i) * 2.0944;
        lobe = max(lobe, step(length(p - oc - vec2(cos(an), sin(an)) * ro * 0.42), ro * 0.5));
      }
      float verre = max(max(l1, l2), lobe * step(doc, ro)) * cadre;
      // résille : panneaux de 0,5 m
      vec2 cel = floor(vec2(a.x / 0.26, a.y / 0.32));
      float plomb = max(trait(fract(a.x / 0.26) - 0.5, 0.44, px.x / 0.26), trait(fract(a.y / 0.32) - 0.5, 0.44, px.y / 0.32));
      plomb = (1.0 - plomb) * (1.0 - smoothstep(0.02, 0.07, pxm));
      // de loin, la baie se lit comme une ouverture sombre et sa lumière moyenne
      verre = mix(verre, 0.72 * cadre, smoothstep(0.05, 0.16, pxm));
      alb = mix(pierre * 0.85, ${glsl('#1B2230')}, verre);
      vitre = verre * (1.0 - 0.6 * plomb);
      // lumière de la nef à travers les vitraux : chaude, teintée par panneaux
      dedans = mix(couleurVitrail(cel + floor(vP.xy)), ${glsl('#FFB25E')}, 0.5) * mix(1.6, 0.9, smoothstep(0.0, 0.5, a.y / max(taille.y, 1.0)));
    } else if (mat < 3.5) {
      // rosace : rayons, petits lobes, moyeu ; aux centré, rayon = largeur / 2
      vec2 p = a - taille * 0.5;
      float R = taille.x * 0.5;
      float d = length(p);
      if (d > R) discard;
      float an = atan(p.y, p.x);
      float k = 16.0;
      float sec = (an / 6.28318 + 0.5) * k;
      float rayon = trait(fract(sec) - 0.5, 0.42, fwidth(sec) * 0.8); // 1 hors des rayons de pierre
      float verre = rayon * step(R * 0.2, d) * (1.0 - step(R * 0.86, d));
      verre = max(verre, step(d, R * 0.15));
      // couronne de lobes au bord
      float lob = step(length(vec2(fract(sec) - 0.5, (d - R * 0.92) / (R * 0.06)) * vec2(1.6, 1.0)), 0.5);
      verre = max(verre, lob * step(R * 0.86, d));
      float anneau = 1.0 - smoothstep(R * 0.97 - pxm, R * 0.97 + pxm, d);
      verre *= anneau;
      verre = mix(verre, 0.6, smoothstep(0.1, 0.3, pxm));
      alb = mix(pierre * 0.9, ${glsl('#1B2230')}, verre);
      vitre = verre;
      vec3 c = couleurVitrail(vec2(floor(sec), floor(d / R * 4.0)));
      dedans = mix(mix(c, ${glsl('#2F57C8')}, 0.3), ${glsl('#FFB25E')}, 0.3) * 1.7;
    } else if (mat < 4.5) {
      // couverture de dalles : rangs le long de la pente
      alb = mix(${glsl('#B9AE96')}, ${glsl('#C6BBA2')}, h21(floor(a * vec2(1.4, 2.0))));
      float rang = 1.0 - trait(fract(a.y * 1.6) - 0.5, 0.45, px.y * 1.6 * 0.8);
      alb *= 1.0 - 0.1 * rang * (1.0 - smoothstep(0.04, 0.12, pxm));
    } else if (mat < 5.5) {
      float rang = trait(fract(a.y * 3.0) - 0.5, 0.42, px.y * 2.5);
      alb = mix(${glsl('#9C4E34')}, ${glsl('#B56443')}, h21(floor(a * vec2(4.0, 3.0)))) * mix(0.8, 1.0, mix(1.0, rang, 1.0 - smoothstep(0.05, 0.2, pxm)));
    } else if (mat < 6.5) {
      alb = ${glsl('#2A2B2F')};
      rugueux = 0.6;
    } else if (mat < 7.5) {
      // cadran : disque sombre, chiffres dorés, aiguilles
      vec2 p = a - taille * 0.5;
      float R = taille.x * 0.5;
      float d = length(p);
      if (d > R) discard;
      float an = atan(p.y, p.x);
      float tic = trait(fract(an / 6.28318 * 12.0) - 0.5, 0.06, 0.02) * step(R * 0.72, d) * step(d, R * 0.9);
      float aig = max(step(abs(p.x), 0.05) * step(0.0, p.y) * step(p.y, R * 0.75), step(abs(p.y + p.x * 0.6), 0.06) * step(0.0, p.x) * step(p.x, R * 0.5));
      alb = mix(${glsl('#1C1C20')}, ${glsl('#D9B45A')}, max(tic, aig));
      emis += ${glsl('#FFE3A8')} * 0.5 * max(tic, aig) * allumage;
    } else if (mat < 8.5) {
      // porte : deux vantaux de bois rouge, planches, clous, ferrures, encadrement sombre
      float mx = abs(a.x - taille.x * 0.5);
      float planche = trait(fract(a.x / 0.28) - 0.5, 0.44, px.x / 0.28);
      float ferrure = trait(fract(a.y / max(taille.y * 0.33, 0.1)) - 0.5, 0.47, px.y / max(taille.y * 0.33, 0.1));
      vec3 bois = ${glsl('#7A2422')} * mix(0.72, 1.0, planche) * mix(1.0, 0.35, 1.0 - ferrure);
      float cadre = step(0.12, a.x) * step(a.x, taille.x - 0.12) * step(a.y, taille.y - 0.12);
      alb = mix(${glsl('#2A1E18')}, bois, cadre * step(0.05, mx));
      dedans = ${glsl('#FFB45C')} * 0.5 * (1.0 - step(0.05, mx)) * cadre;
      vitre = 0.0;
      emis += dedans * allumage * 0.6;
    } else if (mat < 9.5) {
      // balustrade : rangée de quadrilobes ajourés entre deux lisses
      float cell = a.x / 0.9;
      vec2 c = vec2(fract(cell) - 0.5, (a.y / max(taille.y, 0.01)) - 0.5);
      c.x *= 0.9 / max(taille.y, 0.01);
      float r = length(c);
      float an = atan(c.y, c.x);
      float quad = 0.26 + 0.07 * cos(4.0 * an);
      float trou = step(r, quad) * step(0.16, a.y) * step(a.y, taille.y - 0.18);
      // de loin, la balustrade est pleine (pas de scintillement)
      if (trou > 0.5 && pxm < 0.06) discard;
      alb = pierre * mix(1.0, 0.55, trou);
    } else if (mat < 10.5) {
      // baie de clocher : arc en plein cintre, abat-sons
      vec2 p = vec2(a.x - taille.x * 0.5, a.y);
      float r = taille.x * 0.5;
      float hp = taille.y - r;
      float dans = p.y < hp ? step(abs(p.x), r) : step(length(p - vec2(0.0, hp)), r);
      if (dans < 0.5) discard;
      float lame = trait(fract(a.y / 0.35) - 0.5, 0.3, px.y / 0.35);
      alb = mix(${glsl('#1C130F')}, ${glsl('#7A4630')}, mix(0.55, lame, 1.0 - smoothstep(0.05, 0.15, pxm)));
    } else if (mat < 11.5) {
      // arcature aveugle : petites arcades creusées
      float cell = a.x / 0.75;
      vec2 p = vec2((fract(cell) - 0.5) * 0.75, a.y);
      float r = 0.24;
      float hp = taille.y - r - 0.15;
      float dans = (p.y < hp ? step(abs(p.x), r) : step(length(p - vec2(0.0, hp)), r)) * step(0.15, a.y);
      dans *= 1.0 - smoothstep(0.08, 0.2, pxm);
      alb = pierre * mix(1.0, 0.5, dans);
    } else if (mat < 12.5) {
      float g = h21(floor(a * 1.5));
      alb = mix(${glsl('#B9AD92')}, ${glsl('#A79C83')}, g);
    } else if (mat < 13.5) {
      vec2 p = vec2(a.x - taille.x * 0.5, a.y - taille.y * 0.5);
      if (abs(p.x) > taille.x * 0.5 || abs(p.y) > taille.y * 0.5) discard;
      alb = ${glsl('#3A332B')};
      dedans = ${glsl('#FFB45C')} * 0.4;
      vitre = 0.3;
    } else if (mat < 14.5) {
      float cadre = step(0.12, a.x) * step(a.x, taille.x - 0.12) * step(0.12, a.y) * step(a.y, taille.y - 0.12);
      alb = mix(pierre * 0.9, ${glsl('#20283A')}, cadre);
      vitre = cadre;
      dedans = ${glsl('#FFB86A')} * 1.2 * step(0.45, h21(floor(vP.xy * 0.3)));
    } else if (mat < 15.5) {
      // arcade ouverte de cloître : fond sombre sous un arc brisé, colonnettes
      vec2 p = vec2(a.x - taille.x * 0.5, a.y);
      float r = taille.x * 0.5 - 0.25;
      float dans = arcBrise(p, r, taille.y - r * 1.73 - 0.3);
      alb = mix(pierre, ${glsl('#2A2520')}, dans);
      dedans = ${glsl('#FFB45C')} * 0.25 * dans;
      vitre = dans * 0.5;
    } else {
      // baie romane : plein cintre, verre sombre dans un ébrasement
      vec2 p = vec2(a.x - taille.x * 0.5, a.y);
      float r = taille.x * 0.5;
      float hp = taille.y - r;
      float dIn = p.y < hp ? abs(p.x) - r : length(p - vec2(0.0, hp)) - r;
      if (dIn > 0.0) discard;
      float verre = 1.0 - smoothstep(-0.22 - pxm, -0.22 + pxm, dIn);
      alb = mix(pierre * 0.8, ${glsl('#1B2230')}, verre);
      vitre = verre;
      dedans = ${glsl('#FFB25E')} * 1.2;
    }

    // lumière reçue : ciel, soleil (ombre portée), réverbères, balades
    float o = e.x > 0.01 ? ombreEn(vP + n * 0.8) : 1.0;
    vec3 L = lumiereCiel(n, e, o);
    vec2 ps = vP.xy + n.xy * 3.5;
    L += texture2D(uLampes, uvSol(ps)).rgb * allumage * 5.0 * exp(-h / 6.0);
    L += texture2D(uTraces, uvSol(ps)).rgb * 4.0 * exp(-h / 14.0);
    L += lueurTetes(vP, n) * 6.0 * (1.0 - 0.85 * e.x);
    // mise en lumière la nuit : projecteurs au pied des murs, cônes tous les 4 m, lumière qui
    // fond vers le haut ; les dessus restent dans l'ombre (ils ne voient pas les projecteurs)
    float mur = 1.0 - abs(n.z);
    float cone = pow(0.5 + 0.5 * cos(6.2832 * (vAux.x / 4.2)), 2.0);
    float bas = exp(-max(h, 0.0) / 14.0);
    float proj = (0.1 + 0.8 * mix(0.45, cone, bas) * (0.3 + 0.7 * bas)) * mur;
    if (mat > 0.5 && mat < 1.5) proj *= 0.35;
    // les dessus (terrasses, glacis) ne prennent qu'un peu de la lumière renvoyée
    proj += 0.05 * max(n.z, 0.0);
    L += ${glsl('#FFC48A')} * 1.3 * proj * allumage * step(mat, 1.5);
    // les scènes d'à côté : pluie, lueur d'un incendie, brouillard (le monument, lui, ne joue pas)
    vec4 amb = ambianceEn(vP.xy);
    L *= 1.0 - 0.42 * amb.x * e.x;
    L += lueurFeu(amb.z, h) * mix(1.4, 0.6, e.x);
    vec3 col = alb * L * rugueux;

    // verre : le jour un reflet du ciel, la nuit la lumière de l'intérieur (vitraux)
    col = mix(col, col + ${glsl('#7F9CC4')} * 0.18 * e.x * (0.5 + 0.5 * n.z), vitre);
    emis += dedans * vitre * mix(0.015, 1.0, allumage);

    col = brouillard(col, amb.y, vP.xy, h, e);
    float bord = 1.0 - smoothstep(1350.0, 2000.0, distance(vP.xy, uCentre));
    col = mix(col * mix(0.15, 1.0, bord), mix(brume(), col, bord), e.x);
    emis *= bord * bord;
    float f = 1.0 - exp(-vDist * densite());
    gl_FragColor = vec4(mix(col, brume(), f) + emis * (1.0 - 0.75 * f), 1.0);
  }
`;

export function materiauMonument(lampes: THREE.Texture, traces: THREE.Texture, base: number) {
  const uniforms = {
    ...U_JOUR,
    ...U_TETES,
    uLampes: { value: lampes },
    uTraces: { value: traces },
    uCentre: { value: new THREE.Vector2() },
    uBase: { value: base },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    side: THREE.DoubleSide,
  });
  return { mat, uniforms };
}
