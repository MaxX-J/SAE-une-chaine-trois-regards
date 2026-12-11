// Bâtiments de nuit : les vraies emprises extrudées (tous les murs, la caméra tourne), les toits
// à pans précalculés, les clochers relevés par l'IGN. Le shader allume les fenêtres une à une :
// la lumière des balades réveille les étages qu'elle frôle. Les monuments sont mis en lumière par
// des projecteurs au pied des murs, comme la cathédrale au-dessus de l'Orb.
//
// La ville entière est une seule forme. Quand une maison joue une scène qui la déforme (scenes.ts),
// elle en est retirée et redessinée à part, plus finement, par detailler() : des murs coupés en
// rangs, qui peuvent onduler ou fondre, et des murs mitoyens complets, pour ne pas voir au travers.
import * as THREE from 'three';
import type { Couche, Toits } from '../essai-ville/lire-ville';
import { LIEUX, type Clocher } from '../essai-ville/lieux';
import { REPERES, position } from '../essai-ville/reperes';
import { aleatoire, B, glsl } from './donnees';
import { GLSL_JOUR, GLSL_TETES, U_JOUR, U_TETES } from './jour';
import { GLSL_PARURES } from './effets/parures';
import { ETAGE, ETAT, GLSL_JEU, JEU_S, U_JEU } from './joue';
import { altitude } from './relief';

export const REZ = 3.4;
const PENTE = 0.32;
const T_MAX = 4.2;
/** Familles de lieux mises en lumière. */
const ECLAIRES = new Set(['culte', 'art', 'repere', 'fete']);
/** Repères mis en avant : plus hauts (× 1,5, au moins 18 m), liseré lumineux, nom affiché. */
const GRANDIR = 1.5;
const H_REPERE = 18;

/** Sommet qui ne bouge pas quand le bâtiment gagne des étages. */
const FIXE = 1e6;

/** Comment redessiner une maison qui joue une scène. */
export interface Detail {
  b: number;
  /** rangs de sommets dans la hauteur des murs */
  rangs: number;
  /** une motte de terre sous la maison arrachée */
  motte: boolean;
}

class Tampon {
  pos: number[] = [];
  nor: number[] = [];
  mur: number[] = [];
  info: number[] = [];
  index: number[] = [];
  etage: number[] = [];
  v = 0;
  /** bâtiment en cours (indice + 1) */
  bat = 0;
  /** u le long du mur, v hauteur au-dessus du sol du bâtiment, projecteur (0-1), longueur du mur */
  /** « monte » : ce sommet suit les étages gagnés, sans passer sous cette altitude (absent : fixe) */
  sommet(
    x: number,
    y: number,
    z: number,
    n: number[],
    mur: number[],
    info: number[],
    monte: number = FIXE,
  ) {
    this.etage.push(this.bat, monte);
    this.pos.push(x, y, z);
    this.nor.push(n[0]!, n[1]!, n[2]!);
    this.mur.push(mur[0]!, mur[1]!, mur[2]!, mur[3]!);
    this.info.push(info[0]!, info[1]!, info[2]!, info[3]!);
    return this.v++;
  }
  quad(a: number, b: number, c: number, d: number) {
    this.index.push(a, b, c, a, c, d);
  }
  geometrie() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('aN', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('aMur', new THREE.Float32BufferAttribute(this.mur, 4));
    g.setAttribute('aInfo', new THREE.Float32BufferAttribute(this.info, 4));
    g.setAttribute('aEtage', new THREE.Float32BufferAttribute(this.etage, 2));
    g.setIndex(this.v > 65535 ? new THREE.Uint32BufferAttribute(this.index, 1) : this.index);
    if (this.v) g.computeBoundingSphere();
    return g;
  }
}

function couper(p: number[][], tmax: number) {
  const bas: number[][] = [];
  const haut: number[][] = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[i]!;
    const b = p[(i + 1) % p.length]!;
    const aBas = a[2]! <= tmax;
    const bBas = b[2]! <= tmax;
    if (aBas) bas.push(a);
    else haut.push(a);
    if (aBas !== bBas) {
      const k = (tmax - a[2]!) / (b[2]! - a[2]!);
      const m = [a[0]! + (b[0]! - a[0]!) * k, a[1]! + (b[1]! - a[1]!) * k, tmax];
      bas.push(m);
      haut.push(m);
    }
  }
  return { bas, haut };
}

function trianguler(p: number[][]) {
  if (p.length < 3) return [];
  if (p.length === 3) return [[0, 1, 2]];
  return THREE.ShapeUtils.triangulateShape(
    p.map((q) => new THREE.Vector2(q[0], q[1])),
    [],
  );
}

function dansPoly(c: Couche, b: number, x: number, y: number) {
  let dans = false;
  const a = c.debut[b]!;
  const z = c.debut[b + 1]!;
  for (let i = a, j = z - 1; i < z; j = i++) {
    const xi = c.pts[2 * i]!;
    const yi = c.pts[2 * i + 1]!;
    const xj = c.pts[2 * j]!;
    const yj = c.pts[2 * j + 1]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dans = !dans;
  }
  return dans;
}

export interface Fiche {
  h: number | null;
  eclaire: boolean;
  /** l'un des dix repères de la bible */
  repere?: string;
  plat: boolean;
  clochers: Clocher[];
  nom: string;
}

/** Les lieux importants (lieux.json), y compris les repères dessinés, retrouvés dans les emprises. */
export function fiches(c: Couche): Map<number, Fiche> {
  const boites = new Float32Array(c.n * 4);
  for (let b = 0; b < c.n; b++) {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (let i = c.debut[b]!; i < c.debut[b + 1]!; i++) {
      x0 = Math.min(x0, c.pts[2 * i]!);
      x1 = Math.max(x1, c.pts[2 * i]!);
      y0 = Math.min(y0, c.pts[2 * i + 1]!);
      y1 = Math.max(y1, c.pts[2 * i + 1]!);
    }
    boites.set([x0, y0, x1, y1], 4 * b);
  }
  const out = new Map<number, Fiche>();
  for (const l of LIEUX) {
    for (const p of l.batiments) {
      for (let b = 0; b < c.n; b++) {
        if (p.x < boites[4 * b]! || p.x > boites[4 * b + 2]!) continue;
        if (p.y < boites[4 * b + 1]! || p.y > boites[4 * b + 3]!) continue;
        if (!dansPoly(c, b, p.x, p.y)) continue;
        out.set(b, {
          h: p.h,
          eclaire: ECLAIRES.has(l.famille),
          plat: l.forme_toit === 'plat',
          clochers: p.principal ? l.clochers : [],
          nom: l.nom,
        });
        break;
      }
    }
  }
  // les dix repères dessinés : le bâtiment qui contient leur position
  for (const r of REPERES) {
    if (r.mode !== 'dessin') continue;
    const [x, y] = position(r);
    for (let b = 0; b < c.n; b++) {
      if (
        x < boites[4 * b]! ||
        x > boites[4 * b + 2]! ||
        y < boites[4 * b + 1]! ||
        y > boites[4 * b + 3]!
      )
        continue;
      if (!dansPoly(c, b, x, y)) continue;
      const f = out.get(b);
      out.set(b, {
        h: f?.h ?? null,
        eclaire: true,
        repere: r.id,
        plat: f?.plat ?? false,
        clochers: f?.clochers ?? [],
        nom: r.nom,
      });
      break;
    }
  }
  return out;
}

/** Un mur sur la rue (pas mitoyen), au repos. */
export interface Mur {
  a: [number, number];
  b: [number, number];
  /** vers la rue */
  n: [number, number];
}

export interface Bati {
  mesh: THREE.Mesh;
  uniforms: Record<string, THREE.IUniform>;
  cx: Float32Array;
  cy: Float32Array;
  /** altitude du haut des murs */
  haut: Float32Array;
  /** altitude du pied */
  sol: Float32Array;
  /** emprise au sol (m²) */
  aire: Float32Array;
  /** la forme fine de ces maisons, au repos */
  detailler(maisons: readonly Detail[]): THREE.BufferGeometry;
  /** matériau des maisons détaillées, et celui de leur ombre */
  matJeu: THREE.ShaderMaterial;
  ombreJeu: THREE.ShaderMaterial;
  /** les maisons qui ont un mur en commun avec celle-ci */
  voisins(b: number): number[];
  murs(b: number): Mur[];
  /** les triangles du toit : neuf nombres chacun */
  toit(b: number): number[];
  /** sommet des repères : id -> x, y, z */
  reperes: Map<string, [number, number, number]>;
  /** 1 : bâtiment remplacé par un monument modélisé */
  exclu: Uint8Array;
  /** matériau de la carte d'ombre */
  ombre: THREE.Material;
  /** étages gagnés (peut être en cours de pousse) et part de teinte chaude (0 à 1) */
  poserEtages(b: number, etages: number, visite: number): void;
}

// murs mitoyens : deux bâtiments voisins ont souvent un mur commun qui ne commence ni ne finit
// au même point (la maison de droite s'appuie sur la moitié du mur de gauche). On cherche donc
// les arêtes alignées qui se recouvrent, pas seulement les arêtes identiques.
const CASE = 24;
const PRES = 0.25; // écart toléré entre deux murs « confondus » (m)
class Aretes {
  private cases = new Map<number, number[]>();
  readonly seg: number[] = []; // ax, ay, bx, by, bâtiment, normale (+1 / −1 : côté extérieur)
  private cle(i: number, j: number) {
    return (i + 4096) * 8192 + (j + 4096);
  }
  ajouter(ax: number, ay: number, bx: number, by: number, b: number, sens: number) {
    const id = this.seg.length / 6;
    this.seg.push(ax, ay, bx, by, b, sens);
    const i0 = Math.floor((Math.min(ax, bx) - PRES) / CASE);
    const i1 = Math.floor((Math.max(ax, bx) + PRES) / CASE);
    const j0 = Math.floor((Math.min(ay, by) - PRES) / CASE);
    const j1 = Math.floor((Math.max(ay, by) + PRES) / CASE);
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) {
        const k = this.cle(i, j);
        const l = this.cases.get(k);
        if (l) l.push(id);
        else this.cases.set(k, [id]);
      }
  }
  /** parties du mur a→b (en mètres depuis a) recouvertes par le mur d'un autre bâtiment ;
   *  meme : l'autre mur regarde du même côté (deux façades confondues, pas un mur mitoyen) */
  recouvrements(ax: number, ay: number, bx: number, by: number, b: number, sens: number) {
    const L = Math.hypot(bx - ax, by - ay);
    const dx = (bx - ax) / L;
    const dy = (by - ay) / L;
    const vus = new Set<number>();
    const res: [number, number, number, boolean][] = [];
    const i0 = Math.floor((Math.min(ax, bx) - PRES) / CASE);
    const i1 = Math.floor((Math.max(ax, bx) + PRES) / CASE);
    const j0 = Math.floor((Math.min(ay, by) - PRES) / CASE);
    const j1 = Math.floor((Math.max(ay, by) + PRES) / CASE);
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++)
        for (const id of this.cases.get(this.cle(i, j)) ?? []) {
          if (vus.has(id)) continue;
          vus.add(id);
          const o = this.seg[6 * id + 4]!;
          if (o === b) continue;
          const cx = this.seg[6 * id]! - ax;
          const cy = this.seg[6 * id + 1]! - ay;
          const ex = this.seg[6 * id + 2]! - ax;
          const ey = this.seg[6 * id + 3]! - ay;
          // les deux bouts de l'autre arête doivent être sur la droite du mur
          if (Math.abs(cx * dy - cy * dx) > PRES || Math.abs(ex * dy - ey * dx) > PRES) continue;
          const tc = cx * dx + cy * dy;
          const te = ex * dx + ey * dy;
          const t0 = Math.max(0, Math.min(tc, te));
          const t1 = Math.min(L, Math.max(tc, te));
          // normales extérieures : (dy, −dx) · sens pour chaque arête
          const ln = Math.hypot(ex - cx, ey - cy) || 1;
          const meme = (((ey - cy) * dy + (ex - cx) * dx) * this.seg[6 * id + 5]! * sens) / ln > 0;
          if (t1 - t0 > 0.2) res.push([t0, t1, o, meme]);
        }
    return res;
  }
}

const graine = (x: number) => Math.min(4095, Math.round(x * 4096)) / 4096;

export function construireBati(
  c: Couche,
  toits: Toits | null,
  lieux: Map<number, Fiche>,
  lampes: THREE.Texture,
  traces: THREE.Texture,
  /** bâtiments remplacés par un monument modélisé (centre de l'emprise dedans) */
  exclure: (x: number, y: number) => boolean = () => false,
): Bati {
  const T = new Tampon();
  const cx = new Float32Array(c.n);
  const cy = new Float32Array(c.n);
  const haut = new Float32Array(c.n);
  const reperes = new Map<string, [number, number, number]>();
  // hauteurs d'abord : un mur mitoyen n'est dessiné qu'au-dessus du voisin, sans fenêtres
  // (deux murs confondus se battaient à l'écran, fenêtres comprises)
  const hauteurDe = (b: number) => {
    const f = lieux.get(b);
    const etages = Math.max(1, c.attr[b]! & 255);
    const h = f?.h ?? REZ + ETAGE * (etages - 1);
    return f?.repere ? Math.max(h * GRANDIR, H_REPERE) : h;
  };
  const zSol = new Float32Array(c.n);
  const aretes = new Aretes();
  const exclu = new Uint8Array(c.n);
  for (let b = 0; b < c.n; b++) {
    const d0 = c.debut[b]!;
    const k = c.debut[b + 1]! - d0;
    let mx = 0;
    let my = 0;
    for (let i = 0; i < k; i++) {
      mx += c.pts[2 * (d0 + i)]! / k;
      my += c.pts[2 * (d0 + i) + 1]! / k;
    }
    if (exclure(mx, my)) {
      exclu[b] = 1;
      continue;
    }
    let sx = 0;
    let sy = 0;
    let zMin = Infinity;
    let aire = 0;
    for (let i = 0; i < k; i++) {
      const j = (i + 1) % k;
      aire +=
        c.pts[2 * (d0 + i)]! * c.pts[2 * (d0 + j) + 1]! -
        c.pts[2 * (d0 + j)]! * c.pts[2 * (d0 + i) + 1]!;
    }
    for (let i = 0; i < k; i++) {
      const x0 = c.pts[2 * (d0 + i)]!;
      const y0 = c.pts[2 * (d0 + i) + 1]!;
      sx += x0;
      sy += y0;
      zMin = Math.min(zMin, altitude(x0, y0));
      const j = (i + 1) % k;
      aretes.ajouter(x0, y0, c.pts[2 * (d0 + j)]!, c.pts[2 * (d0 + j) + 1]!, b, aire >= 0 ? 1 : -1);
    }
    zSol[b] = Math.max(zMin, altitude(sx / k, sy / k) - 2);
    haut[b] = zSol[b]! + hauteurDe(b);
  }
  const aires = new Float32Array(c.n);

  /** Ajoute un bâtiment à T. « det » : la version fine, celle d'une maison qui joue une scène. */
  const batir = (T: Tampon, b: number, det: Detail | null) => {
    // au repos, le toit monte d'un bloc avec les étages ; en détail, chaque rang en prend sa part
    const TOIT = det ? 1 : -1000;
    T.bat = b + 1;
    const d0 = c.debut[b]!;
    const k = c.debut[b + 1]! - d0;
    const pt = (i: number) => [c.pts[2 * (d0 + (i % k))]!, c.pts[2 * (d0 + (i % k)) + 1]!] as const;
    let sx = 0;
    let sy = 0;
    let aire = 0;
    let zMin = Infinity;
    for (let i = 0; i < k; i++) {
      const [x0, y0] = pt(i);
      const [x1, y1] = pt(i + 1);
      sx += x0;
      sy += y0;
      aire += (x0 * y1 - x1 * y0) / 2;
      zMin = Math.min(zMin, altitude(x0, y0));
    }
    cx[b] = sx / k;
    cy[b] = sy / k;
    aires[b] = Math.abs(aire);
    if (exclu[b]) return;
    const f = lieux.get(b);
    const h = hauteurDe(b);
    void zMin;
    // sol de référence : l'altitude au centre ; le haut du bâtiment est plat, le bas suit la pente
    const z0 = zSol[b]!;
    const zh = haut[b]!;
    const projecteur = f?.repere ? 2 : f?.eclaire ? 1 : 0;
    if (f?.repere) reperes.set(f.repere, [cx[b]!, cy[b]!, zh]);
    // graines arrondies à 1/4096 : le shader les retrouve exactes (voir GRAINE)
    const gB = graine(aleatoire(b));
    const sens = aire >= 0 ? 1 : -1;

    // --- murs ---
    for (let i = 0; i < k; i++) {
      const [ax, ay] = pt(i);
      const [bx, by] = pt(i + 1);
      const L = Math.hypot(bx - ax, by - ay);
      if (L < 0.05) continue;
      const n = [((by - ay) / L) * sens, (-(bx - ax) / L) * sens, 0];
      const gMur = graine(aleatoire(b * 131 + i));
      // mur mitoyen : caché là où le voisin est plus haut, sinon seulement la partie qui
      // dépasse, sans fenêtres. Le mur est coupé aux bouts des murs voisins.
      const rec = aretes.recouvrements(ax, ay, bx, by, b, sens);
      const coupes = [0, L];
      for (const [t0, t1] of rec) coupes.push(t0, t1);
      coupes.sort((p, q) => p - q);
      for (let m = 0; m + 1 < coupes.length; m++) {
        const t0 = coupes[m]!;
        const t1 = coupes[m + 1]!;
        if (t1 - t0 < 0.05) continue;
        const tm = (t0 + t1) / 2;
        let zv = -Infinity;
        let cache = false;
        let masque = -Infinity;
        for (const [r0, r1, o, meme] of rec) {
          if (tm < r0 || tm > r1) continue;
          // façades confondues : la plus haute est dessinée en entier, l'autre pas du tout
          if (meme) {
            if (haut[o]! > zh + 0.05 || (Math.abs(haut[o]! - zh) <= 0.05 && o < b)) {
              cache = true;
              masque = Math.max(masque, haut[o]!, zh);
            }
          } else zv = Math.max(zv, haut[o]!);
        }
        // caché aujourd'hui, mais visible si le bâtiment gagne des étages : le mur est gardé,
        // plié à hauteur du voisin (hauteur nulle), et se déplie en montant (GLSL_ETAGE)
        const pied = cache ? masque : zv > -Infinity ? zv - 0.3 : -1000;
        const px = ax + ((bx - ax) * t0) / L;
        const py = ay + ((by - ay) * t0) / L;
        const qx = ax + ((bx - ax) * t1) / L;
        const qy = ay + ((by - ay) * t1) / L;
        let za = altitude(px, py) - 1.5;
        let zb = altitude(qx, qy) - 1.5;
        let gM = gMur;
        if (pied > -1000) {
          za = zb = pied;
          gM = -1; // aveugle
        }
        if (det) {
          // en détail, le mur mitoyen est entier, du sol au toit : la maison peut s'écarter
          if (cache && det.rangs === 1) continue;
          za = altitude(px, py) - 1.5;
          zb = altitude(qx, qy) - 1.5;
          const infD = [h, cache ? gMur : gM, gB, 0];
          let avant: number[] = [];
          for (let r = 0; r <= det.rangs; r++) {
            const t = r / det.rangs;
            const ici = [
              [px, py, za, t0],
              [qx, qy, zb, t1],
            ].map(([x, y, z, s]) => {
              const zr = z! + (zh - z!) * t;
              return T.sommet(x!, y!, zr, n, [s!, zr - z0, projecteur, L], infD, t);
            });
            if (r) T.quad(avant[0]!, avant[1]!, ici[1]!, ici[0]!);
            avant = ici;
          }
          continue;
        }
        const inf = [h, gM, gB, 0];
        // la coordonnée le long du mur reste celle du mur entier : les fenêtres restent alignées
        const s0 = T.sommet(px, py, za, n, [t0, za - z0, projecteur, L], inf);
        const s1 = T.sommet(qx, qy, zb, n, [t1, zb - z0, projecteur, L], inf);
        const s2 = T.sommet(qx, qy, zh, n, [t1, h, projecteur, L], inf, pied);
        const s3 = T.sommet(px, py, zh, n, [t0, h, projecteur, L], inf, pied);
        T.quad(s0, s1, s2, s3);
      }
    }

    // --- toit ---
    const nf = toits ? toits.faces[toits.debutFaces[b]!]! : 0;
    if (toits && nf > 0 && !f?.plat) {
      let o = toits.debutFaces[b]! + 1;
      const n0 = toits.debutNoeuds[b]!;
      const sommetDe = (j: number) => {
        if (j < k) return [...pt(j), 0];
        const m = 3 * (n0 + j - k);
        return [toits.noeuds[m]!, toits.noeuds[m + 1]!, toits.noeuds[m + 2]!];
      };
      for (let fa = 0; fa < nf; fa++) {
        const m = toits.faces[o++]!;
        const idx = Array.from(toits.faces.subarray(o, o + m));
        o += m;
        const poly = idx.map(sommetDe);
        const { bas, haut: terrasse } = couper(poly, T_MAX);
        for (const [partie, plat] of [
          [bas, false],
          [terrasse, true],
        ] as const) {
          if (partie.length < 3) continue;
          let nx = 0;
          let ny = 0;
          let nz = 0;
          for (let a = 0; a < partie.length; a++) {
            const p = partie[a]!;
            const r = partie[(a + 1) % partie.length]!;
            const pz = plat ? 0 : p[2]! * PENTE;
            const rz = plat ? 0 : r[2]! * PENTE;
            nx += (p[1]! - r[1]!) * (pz + rz);
            ny += (pz - rz) * (p[0]! + r[0]!);
            nz += (p[0]! - r[0]!) * (p[1]! + r[1]!);
          }
          const ln = Math.hypot(nx, ny, nz) || 1;
          const s = nz < 0 ? -1 : 1;
          const nn = [(s * nx) / ln, (s * ny) / ln, (s * nz) / ln];
          const base = T.v;
          for (const p of partie) {
            const t = Math.min(p[2]!, T_MAX);
            T.sommet(
              p[0]!,
              p[1]!,
              zh + t * PENTE,
              nn,
              [0, h + t * PENTE, projecteur, 0],
              [h, 0, gB, plat ? 2 : 1],
              TOIT,
            );
          }
          for (const tri of trianguler(partie))
            T.index.push(base + tri[0]!, base + tri[1]!, base + tri[2]!);
        }
      }
    } else {
      const base = T.v;
      const contour: number[][] = [];
      for (let i = 0; i < k; i++) {
        const [x, y] = pt(i);
        contour.push([x, y, 0]);
        T.sommet(x, y, zh, [0, 0, 1], [0, h, projecteur, 0], [h, 0, gB, 2], TOIT);
      }
      for (const tri of trianguler(contour))
        T.index.push(base + tri[0]!, base + tri[1]!, base + tri[2]!);
    }

    if (det?.motte) motte(T, pt, k, sens, z0, gB);

    // --- clochers (les lieux de culte ne jouent jamais de scène) ---
    if (f?.clochers.length && !det) {
      // orientés comme le plus long côté du bâtiment
      let best = 0;
      let ang = 0;
      for (let i = 0; i < k; i++) {
        const [ax, ay] = pt(i);
        const [bx, by] = pt(i + 1);
        const L = Math.hypot(bx - ax, by - ay);
        if (L > best) {
          best = L;
          ang = Math.atan2(by - ay, bx - ax);
        }
      }
      for (const cl of f.clochers) clocher(T, cl, ang, gB, z0);
    }
  };

  for (let b = 0; b < c.n; b++) batir(T, b, null);
  const g = T.geometrie();
  // par bâtiment : étages gagnés, visite, son centre (pour lire la couleur de sa rue), puis son
  // pied, sa hauteur, son rayon et une graine (pour le déformer)
  for (let b = 0; b < cx.length; b++) {
    ETAT.valeurs.set([0, 0, cx[b]!, cy[b]!], 4 * (b + 1));
    const rayon = Math.sqrt(aires[b]! / Math.PI);
    JEU_S.valeurs.set([zSol[b]!, haut[b]! - zSol[b]!, rayon, aleatoire(b * 17 + 3)], 4 * (b + 1));
  }
  ETAT.t.needsUpdate = JEU_S.t.needsUpdate = true;
  const uniforms = {
    ...U_JOUR,
    ...U_TETES,
    ...U_JEU,
    uLampes: { value: lampes },
    uTraces: { value: traces },
    uTemps: { value: 0 },
    uCentre: { value: new THREE.Vector2() },
    /** la scène qui dessine : 0 pour la ville entière */
    uScene: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    side: THREE.DoubleSide,
  });
  const matJeu = new THREE.ShaderMaterial({
    uniforms: { ...uniforms, uScene: { value: 0 } },
    defines: { JEU: 1 },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  // la même forme, étages compris, pour la carte d'ombre du soleil
  const matOmbre = (defines: Record<string, number>) =>
    new THREE.ShaderMaterial({
      uniforms: { ...U_JEU, uScene: { value: 0 } },
      defines,
      side: THREE.DoubleSide,
      colorWrite: false,
      vertexShader: /* glsl */ `
        ${GLSL_JEU}
        ${GLSL_ETAGE}
        void main() {
          vec3 p = position;
          etagesGagnes(p);
          #ifdef JEU
          p = deformer(corpsDe(aEtage.x), p);
          #endif
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
          if (ailleurs()) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }',
    });

  return {
    mesh,
    ombre: matOmbre({}),
    matJeu,
    ombreJeu: matOmbre({ JEU: 1, OMBRE: 1 }),
    uniforms,
    cx,
    cy,
    haut,
    sol: zSol,
    aire: aires,
    reperes,
    exclu,
    detailler(maisons) {
      const D = new Tampon();
      for (const m of maisons) batir(D, m.b, m);
      return D.geometrie();
    },
    voisins(b) {
      const out = new Set<number>();
      for (const [ax, ay, bx, by, sens] of aretesDe(b))
        for (const [, , o] of aretes.recouvrements(ax, ay, bx, by, b, sens)) out.add(o);
      return [...out];
    },
    murs(b) {
      const out: Mur[] = [];
      for (const [ax, ay, bx, by, sens] of aretesDe(b)) {
        const L = Math.hypot(bx - ax, by - ay);
        const pris = aretes
          .recouvrements(ax, ay, bx, by, b, sens)
          .reduce((s, [t0, t1]) => s + t1 - t0, 0);
        if (pris < 0.3 * L)
          out.push({
            a: [ax, ay],
            b: [bx, by],
            n: [((by - ay) / L) * sens, (-(bx - ax) / L) * sens],
          });
      }
      return out;
    },
    toit(b) {
      const D = new Tampon();
      batir(D, b, { b, rangs: 1, motte: false });
      const out: number[] = [];
      for (let i = 0; i < D.index.length; i += 3) {
        const t = D.index.slice(i, i + 3);
        if (D.info[4 * t[0]! + 3]! < 0.5) continue;
        for (const v of t) out.push(D.pos[3 * v]!, D.pos[3 * v + 1]!, D.pos[3 * v + 2]!);
      }
      return out;
    },
    poserEtages(b, etages, visite) {
      ETAT.valeurs[4 * (b + 1)] = etages;
      ETAT.valeurs[4 * (b + 1) + 1] = visite;
      ETAT.t.needsUpdate = true;
    },
  };

  /** Les côtés d'un bâtiment : deux bouts, et le sens qui met la normale dehors. */
  function aretesDe(b: number): [number, number, number, number, number][] {
    const d0 = c.debut[b]!;
    const k = c.debut[b + 1]! - d0;
    const p = (i: number) => [c.pts[2 * (d0 + (i % k))]!, c.pts[2 * (d0 + (i % k)) + 1]!] as const;
    let aire = 0;
    const out: [number, number, number, number, number][] = [];
    for (let i = 0; i < k; i++) {
      const [ax, ay] = p(i);
      const [bx, by] = p(i + 1);
      aire += ax * by - bx * ay;
      if (Math.hypot(bx - ax, by - ay) > 0.05) out.push([ax, ay, bx, by, 1]);
    }
    if (aire < 0) for (const a of out) a[4] = -1;
    return out;
  }
}

/**
 * La motte de terre sous une maison arrachée : l'emprise se resserre vers le bas, en anneaux
 * irréguliers. Au repos elle est sous le sol, personne ne la voit.
 */
function motte(
  T: Tampon,
  pt: (i: number) => readonly [number, number],
  k: number,
  sens: number,
  z0: number,
  gB: number,
) {
  // le contour, un point tous les 2 m : assez pour des bosses
  const bord: [number, number, number, number][] = [];
  let [mx, my] = [0, 0];
  for (let i = 0; i < k; i++) {
    const [ax, ay] = pt(i);
    const [bx, by] = pt(i + 1);
    const L = Math.hypot(bx - ax, by - ay);
    if (L < 0.05) continue;
    const m = Math.max(1, Math.round(L / 2));
    for (let j = 0; j < m; j++)
      bord.push([
        ax + ((bx - ax) * j) / m,
        ay + ((by - ay) * j) / m,
        ((by - ay) / L) * sens,
        (-(bx - ax) / L) * sens,
      ]);
    mx += ax / k;
    my += ay / k;
  }
  // profondeur (m), part de l'emprise, bosses
  const ANNEAUX = [
    [0.6, 1.03, 0.1],
    [2.4, 1.0, 0.35],
    [4.6, 0.78, 0.5],
    [7, 0.5, 0.45],
    [9.4, 0.2, 0.3],
    [11, 0.03, 0],
  ] as const;
  let avant: number[] = [];
  for (const [r, [prof, part, bosse]] of ANNEAUX.entries()) {
    const ici = bord.map(([x, y, nx, ny], i) => {
      const a = aleatoire(i * 31 + r * 977 + Math.round(mx * 10)) - 0.5;
      const e = part + bosse * a * 0.5;
      return T.sommet(
        mx + (x - mx) * e,
        my + (y - my) * e,
        z0 - prof - a * bosse * 2,
        [nx * 0.8, ny * 0.8, -0.6],
        [i * 2, -prof, 0, 0],
        [10, 0, gB, 4],
        0,
      );
    });
    if (r)
      for (let i = 0; i < bord.length; i++) {
        const j = (i + 1) % bord.length;
        T.quad(avant[i]!, avant[j]!, ici[j]!, ici[i]!);
      }
    avant = ici;
  }
}

/** Une tour carrée et sa couverture (pavillon, flèche, terrasse, cône, coupole). */
function clocher(T: Tampon, c: Clocher, ang: number, gB: number, zSol: number) {
  const z0 = Math.min(zSol, altitude(c.x, c.y)) - 1;
  const zh = zSol + c.h;
  const r = c.cote / 2;
  const co = Math.cos(ang);
  const si = Math.sin(ang);
  const coin = (a: number, b: number) => [c.x + a * co - b * si, c.y + a * si + b * co];
  const coins = [coin(-r, -r), coin(r, -r), coin(r, r), coin(-r, r)];
  const h = zh - zSol;
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = coins[i]!;
    const [bx, by] = coins[(i + 1) % 4]!;
    const L = Math.hypot(bx! - ax!, by! - ay!);
    const n = [(by! - ay!) / L, -(bx! - ax!) / L, 0];
    const inf = [h, graine(aleatoire(i + 7)), gB, 0];
    const s0 = T.sommet(ax!, ay!, z0, n, [0, z0 - zSol, 1, L], inf);
    const s1 = T.sommet(bx!, by!, z0, n, [L, z0 - zSol, 1, L], inf);
    const s2 = T.sommet(bx!, by!, zh, n, [L, h, 1, L], inf, -1000);
    const s3 = T.sommet(ax!, ay!, zh, n, [0, h, 1, L], inf, -1000);
    T.quad(s0, s1, s2, s3);
  }
  const pointe =
    c.forme === 'fleche'
      ? (c.fleche ?? c.cote * 2.4)
      : c.forme === 'cone'
        ? (c.fleche ?? c.cote * 1.2)
        : c.forme === 'pavillon'
          ? c.cote * 0.32
          : c.forme === 'coupole'
            ? r
            : 0;
  if (pointe <= 0) {
    const base = T.v;
    for (const [x, y] of coins) T.sommet(x!, y!, zh, [0, 0, 1], [0, h, 1, 0], [h, 0, gB, 2], -1000);
    T.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    return;
  }
  // pyramide (ou cône à 8 pans), tuiles pour le pavillon, pierre sinon
  const pans = c.forme === 'pavillon' || c.forme === 'fleche' ? 4 : 8;
  const sommet = [c.x, c.y, zh + pointe];
  for (let i = 0; i < pans; i++) {
    const a0 = ang + (i / pans) * Math.PI * 2 - (pans === 4 ? Math.PI * 0.75 : 0);
    const a1 = ang + ((i + 1) / pans) * Math.PI * 2 - (pans === 4 ? Math.PI * 0.75 : 0);
    const rr = pans === 4 ? r * Math.SQRT2 : r;
    const p0 = [c.x + Math.cos(a0) * rr, c.y + Math.sin(a0) * rr, zh];
    const p1 = [c.x + Math.cos(a1) * rr, c.y + Math.sin(a1) * rr, zh];
    const e1 = [p1[0]! - p0[0]!, p1[1]! - p0[1]!, 0];
    const e2 = [sommet[0]! - p0[0]!, sommet[1]! - p0[1]!, sommet[2]! - p0[2]!];
    let n = [
      e1[1]! * e2[2]! - e1[2]! * e2[1]!,
      e1[2]! * e2[0]! - e1[0]! * e2[2]!,
      e1[0]! * e2[1]! - e1[1]! * e2[0]!,
    ];
    const ln = Math.hypot(n[0]!, n[1]!, n[2]!) || 1;
    n = n.map((v) => v / ln);
    if (n[2]! < 0) n = n.map((v) => -v);
    const type = c.forme === 'pavillon' ? 1 : 3;
    const a = T.sommet(p0[0]!, p0[1]!, zh, n, [0, h, 1, 0], [h, 0, gB, type], -1000);
    const b = T.sommet(p1[0]!, p1[1]!, zh, n, [0, h, 1, 0], [h, 0, gB, type], -1000);
    const s = T.sommet(
      sommet[0]!,
      sommet[1]!,
      sommet[2]!,
      n,
      [0, h + pointe, 1, 0],
      [h, 0, gB, type],
      -1000,
    );
    T.index.push(a, b, s);
  }
}

/** Étages gagnés : le haut du bâtiment monte, la façade se déplie avec ses fenêtres. */
const GLSL_ETAGE = /* glsl */ `
  attribute vec2 aEtage;
  uniform float uScene;
  // vrai : une autre scène dessine ce bâtiment, celle-ci le laisse de côté
  bool ailleurs() {
    return abs(texelFetch(uJeuA, caseEtat(aEtage.x), 0).r - uScene) > 0.5;
  }
  // renvoie : mètres gagnés par le bâtiment, montée de ce sommet, part de visite
  vec3 etagesGagnes(inout vec3 p) {
    vec2 e = texelFetch(uEtat, caseEtat(aEtage.x), 0).rg;
    float m = e.x * ${ETAGE.toFixed(1)};
    float z = p.z;
    #ifdef JEU
    p.z += m * aEtage.y;
    #else
    // un mur plié derrière son voisin ne se déplie qu'une fois ce voisin dépassé
    if (aEtage.y < 5e5) p.z = max(p.z + m, aEtage.y);
    #endif
    return vec3(m, p.z - z, e.y);
  }
`;

const VERTEX = /* glsl */ `
  attribute vec3 aN;
  attribute vec4 aMur;
  attribute vec4 aInfo;
  varying vec3 vP;
  varying vec3 vN;
  varying vec4 vMur;
  varying vec4 vInfo;
  varying float vDist;
  varying float vVisite;
  // couleur du dernier passage dans la rue du bâtiment : la même pour tout le bâtiment
  flat varying vec4 vRue;
  // ce que joue la maison : peur, suie, feu, fleurs
  flat varying vec4 vJeu;
  // seules les maisons qui se déforment en ont besoin : la ville entière ne les transporte pas
  #ifdef JEU
  flat varying float vFonte;
  // le point au repos : les motifs (fleurs, suie, coulées) restent accrochés à la maison
  varying vec3 vRepos;
  // la caméra, dans le repère des données
  flat varying vec3 vCam;
  #endif
  uniform sampler2D uTraces;
  ${GLSL_JOUR}
  ${GLSL_JEU}
  ${GLSL_ETAGE}
  void main() {
    if (ailleurs()) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    vec2 c = texelFetch(uEtat, caseEtat(aEtage.x), 0).ba;
    vJeu = texelFetch(uJeuA, caseEtat(aEtage.x), 0);
    vJeu.x = 0.0;
    // niveau 2 de la texture : la rue se lit jusqu'à une vingtaine de mètres, soit une maison
    vRue = aEtage.x > 0.5
      ? teinteRue(textureLod(uTraces, (c + ${B.toFixed(1)}) / ${(2 * B).toFixed(1)}, 2.0).rgb)
      : vec4(0.0);
    vP = position;
    vec3 g = etagesGagnes(vP);
    vN = aN;
    vMur = aMur;
    vMur.y += g.y;
    vInfo = aInfo;
    vInfo.x += g.x;
    vVisite = g.z;
    #ifdef JEU
    vRepos = vP;
    // la ville est un miroir (donnees.ts) : sa matrice est sa propre inverse
    vCam = (modelMatrix * vec4(cameraPosition, 1.0)).xyz;
    Corps k = corpsDe(aEtage.x);
    vJeu.x = k.b.x;
    vFonte = k.b.y;
    // la normale suit la déformation : on déplace aussi deux points voisins
    vec3 t1 = normalize(abs(aN.z) > 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(-aN.y, aN.x, 0.0));
    vec3 t2 = cross(aN, t1);
    vec3 p0 = deformer(k, vP);
    vec3 nd = cross(deformer(k, vP + 0.3 * t1) - p0, deformer(k, vP + 0.3 * t2) - p0);
    vN = normalize(nd);
    vP = p0;
    #endif
    vec4 m = modelMatrix * vec4(vP, 1.0);
    vDist = distance(m.xyz, cameraPosition);
    gl_Position = projectionMatrix * viewMatrix * m;
  }
`;

const FRAGMENT = /* glsl */ `
  uniform sampler2D uLampes;
  uniform sampler2D uTraces;
  uniform float uTemps;
  uniform vec2 uCentre;
  varying vec3 vP;
  varying vec3 vN;
  varying vec4 vMur;
  varying vec4 vInfo;
  varying float vDist;
  varying float vVisite;
  flat varying vec4 vRue;
  flat varying vec4 vJeu;
  #ifdef JEU
  flat varying float vFonte;
  varying vec3 vRepos;
  flat varying vec3 vCam;
  #else
  #define vRepos vP
  #endif
  ${GLSL_JOUR}
  ${GLSL_TETES}
  ${GLSL_PARURES}

  float h13(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.x + p.y) * p.z);
  }
  vec2 uvSol(vec2 p) { return (p + ${B.toFixed(1)}) / ${(2 * B).toFixed(1)}; }
  // intégrale d'un créneau [a, b] de période 1, puis sa moyenne sur une largeur w
  float creneauI(float x, float a, float b) { return floor(x) * (b - a) + clamp(fract(x), a, b) - a; }
  float creneauF(float x, float w, float a, float b) {
    w = max(w, 1e-4);
    return (creneauI(x + 0.5 * w, a, b) - creneauI(x - 0.5 * w, a, b)) / w;
  }

  void main() {
    float type = vInfo.w;
    vec3 n = normalize(vN);
    // GRAINE : une valeur constante sur un triangle arrive interpolée, à un millionième près ;
    // le hachage des fenêtres amplifie cet écart, et une fenêtre s'allumait par morceaux,
    // différents à chaque image quand la caméra bouge. On la ramène à sa valeur exacte.
    float gB = floor(vInfo.z * 4096.0 + 0.5) / 4096.0;
    float v = vMur.y;
    float hv = max(v, 0.0);
    float projecteur = vMur.z;
    vec2 qe = quartierEn(vP.xy);
    vec3 e = etats(qe.x);
    float allumage = smoothstep(0.2, 0.55, qe.x);   // réverbères, projecteurs, fenêtres

    vec3 alb;
    if (type < 0.5) alb = mix(${glsl('#C9BEA6')}, ${glsl('#DCD0B8')}, gB);
    else if (type < 1.5) alb = mix(${glsl('#B8643F')}, ${glsl('#93503A')}, fract(gB * 7.3));
    else if (type < 2.5) alb = mix(${glsl('#9C978F')}, ${glsl('#7E7C7E')}, fract(gB * 3.1));
    else if (type < 3.5) alb = ${glsl('#D3CAB8')};
    else {
      // la motte sous une maison arrachée : terre en couches, un reste d'herbe au bord
      float tn = bruitJ(vec2(vMur.x * 0.7, v * 1.6)) * 0.6 + bruitJ(vec2(vMur.x * 2.3, v * 3.0)) * 0.4;
      alb = mix(${glsl('#4A3323')}, ${glsl('#8A6644')}, tn) * mix(0.7, 1.0, smoothstep(-10.0, -1.0, v));
      alb = mix(alb, ${glsl('#6E8A4E')}, smoothstep(-1.7, -1.1, v + 0.7 * tn));
    }
    // l'émotion dominante du quartier teinte ses toits, plus légèrement le jour
    vec4 emo = emotionEn(vP.xy, true);
    float kt = type > 0.5 && type < 2.5 ? emo.a * mix(1.1, 0.88, e.x) : 0.0;
    // d'un toit à l'autre, plus ou moins de tuile : le quartier est coloré, pas repeint d'un bloc
    kt = min(1.0, kt * mix(0.7, 1.0, fract(gB * 11.7)));
    alb = teinter(alb, emo.rgb, kt);
    // la maison au bord d'un chemin prend sa couleur, toit compris (demande de MaxX-J, 10/12) ;
    // sauf le rouge de la colère sur les toits : la tuile est déjà rouge
    float rouge = step(max(vRue.g, vRue.b), 0.3 * vRue.r);
    // la peur éteint aussi la façade chaude du bâtiment visité
    float chaud = vVisite * (1.0 - vJeu.x);
    float kr = type < 0.5 ? 0.3 * vRue.a * (1.0 - chaud) : type < 2.5 ? 0.85 * vRue.a * (1.0 - rouge) : 0.0;
    alb = teinter(alb, vRue.rgb, kr);
    // bâtiment visité : façade plus chaude (palette : fenêtre chaude)
    if (type < 0.5) alb = mix(alb, ${glsl('#FFA957')} * 0.8, 0.5 * chaud * (1.0 - vJeu.y));

    // --- ce que la scène peint sur la maison ---
    bool toit = type > 0.5 && type < 2.5;
    vec4 amb = ambianceEn(vP.xy);
    float hSol = v + vP.z - vRepos.z;   // hauteur vraie, une fois la maison déformée
    float maille = max(fwidth(vRepos.x), fwidth(vRepos.y));
    float brillant = 0.0;
    float jardin = 0.0;
    vec3 braise = vec3(0.0);
    if (vJeu.w > 0.003 && toit) {
      // joie : le toit est un jardin. Il pousse par plaques, pas d'un coup
      float pousse = smoothstep(0.0, 0.25, vJeu.w * 1.25 - bruitJ(vRepos.xy * 0.35 + gB * 30.0));
      alb = mix(alb, parterre(vRepos.xy, maille), pousse);
      jardin = pousse;
      kt *= 1.0 - pousse;
      kr *= 1.0 - pousse;
    }
    if (vJeu.y > 0.003) {
      float s = type < 0.5 ? suieEn(vMur.x, hv, vInfo.x, gB) : 0.7 + 0.3 * bruitJ(vRepos.xy * 0.8);
      // la nuit, une cendre plus claire : le noir du jour y ferait des trous dans la ville
      vec3 cendre = mix(${glsl('#1B1715')}, ${glsl('#5A5258')}, 0.85 * (1.0 - e.x));
      alb = mix(alb, cendre, vJeu.y * s * (type < 0.5 ? 0.9 : 0.94));
      kt *= 1.0 - vJeu.y;
      kr *= 1.0 - vJeu.y;
      // toit en feu : la charpente rougeoie entre les tuiles
      float cr = bruitJ(vRepos.xy * 1.3) * 0.6 + bruitJ(vRepos.xy * 0.45 + uJeuT * 0.12) * 0.5;
      if (toit) braise = vec3(1.0, 0.14, 0.012) * 2.2 * vJeu.z * smoothstep(0.55, 0.8, cr);
      else if (type < 0.5) braise = vec3(1.0, 0.16, 0.015) * 0.9 * vJeu.z * smoothstep(vInfo.x - 3.5, vInfo.x, v) * cr;
    }
    #ifdef JEU
    if (vFonte > 0.003 && type < 2.5) {
      // dégoût : le toit est couvert, la coulée descend sur les murs
      float ep;
      vec2 pente = vec2(0.0);
      if (type < 0.5) {
        vec2 q = vec2(vMur.x, (vInfo.x - v) - 9.0 * (vFonte - 1.0));
        ep = couleeEn(q, gB);
        pente = vec2(couleeEn(q + vec2(0.12, 0.0), gB), couleeEn(q + vec2(0.0, 0.12), gB)) - ep;
        pente *= (1.0 - smoothstep(0.0, 0.7, ep)) / 0.12;
      } else {
        float a = bruitJ(vRepos.xy * 0.5 + gB * 40.0);
        ep = a + 1.75 * vFonte - 1.1;
        pente = (vec2(bruitJ((vRepos.xy + vec2(0.3, 0.0)) * 0.5 + gB * 40.0), bruitJ((vRepos.xy + vec2(0.0, 0.3)) * 0.5 + gB * 40.0)) - a) * 3.0;
      }
      float la = max(0.04, fwidth(ep));
      float k = smoothstep(-la, la, ep);
      // l'ombre de la coulée sur le mur, puis la matière, bombée
      alb *= 1.0 - 0.35 * smoothstep(-0.5, 0.0, ep) * (1.0 - k);
      alb = mix(alb, matiereCoulee(ep), k);
      kt *= 1.0 - k;
      kr *= 1.0 - k;
      if (type < 0.5) n = normalize(n + k * 0.8 * (-pente.x * vec3(-n.y, n.x, 0.0) + pente.y * vec3(0.0, 0.0, 1.0)));
      else n = normalize(n - k * vec3(pente, 0.0));
      brillant = k;
    }
    #endif

    float o = e.x > 0.01 ? ombreEn(vP + n * 0.8) : 1.0;
    vec3 L = durcir(lumiereCiel(n, e, o), vP.xy, o, e);

    // réverbères et balades : lus un peu devant le mur (côté rue)
    vec2 ps = vP.xy + n.xy * 3.5;
    vec3 lamp = texture2D(uLampes, uvSol(ps)).rgb * allumage;
    vec3 tr = texture2D(uTraces, uvSol(ps)).rgb;
    float mur = type < 0.5 ? 1.0 : 0.22;
    L += lamp * 7.0 * exp(-hv / 5.0) * mur;
    L += tr * 5.0 * exp(-hv / 14.0) * (type < 0.5 ? 1.0 : 0.6);
    L += lueurTetes(vP, n) * 6.0 * (1.0 - 0.85 * e.x) * (type < 0.5 ? 1.0 : 0.6);
    // sous la pluie, le soleil se voile ; près d'un incendie, tout rougeoie
    L *= 1.0 - 0.42 * amb.x * e.x;
    L += lueurFeu(amb.z, hSol) * mix(1.5, 0.5, e.x) * (type < 0.5 ? 1.0 : 0.5) * (1.0 - 0.5 * vJeu.z);
    // les façades d'une rue empruntée en prennent la couleur, de jour aussi
    vec4 rue = teinteRue(tr);
    if (type < 0.5) alb = teinter(alb, rue.rgb, rue.a * 0.6 * e.x * exp(-hv / 9.0));
    L = neutre(L, 0.8 * max(kt, kr) * (1.0 - e.x));
    vec3 col = alb * L;
    // le soir, les lumières chaudes mangent les teintes froides : le toit en renvoie un peu lui-même
    vec3 emis = (lueur(emo.rgb) * kt * (1.0 - kr) + lueur(vRue.rgb) * kr) * (0.2 * e.y + 0.17 * e.z) + braise;
    // le soir, les lampions éclairent les toits fleuris
    emis += jardin * alb * (vec3(0.55, 0.42, 0.3) * e.y + vec3(0.34, 0.25, 0.2) * e.z);
    #ifdef JEU
    if (brillant > 0.01) {
      // la coulée est mouillée : un reflet du soleil ou de la lune, et un peu du ciel
      vec3 vers = normalize(vCam - vP);
      float sp = pow(max(dot(n, normalize(vers + normalize(mix(LUNE, SOLEIL, e.x)))), 0.0), 48.0);
      emis += brillant * (sp * mix(0.35, 1.5, e.x) + 0.05 * e.y + 0.03 * e.z) * vec3(0.95, 1.0, 0.8);
      emis += brillant * ${glsl('#9AA53A')} * 0.1 * (1.0 - e.x);
    }
    #endif

    // pied des murs plus sombre (contact avec le sol)
    if (type < 0.5) col *= 0.55 + 0.45 * smoothstep(-0.5, 2.5, v);

    if (projecteur > 0.5) {
      vec3 sans = emis;
      // mise en lumière : projecteurs au pied, cônes nets en bas, lumière fondue en haut
      float hTot = max(vInfo.x, 1.0);
      if (type < 0.5) {
        // un monument, pas un bloc : pilastres tous les 5,5 m et hautes baies entre eux,
        // sombres le jour, chaudes la nuit (vitraux, lumière de l'intérieur)
        float pu = fract(vMur.x / 5.5);
        float fwu = fwidth(vMur.x) / 5.5;
        float pil = smoothstep(0.0, 0.06 + fwu, pu) * (1.0 - smoothstep(0.86 - fwu, 0.92, pu));
        col *= mix(0.78, 1.0, pil);
        float baie = smoothstep(0.3 - fwu, 0.3 + fwu, pu) * (1.0 - smoothstep(0.62 - fwu, 0.62 + fwu, pu))
                   * smoothstep(0.22, 0.24, v / hTot) * (1.0 - smoothstep(0.74, 0.76, v / hTot))
                   * step(2.0, vMur.w);
        baie *= 1.0 - smoothstep(0.25, 0.5, fwu);
        col = mix(col, col * 0.35 + ${glsl('#2A3346', 0.2)} * e.x, baie);
        emis += ${glsl('#FFA957')} * 1.4 * baie * allumage;
        float cone = pow(0.5 + 0.5 * cos(6.2832 * vMur.x / 5.5), 3.0);
        float bas = exp(-hv / 7.0);
        float haut = smoothstep(0.0, 1.0, hv / hTot);
        float k = 0.12 + 0.75 * mix(1.0, cone, bas) * (0.25 + 0.9 * bas) * (1.0 - 0.55 * haut);
        emis += alb * ${glsl('#FFCF86')} * k * allumage * (projecteur > 1.5 ? 1.05 : 0.9);
      } else {
        emis += alb * ${glsl('#FFA957')} * 0.28 * allumage;
      }
      if (projecteur > 1.5 && type < 0.5) {
        // repère : un liseré de lumière en haut des murs et aux angles (au moins 1,2 px)
        float w = max(0.35, 1.2 * fwidth(vMur.x));
        float wv = max(0.35, 1.2 * fwidth(v));
        float bord = max(1.0 - smoothstep(wv * 0.5, wv, hTot - v),
                         max(1.0 - smoothstep(w * 0.5, w, vMur.x), 1.0 - smoothstep(w * 0.5, w, vMur.w - vMur.x)));
        bord *= step(0.0, v);
        emis += ${glsl('#FFE7A8')} * 1.8 * bord * mix(0.4, 1.0, allumage);
      }
      // la peur éteint aussi les projecteurs
      emis = mix(emis, sans, 0.94 * vJeu.x);
    } else if (type < 0.5 && vInfo.y >= 0.0) {
      // fenêtres
      float hTot = vInfo.x;
      float gM = floor(vInfo.y * 4096.0 + 0.5) / 4096.0;
      float Lm = vMur.w;
      float cw = 3.0 + 0.8 * fract(gM * 13.7);
      float nc = floor(Lm / cw);
      float u = vMur.x - 0.5 * (Lm - nc * cw);
      // étages en coordonnée continue (rez de 3,4 m, puis 3 m) ; fenêtres filtrées sur la taille
      // exacte du pixel (créneau intégré) : stables quand la caméra bouge d'une fraction de pixel
      float y = v < ${REZ.toFixed(1)} ? v / ${REZ.toFixed(1)} : 1.0 + (v - ${REZ.toFixed(1)}) / ${ETAGE.toFixed(1)};
      float et = floor(y);
      float fv = fract(y);
      float xu = u / cw;
      float colonne = floor(xu);
      float du = fwidth(xu);
      float dv = fwidth(y);
      bool boutique = et < 0.5 && fract(gB * 5.3) < 0.55;
      float u0 = boutique ? 0.08 : 0.28;
      float v0 = boutique ? 0.06 : 0.24;
      float v1 = boutique ? 0.74 : 0.82;
      float fen = creneauF(xu, du, u0, 1.0 - u0) * creneauF(y, dv, v0, v1);
      float valide = step(0.0, u) * step(u, nc * cw) * step(0.0, v) * step(v, hTot - 0.6) * step(0.5, nc);
      fen *= valide;
      // fenêtres allumées : le nombre de messages du quartier (bible), et le réveil par les balades
      vec3 ev = textureLod(uTraces, uvSol(vP.xy), 3.0).rgb;
      float w = clamp(dot(ev, vec3(0.35, 0.5, 0.15)) * 9.0, 0.0, 1.0);
      float p = (boutique ? 0.5 + 0.4 * w : mix(0.05, 0.3, qe.y) + 0.35 * w) * allumage;
      // un bâtiment visité garde ses fenêtres allumées, même le jour
      p = max(p, 0.85 * vVisite);
      // peur : tout le monde a éteint, sauf une fenêtre de temps en temps
      p = mix(p, 0.035, vJeu.x);
      // colère : le feu est dans toutes les pièces
      p = max(p, 0.96 * vJeu.z);
      float hw = h13(vec3(gM * 97.0, et, colonne));
      // s'allume en fondu (pas de saut quand la lumière d'une balade arrive)
      float allume = smoothstep(hw - 0.06, hw, p);
      float hc2 = h13(vec3(colonne + 3.0, et * 1.7, gM * 31.0));
      // lumières de la palette ; 30 % d'émotion du quartier, 70 % de lumière chaude
      vec3 cf = hc2 < 0.6 ? ${glsl('#FFCF86')} : ${glsl('#FFE7A8')};
      cf = mix(cf, emo.rgb * 1.4, 0.3 * emo.a);
      cf = mix(cf, ${glsl('#FFA957')}, 0.5 * vVisite);
      float intens = boutique ? 1.6 : 1.0 + 1.3 * h13(vec3(colonne, et, gM));
      if (vJeu.z > 0.003) {
        // fenêtre rouge, plus vive en bas ; elle respire lentement, chacune à son rythme
        cf = mix(cf, mix(vec3(1.0, 0.004, 0.001), vec3(1.0, 0.035, 0.003), 1.0 - fv), vJeu.z);
        intens = mix(intens, 0.95 + 0.15 * sin(uJeuT * 1.3 + hc2 * 40.0), vJeu.z);
      }
      vec3 eF = cf * intens * allume * fen;
      // vitre éteinte : le jour, le reflet du ciel ; la nuit, plus sombre que le mur
      vec3 vitre = mix(col * 0.45 + ${glsl('#1A2140', 0.25)}, ${glsl('#5C6E86')} * (0.35 + 0.65 * o) * L * 0.9, e.x);
      // peur, ou maison brûlée : des trous noirs
      vitre = mix(vitre, ${glsl('#0C0D18')}, max(0.85 * vJeu.x, 0.8 * vJeu.y * (1.0 - vJeu.z)));
      col = mix(col, vitre, fen * (1.0 - allume) * (1.0 - brillant));
      eF *= 1.0 - brillant;
      // de loin, la moyenne : rien de plus fin que 3 px (pas de scintillement en tournant)
      vec3 moyen = mix(${glsl('#FFCF86')}, vec3(1.3, 0.03, 0.004), vJeu.z) * p * 0.24 * 1.55 * valide;
      float loin = smoothstep(0.12, 0.3, max(du, dv));
      emis += mix(eF, moyen, loin);
      col = mix(col, mix(col, vitre, 0.24 * valide * (1.0 - p)), loin);
    }

    // peur : le brouillard cache le bas des maisons et leurs lumières
    if (amb.y > 0.004) {
      col = brouillard(col, amb.y, vP.xy, hSol, e);
      emis *= 1.0 - 0.8 * amb.y * (1.0 - smoothstep(3.0, 22.0, hSol));
    }
    // au-delà du cadre : la nuit s'éteint, le jour se perd dans la brume
    float bord = 1.0 - smoothstep(1350.0, 2000.0, distance(vP.xy, uCentre));
    col = mix(col * mix(0.15, 1.0, bord), mix(brume(), col, bord), e.x);
    emis *= bord * bord;
    float f = 1.0 - exp(-vDist * densite());
    vec3 c = mix(col, brume(), f) + emis * (1.0 - 0.75 * f);
    gl_FragColor = vec4(c, 1.0);
  }
`;
