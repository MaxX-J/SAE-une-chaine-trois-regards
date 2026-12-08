// Ce que les données ne dessinent pas : OpenStreetMap donne le contour d'un cimetière ou d'un
// bois, pas ses tombes ni ses arbres. Sans ce remplissage, ces surfaces restaient de grands
// aplats vides au milieu de la ville. Ici, on les meuble, toujours de la même façon (graine fixe) :
// - cimetières : carrés de tombes (dalle et stèle, parfois une croix), chapelles funéraires,
//   allées, mur d'enceinte ouvert là où passe un chemin, cyprès le long des allées, lumignons la nuit ;
// - bois, broussailles et vergers : des arbres (sprites des dessins de withRen) ;
// - les allées Paul-Riquet (leur vrai tracé, sans le dessin préfait) : rangs de platanes, bancs
//   et lampadaires dans le sens des allées.
// Les petits volumes sont éclairés comme les bâtiments (GLSL_LUMIERE) et portent une ombre.
import * as THREE from 'three';
import type { Ville } from './lire-ville';
import type { Pose } from './sprites';
import { eclairage, GLSL_LUMIERE, aleatoire } from './batiments';
import { hex, FENETRE_CHAUDE, FONDU_QUARTIER } from './couleurs';
import { MAX_QUARTIERS, quartierDe, type Quartier } from './quartiers';
import { DEMI_CHAUSSEE } from './sol';

/** Codes de la couche « parc » (outils/extraire_overture.py, SOLS). */
export const SOL_CODE = {
  parc: 1,
  cimetiere: 2,
  champ: 3,
  bois: 4,
  friche: 5,
  humide: 6,
  sport: 7,
  piste: 8,
  place: 9,
  vigne: 10,
  jardins: 11,
  verger: 12,
} as const;

const OMBRE_K = 0.26;
const PIERRES = ['#E4DED0', '#D3CCBD', '#BDB6AA', '#EFEBE2', '#9C978F', '#C9C1B1'];
const CHAPELLES = ['#E7E0CF', '#D9CDB4', '#EFE5CF'];
const ARDOISE = ['#8C939E', '#93A0B0', '#BDB6AA', '#A79F92'];
const MUR = '#E2D2B2';
const CHAPERON = '#C9B994';
const LUMIGNON = '#B8433C';

export interface Terrains {
  mesh: THREE.Mesh;
  ombres: THREE.Mesh;
  triangles: number;
  tombes: number;
  /** Arbres à ajouter aux sprites, par identifiant de dessin (cypres, olivier, pin-parasol…). */
  arbres: Record<string, Pose[]>;
  /** Allées : platanes en rangs, bancs, lampadaires. */
  platanes: Pose[];
  bancs: Pose[];
  lampadaires: Pose[];
}

interface Poly {
  pts: [number, number][];
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function polygone(c: Ville['parc'], e: number): Poly {
  const pts: [number, number][] = [];
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (let i = c.debut[e]!; i < c.debut[e + 1]!; i++) {
    const x = c.pts[2 * i]!;
    const y = c.pts[2 * i + 1]!;
    pts.push([x, y]);
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return { pts, x0, y0, x1, y1 };
}

function dedans(p: Poly, x: number, y: number) {
  let r = false;
  const P = p.pts;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const [xi, yi] = P[i]!;
    const [xj, yj] = P[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) r = !r;
  }
  return r;
}

function distSegment(x: number, y: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const L2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

function distBord(p: Poly, x: number, y: number) {
  let d = Infinity;
  const P = p.pts;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++)
    d = Math.min(d, distSegment(x, y, P[j]![0], P[j]![1], P[i]![0], P[i]![1]));
  return d;
}

/** Direction du plus long côté : les rangs de tombes, de vigne ou d'arbres la suivent. */
export function directionPrincipale(
  pts: ArrayLike<number>,
  d0: number,
  d1: number,
): [number, number] {
  let best = 0;
  let u: [number, number] = [1, 0];
  const k = d1 - d0;
  for (let i = 0; i < k; i++) {
    const a = d0 + i;
    const b = d0 + ((i + 1) % k);
    const dx = pts[2 * b]! - pts[2 * a]!;
    const dy = pts[2 * b + 1]! - pts[2 * a + 1]!;
    const L = Math.hypot(dx, dy);
    if (L > best) {
      best = L;
      u = [dx / L, dy / L];
    }
  }
  return u;
}

/** Tronçons de rues et de chemins qui touchent un cadre, pour laisser les allées libres. */
function troncons(v: Ville, p: Poly, marge: number) {
  const s: number[][] = [];
  for (let e = 0; e < v.route.n; e++) {
    const cl = v.route.attr[e]!;
    for (let i = v.route.debut[e]!; i < v.route.debut[e + 1]! - 1; i++) {
      const ax = v.route.pts[2 * i]!;
      const ay = v.route.pts[2 * i + 1]!;
      const bx = v.route.pts[2 * i + 2]!;
      const by = v.route.pts[2 * i + 3]!;
      if (Math.max(ax, bx) < p.x0 - marge || Math.min(ax, bx) > p.x1 + marge) continue;
      if (Math.max(ay, by) < p.y0 - marge || Math.min(ay, by) > p.y1 + marge) continue;
      s.push([ax, ay, bx, by, DEMI_CHAUSSEE[cl] ?? 1.5]);
    }
  }
  return s;
}

export class Volumes {
  pos: number[] = [];
  coul: number[] = [];
  info: number[] = [];
  index: number[] = [];
  v = 0;
  /** quartier, quartier voisin, part du voisin : pour l'objet en cours */
  q: [number, number, number] = [0, 0, 0];
  /** Quadrilatère a b c d (sens quelconque), couleur, normale ; type 1 = lumignon. */
  quad(p: number[][], c: string, n: [number, number, number], type = 0) {
    const d = eclairage(...n);
    const rgb = hex(c);
    const b = this.v;
    for (const [x, y, z] of p) {
      this.pos.push(x!, y!, z!);
      this.coul.push(...rgb);
      this.info.push(this.q[0], this.q[1], this.q[2], d + type * 2);
      this.v++;
    }
    this.index.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  /**
   * Pavé orienté : centre (x, y), axes u et w (unitaires), demi-tailles, de z0 à z1.
   * Seules les faces tournées vers la caméra (+x, +y) et le dessus sont construits.
   */
  pave(
    x: number,
    y: number,
    u: [number, number],
    hu: number,
    hw: number,
    z0: number,
    z1: number,
    c: string,
    cDessus = c,
    type = 0,
  ) {
    const w: [number, number] = [-u[1], u[0]];
    const coin = (su: number, sw: number) => [
      x + u[0] * hu * su + w[0] * hw * sw,
      y + u[1] * hu * su + w[1] * hw * sw,
    ];
    const A = coin(-1, -1);
    const B = coin(1, -1);
    const C = coin(1, 1);
    const D = coin(-1, 1);
    const cotes: [number[], number[], [number, number]][] = [
      [A, B, [-w[0], -w[1]]],
      [B, C, [u[0], u[1]]],
      [C, D, [w[0], w[1]]],
      [D, A, [-u[0], -u[1]]],
    ];
    for (const [p, q, nn] of cotes) {
      if (nn[0] + nn[1] <= 1e-6) continue;
      this.quad(
        [
          [p[0]!, p[1]!, z0],
          [q[0]!, q[1]!, z0],
          [q[0]!, q[1]!, z1],
          [p[0]!, p[1]!, z1],
        ],
        c,
        [nn[0], nn[1], 0],
        type,
      );
    }
    this.quad(
      [
        [A[0]!, A[1]!, z1],
        [B[0]!, B[1]!, z1],
        [C[0]!, C[1]!, z1],
        [D[0]!, D[1]!, z1],
      ],
      cDessus,
      [0, 0, 1],
      type,
    );
  }
}

export function placerQuartier(V: Volumes, qs: Quartier[], x: number, y: number) {
  const q = quartierDe(qs, x, y);
  let q2 = q;
  let d2 = Infinity;
  const d1 = Math.hypot(qs[q]!.x - x, qs[q]!.y - y);
  qs.forEach((o, i) => {
    if (i === q) return;
    const dd = Math.hypot(o.x - x, o.y - y);
    if (dd < d2) {
      d2 = dd;
      q2 = i;
    }
  });
  V.q = [q, q2, 0.5 * (1 - THREE.MathUtils.smootherstep(d2 - d1, 0, FONDU_QUARTIER))];
  return q;
}

function remplirCimetiere(
  V: Volumes,
  v: Ville,
  e: number,
  qs: Quartier[],
  sousRepere: (x: number, y: number) => boolean,
  cypres: Pose[],
) {
  const p = polygone(v.parc, e);
  const u = directionPrincipale(v.parc.pts, v.parc.debut[e]!, v.parc.debut[e + 1]!);
  const w: [number, number] = [-u[1], u[0]];
  const chemins = troncons(v, p, 10);
  const libre = (x: number, y: number, marge: number) => {
    for (const [ax, ay, bx, by, l] of chemins)
      if (distSegment(x, y, ax!, ay!, bx!, by!) < l! + marge) return false;
    return !sousRepere(x, y);
  };
  // repère local (s le long des rangs, t en profondeur), origine au premier sommet
  const [ox, oy] = p.pts[0]!;
  let s0 = Infinity,
    s1 = -Infinity,
    t0 = Infinity,
    t1 = -Infinity;
  for (const [x, y] of p.pts) {
    const s = (x - ox) * u[0] + (y - oy) * u[1];
    const t = (x - ox) * w[0] + (y - oy) * w[1];
    s0 = Math.min(s0, s);
    s1 = Math.max(s1, s);
    t0 = Math.min(t0, t);
    t1 = Math.max(t1, t);
  }
  const monde = (s: number, t: number) =>
    [ox + u[0] * s + w[0] * t, oy + u[1] * s + w[1] * t] as const;
  // la stèle au fond de la tombe, du côté opposé à la caméra : la dalle reste visible
  const fond = w[0] + w[1] > 0 ? -1 : 1;
  const r = (i: number) => aleatoire(e * 7919 + i);
  let n = 0;
  let tombes = 0;

  // carrés de 30 m × 26 m séparés par des allées de 4 m, bordées de cyprès
  const CARRE_S = 30;
  const CARRE_T = 26;
  const ALLEE = 4;
  for (let cs = Math.floor(s0 / CARRE_S); cs * CARRE_S < s1; cs++) {
    for (let ct = Math.floor(t0 / CARRE_T); ct * CARRE_T < t1; ct++) {
      const chapelles = r(n++) < 0.15;
      const pasS = chapelles ? 3.4 : 1.55;
      const pasT = chapelles ? 4.2 : 3.0;
      for (
        let s = cs * CARRE_S + ALLEE / 2 + pasS / 2;
        s < (cs + 1) * CARRE_S - ALLEE / 2;
        s += pasS
      ) {
        for (
          let t = ct * CARRE_T + ALLEE / 2 + pasT / 2;
          t < (ct + 1) * CARRE_T - ALLEE / 2;
          t += pasT
        ) {
          const [x, y] = monde(s, t);
          if (x < p.x0 || x > p.x1 || y < p.y0 || y > p.y1) continue;
          if (!dedans(p, x, y) || distBord(p, x, y) < (chapelles ? 3.2 : 2.4)) continue;
          if (!libre(x, y, chapelles ? 2.4 : 1.6)) continue;
          const h = r(n++);
          if (h < 0.06) continue; // concession vide
          placerQuartier(V, qs, x, y);
          tombes++;
          if (chapelles) {
            // chapelle funéraire : murs, toit à deux pentes (faîtage en profondeur), porte
            const pierre = CHAPELLES[Math.floor(r(n++) * CHAPELLES.length)]!;
            const toit = ARDOISE[Math.floor(r(n++) * ARDOISE.length)]!;
            const hu = 1.15;
            const hw = 1.5;
            const zm = 2.5 + r(n++) * 0.5;
            const zf = zm + 0.9;
            V.pave(x, y, u, hu, hw, 0, zm, pierre);
            const coin = (su: number, sw: number, z: number) => [
              x + u[0] * hu * su + w[0] * hw * sw,
              y + u[1] * hu * su + w[1] * hw * sw,
              z,
            ];
            const faite = (sw: number, z: number) => [x + w[0] * hw * sw, y + w[1] * hw * sw, z];
            for (const su of [-1, 1]) {
              // pan : normale vers l'extérieur (u * su) et vers le haut
              const nx = u[0] * su * 0.9;
              const ny = u[1] * su * 0.9;
              V.quad([coin(su, -1, zm), coin(su, 1, zm), faite(1, zf), faite(-1, zf)], toit, [
                nx,
                ny,
                1.2,
              ]);
            }
            // pignon et porte du côté de la caméra
            const sw = fond === -1 ? 1 : -1;
            const nP: [number, number, number] = [w[0] * sw, w[1] * sw, 0];
            V.quad([coin(-1, sw, zm), coin(1, sw, zm), faite(sw, zf), faite(sw, zf)], pierre, nP);
            const dp = 0.03;
            const porte = (su: number, z: number) => [
              x + u[0] * hu * su + w[0] * (hw + dp) * sw,
              y + u[1] * hu * su + w[1] * (hw + dp) * sw,
              z,
            ];
            V.quad(
              [porte(-0.38, 0), porte(0.38, 0), porte(0.38, 1.95), porte(-0.38, 1.95)],
              '#4A4F5A',
              nP,
            );
            continue;
          }
          // tombe : dalle, puis stèle ou croix au fond
          const pierre = PIERRES[Math.floor(r(n++) * PIERRES.length)]!;
          const pierre2 = PIERRES[Math.floor(r(n++) * PIERRES.length)]!;
          const hd = 0.22 + r(n++) * 0.18;
          V.pave(x, y, u, 0.5, 1.02, 0, hd, pierre);
          const [fx, fy] = [x + w[0] * 0.9 * fond, y + w[1] * 0.9 * fond];
          if (h < 0.3) {
            // croix
            V.pave(fx, fy, u, 0.06, 0.06, hd, hd + 1.15, pierre2);
            V.pave(fx, fy, u, 0.3, 0.06, hd + 0.72, hd + 0.86, pierre2);
          } else {
            const hs = 0.7 + r(n++) * 0.55;
            V.pave(fx, fy, u, 0.44, 0.08, 0, hs, pierre2);
            if (h > 0.86) {
              // lumignon posé sur la dalle : rouge le jour, allumé la nuit
              const [lx, ly] = [
                x + u[0] * 0.25 + w[0] * 0.35 * fond,
                y + u[1] * 0.25 + w[1] * 0.35 * fond,
              ];
              V.pave(lx, ly, u, 0.07, 0.07, hd, hd + 0.22, LUMIGNON, LUMIGNON, 1);
            }
          }
        }
      }
    }
  }
  // cyprès le long des allées, un tous les 9 m, des deux côtés
  for (let cs = Math.floor(s0 / CARRE_S); cs * CARRE_S < s1 + CARRE_S; cs++) {
    for (let t = t0; t < t1; t += 9) {
      for (const cote of [-1, 1]) {
        const [x, y] = monde(cs * CARRE_S + cote * (ALLEE / 2 + 0.2), t);
        if (!dedans(p, x, y) || distBord(p, x, y) < 3 || !libre(x, y, 0.8)) continue;
        if (r(n++) < 0.35) continue;
        cypres.push({ x, y, quartier: quartierDe(qs, x, y) });
      }
    }
  }
  // mur d'enceinte (2,2 m), ouvert là où un chemin entre
  const P = p.pts;
  for (let i = 0; i < P.length; i++) {
    const [ax, ay] = P[i]!;
    const [bx, by] = P[(i + 1) % P.length]!;
    const L = Math.hypot(bx - ax, by - ay);
    if (L < 0.5) continue;
    const du: [number, number] = [(bx - ax) / L, (by - ay) / L];
    for (let a = 0; a < L; a += 2) {
      const b = Math.min(L, a + 2);
      const m = (a + b) / 2;
      const x = ax + du[0] * m;
      const y = ay + du[1] * m;
      if (!libre(x, y, 0.6)) continue;
      // le contour est antihoraire : l'intérieur est à gauche (-du.y, du.x)
      const cx = x - du[1] * 0.2;
      const cy = y + du[0] * 0.2;
      placerQuartier(V, qs, cx, cy);
      V.pave(cx, cy, du, (b - a) / 2 + 0.2, 0.2, 0, 2.2, MUR, CHAPERON);
    }
  }
  return tombes;
}

/**
 * Allées : le plus petit rectangle qui contient le contour donne le sens et la largeur. Quatre rangs
 * de platanes (deux de chaque côté de la promenade) tous les 9 m, un banc sur deux entre les
 * arbres, un lampadaire tous les 27 m au milieu. Rien sur les rues qui traversent.
 */
function garnirAllees(
  v: Ville,
  e: number,
  qs: Quartier[],
  platanes: Pose[],
  bancs: Pose[],
  lampadaires: Pose[],
) {
  const p = polygone(v.parc, e);
  let best = Infinity;
  let u: [number, number] = [1, 0];
  let s0 = 0,
    s1 = 0,
    t0 = 0,
    t1 = 0;
  const P = p.pts;
  for (let i = 0; i < P.length; i++) {
    const [ax, ay] = P[i]!;
    const [bx, by] = P[(i + 1) % P.length]!;
    const L = Math.hypot(bx - ax, by - ay);
    if (L < 2) continue;
    const d: [number, number] = [(bx - ax) / L, (by - ay) / L];
    let a0 = Infinity,
      a1 = -Infinity,
      b0 = Infinity,
      b1 = -Infinity;
    for (const [x, y] of P) {
      const s = x * d[0] + y * d[1];
      const t = -x * d[1] + y * d[0];
      a0 = Math.min(a0, s);
      a1 = Math.max(a1, s);
      b0 = Math.min(b0, t);
      b1 = Math.max(b1, t);
    }
    const aire = (a1 - a0) * (b1 - b0);
    if (aire < best) {
      best = aire;
      u = d;
      [s0, s1, t0, t1] = [a0, a1, b0, b1];
    }
  }
  // le sens des allées est le plus long côté du rectangle
  if (t1 - t0 > s1 - s0) {
    u = [-u[1], u[0]];
    [s0, s1, t0, t1] = [t0, t1, -s1, -s0];
  }
  const monde = (s: number, t: number) => [s * u[0] - t * u[1], s * u[1] + t * u[0]] as const;
  const W = t1 - t0;
  const milieu = (t0 + t1) / 2;
  const rangs =
    W > 34 ? [-W / 2 + 4, -W / 2 + 11, W / 2 - 11, W / 2 - 4] : [-W / 2 + 3.5, W / 2 - 3.5];
  const chemins = troncons(v, p, 6).filter((c) => c[4]! >= 1.75);
  const libre = (x: number, y: number, marge: number) => {
    for (const [ax, ay, bx, by, l] of chemins)
      if (distSegment(x, y, ax!, ay!, bx!, by!) < l! + marge) return false;
    return true;
  };
  let k = 0;
  for (let s = s0 + 4; s < s1 - 4; s += 9, k++) {
    for (const r of rangs) {
      const [x, y] = monde(s, milieu + r);
      if (!dedans(p, x, y) || distBord(p, x, y) < 1.5 || !libre(x, y, 1.5)) continue;
      platanes.push({ x, y, quartier: quartierDe(qs, x, y) });
      if (k % 2 === 0 && Math.abs(r) < W / 2 - 6) {
        const [bx, by] = monde(s + 4.5, milieu + r + Math.sign(r) * -1.8);
        if (dedans(p, bx, by) && libre(bx, by, 1))
          bancs.push({ x: bx, y: by, quartier: quartierDe(qs, bx, by) });
      }
    }
    if (k % 3 === 0) {
      const [x, y] = monde(s + 4.5, milieu);
      if (dedans(p, x, y) && libre(x, y, 1))
        lampadaires.push({ x, y, quartier: quartierDe(qs, x, y) });
    }
  }
}

/** Arbres tirés sur une grille décalée, dans un polygone de bois, de broussailles ou de verger. */
function planter(
  v: Ville,
  e: number,
  qs: Quartier[],
  pas: number,
  part: number,
  ordre: boolean,
  types: [string, number][],
  arbres: Record<string, Pose[]>,
  plafond: { n: number },
) {
  const p = polygone(v.parc, e);
  const u = directionPrincipale(v.parc.pts, v.parc.debut[e]!, v.parc.debut[e + 1]!);
  const w: [number, number] = [-u[1], u[0]];
  const [ox, oy] = p.pts[0]!;
  const diag = Math.hypot(p.x1 - p.x0, p.y1 - p.y0);
  let n = 0;
  const r = (i: number) => aleatoire(e * 104729 + i);
  for (let s = -diag; s < diag; s += pas) {
    for (let t = -diag; t < diag; t += pas) {
      const j = ordre ? 0 : pas * 0.42;
      const x = ox + u[0] * s + w[0] * t + (r(n++) - 0.5) * j * 2;
      const y = oy + u[1] * s + w[1] * t + (r(n++) - 0.5) * j * 2;
      if (x < p.x0 || x > p.x1 || y < p.y0 || y > p.y1) continue;
      if (r(n++) > part || !dedans(p, x, y)) continue;
      if (plafond.n <= 0) return;
      let h = r(n++);
      for (const [id, k] of types) {
        if ((h -= k) <= 0) {
          (arbres[id] ??= []).push({ x, y, quartier: quartierDe(qs, x, y) });
          plafond.n--;
          break;
        }
      }
    }
  }
}

export function construireTerrains(
  v: Ville,
  qs: Quartier[],
  sousRepere: (x: number, y: number) => boolean,
  uLum: THREE.IUniform,
  /** Points dans les allées à garnir de platanes (centre des vraies allées). */
  allees: [number, number][],
  rayon = 2600,
): Terrains {
  const V = new Volumes();
  const arbres: Record<string, Pose[]> = {};
  const cypres: Pose[] = [];
  let tombes = 0;
  const plafond = { n: 9000 };
  for (let e = 0; e < v.parc.n; e++) {
    const code = v.parc.attr[e]!;
    const d0 = v.parc.debut[e]!;
    const cx = v.parc.pts[2 * d0]!;
    const cy = v.parc.pts[2 * d0 + 1]!;
    if (Math.hypot(cx, cy) > rayon) continue;
    if (code === SOL_CODE.cimetiere) tombes += remplirCimetiere(V, v, e, qs, sousRepere, cypres);
    else if (code === SOL_CODE.bois)
      planter(
        v,
        e,
        qs,
        6.5,
        0.85,
        false,
        [
          ['pin-parasol', 0.55],
          ['olivier', 0.3],
          ['cypres', 0.15],
        ],
        arbres,
        plafond,
      );
    else if (code === SOL_CODE.friche)
      planter(
        v,
        e,
        qs,
        15,
        0.45,
        false,
        [
          ['olivier', 0.6],
          ['pin-parasol', 0.4],
        ],
        arbres,
        plafond,
      );
    else if (code === SOL_CODE.verger)
      planter(v, e, qs, 6, 0.95, true, [['olivier', 1]], arbres, plafond);
  }
  (arbres.cypres ??= []).push(...cypres);
  const platanes: Pose[] = [];
  const bancs: Pose[] = [];
  const lampadaires: Pose[] = [];
  for (const [ax, ay] of allees) {
    for (let e = 0; e < v.parc.n; e++) {
      if (v.parc.attr[e] !== SOL_CODE.place) continue;
      const p = polygone(v.parc, e);
      if (ax < p.x0 || ax > p.x1 || ay < p.y0 || ay > p.y1 || !dedans(p, ax, ay)) continue;
      garnirAllees(v, e, qs, platanes, bancs, lampadaires);
    }
  }

  const { mesh, ombres } = maillerVolumes(V, uLum);
  return {
    mesh,
    ombres,
    triangles: V.index.length / 3,
    tombes,
    arbres,
    platanes,
    bancs,
    lampadaires,
  };
}

/** Petits volumes (tombes, murs, ponts) : éclairés comme les bâtiments, avec leur ombre. */
export function maillerVolumes(V: Volumes, uLum: THREE.IUniform) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(V.pos, 3));
  geo.setAttribute('aCoul', new THREE.Float32BufferAttribute(V.coul, 3));
  geo.setAttribute('aInfo', new THREE.Float32BufferAttribute(V.info, 4));
  geo.setIndex(
    V.v > 65535
      ? new THREE.Uint32BufferAttribute(V.index, 1)
      : new THREE.Uint16BufferAttribute(V.index, 1),
  );
  geo.computeBoundingSphere();
  const uniforms = { uLum };
  const mesh = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      uniforms,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec3 aCoul;
        attribute vec4 aInfo;
        flat varying vec3 vCoul;
        flat varying vec4 vInfo;
        void main() {
          vCoul = aCoul;
          vInfo = aInfo;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uLum[${MAX_QUARTIERS}];
        flat varying vec3 vCoul;
        flat varying vec4 vInfo;
        ${GLSL_LUMIERE}
        void main() {
          float s = mix(uLum[int(vInfo.x + 0.5)], uLum[int(vInfo.y + 0.5)], vInfo.z);
          float lumignon = step(1.5, vInfo.w);
          float d = vInfo.w - 2.0 * lumignon;
          vec3 col = eclairer(vCoul, d, s);
          // les lumignons s'allument avec la nuit
          col = mix(col, vec3(${hex(FENETRE_CHAUDE)
            .map((x) => x.toFixed(4))
            .join(',')}), lumignon * smoothstep(0.35, 0.9, s));
          gl_FragColor = vec4(col, 1.0);
        }`,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 10;
  // ombres : même pochoir que celles des bâtiments, chaque pixel n'est assombri qu'une fois
  const ombres = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      stencilWrite: true,
      stencilRef: 1,
      stencilFunc: THREE.NotEqualStencilFunc,
      stencilZPass: THREE.ReplaceStencilOp,
      vertexShader: /* glsl */ `
        attribute vec4 aInfo;
        flat varying vec4 vInfo;
        void main() {
          vInfo = aInfo;
          vec3 p = position;
          p.xy += vec2(${OMBRE_K}, -${OMBRE_K}) * p.z;
          p.z = 0.0;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uLum[${MAX_QUARTIERS}];
        flat varying vec4 vInfo;
        void main() {
          float s = mix(uLum[int(vInfo.x + 0.5)], uLum[int(vInfo.y + 0.5)], vInfo.z);
          float a = 0.16 * (1.0 - smoothstep(0.5, 0.95, s));
          if (a < 0.003) discard;
          gl_FragColor = vec4(${hex('#2b2440')
            .map((x) => x.toFixed(4))
            .join(',')}, a);
        }`,
    }),
  );
  ombres.frustumCulled = false;
  ombres.renderOrder = 5;
  return { mesh, ombres };
}
