// Les bâtiments ordinaires : volumes extrudés depuis les emprises OpenStreetMap, à tous les zooms,
// avec des toits à pans (squelette droit précalculé, voir outils/toits.ts) et des cheminées.
// Tout est en aplats, sans dégradé : chaque face prend la couleur que lui donnerait iso.py.
// Au zoom, le shader dessine sur les murs la façade des génériques de withRen : travées, fenêtres
// encadrées, volets, cordons, corniche, portes, vitrines et stores ; sur les toits, les rangs de tuiles.
// Un étage qui pousse = le volume monte de 3 m et la façade se répète un étage plus haut.
import * as THREE from 'three';
import type { Couche, Toits } from './lire-ville';
import {
  hex,
  CREPUSCULE,
  CREP_NUIT,
  CREP_VOILE,
  FONDU_QUARTIER,
  FENETRE_CHAUDE,
  TOITS,
  ENCRE,
  type Rvb,
} from './couleurs';
import { MAX_QUARTIERS, quartierDe, type Quartier } from './quartiers';
import { PROPRE, ZOOM_LIEU, ZOOM_QUARTIER } from './propre';
import { STYLE_CLOCHER, type Clocher, type FicheBatiment } from './lieux';
import { MAQUETTE } from './maquette';

export const REZ = 3.4; // hauteur du rez-de-chaussée (génériques : 3,4 à 3,6 m)
export const ETAGE = 3.0; // hauteur d'un étage (génériques : 3 m)
const PENTE = 0.32; // pente des toits des génériques
const T_MAX = 4.2; // au-delà de 4,2 m du bord, le toit devient une terrasse (îlots profonds)
const LARGEUR_ETAT = 512;
// iso.py, Scene.shadow ; soleil plus bas dans la maquette (ville-dessins.ts, OMBRE_LONGUE)
const OMBRE_K = MAQUETTE ? 0.62 : 0.26;

export const LUMIERE = (() => {
  const l = [-0.35, 0.55, 0.76];
  const n = Math.hypot(...l);
  return l.map((v) => v / n) as [number, number, number];
})();
export const eclairage = (nx: number, ny: number, nz: number) => {
  const n = Math.hypot(nx, ny, nz) || 1;
  return Math.max(0, (nx * LUMIERE[0] + ny * LUMIERE[1] + nz * LUMIERE[2]) / n);
};

export interface Teinte {
  mur: string;
  volet: string;
  toit?: string;
}

export interface Batiments {
  mesh: THREE.Mesh;
  ombres: THREE.Mesh;
  /** Par bâtiment : r = étages en plus, g = visité, b = masqué (volet fermé), a = libre. */
  etat: Float32Array;
  texEtat: THREE.DataTexture;
  n: number;
  cx: Float32Array;
  cy: Float32Array;
  quartier: Uint8Array;
  etages: Uint8Array;
  visible: Uint8Array;
  triangles: number;
  uniforms: Record<string, THREE.IUniform>;
}

export function aleatoire(i: number) {
  let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Tableaux qui grandissent : on ne connaît pas d'avance le nombre de triangles des toits. */
class Tampon {
  pos: number[] = [];
  info: number[] = [];
  mur: number[] = [];
  coul: number[] = [];
  volet: number[] = [];
  graine: number[] = [];
  q2: number[] = [];
  style: number[] = [];
  index: number[] = [];
  v = 0;
  /** Style de façade du bâtiment en cours (lieux.ts, STYLE_FACADE ; 0 = générique). */
  styleCourant = 0;
  /** Quartier voisin et part de son humeur, pour le bâtiment en cours (limite fondue). */
  voisin: [number, number] = [0, 0];
  sommet(
    x: number,
    y: number,
    z: number,
    info: [number, number, number, number],
    mur: [number, number, number, number],
    coul: number[],
    volet: number[],
    graine: [number, number],
  ) {
    this.pos.push(x, y, z);
    this.info.push(...info);
    this.mur.push(...mur);
    this.coul.push(...coul);
    this.volet.push(...volet);
    this.graine.push(...graine);
    this.q2.push(...this.voisin);
    this.style.push(this.styleCourant);
    return this.v++;
  }
}

/** Coupe un polygone (x, y, t) en deux le long de t = tmax : la pente en dessous, la terrasse au-dessus. */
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

/**
 * Teinte de tuiles. Avant : tirée au hasard par bâtiment (damier). Essai propre : une teinte
 * dominante par îlot d'environ 80 m, que prennent 4 toits sur 5 ; le reste garde sa teinte
 * (celle du SVG générique, sinon le hasard).
 */
/** Teinte de tuile : orange à brun-rouge, assez saturée (ni ardoise, ni zinc, ni coupole blanche). */
function estTuile([r, g, b]: Rvb) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return max === r && r - b > 0.18 && (max - min) / Math.max(max, 1e-6) > 0.3;
}

function toitDe(b: number, x: number, y: number, generique?: string) {
  const hasard = generique ?? TOITS[Math.floor(aleatoire(b + 7919) * TOITS.length)]!;
  if (!PROPRE || aleatoire(b + 104729) > 0.8) return hasard;
  const ilot = Math.floor(x / 80) * 7919 + Math.floor(y / 80) * 104723;
  return TOITS[Math.floor(aleatoire(ilot) * TOITS.length)]!;
}

export function construireBatiments(
  c: Couche,
  toits: Toits | null,
  quartiers: Quartier[],
  teintes: Teinte[],
  /** 1 = bâtiment retiré (un dessin de repère le remplace, voir reperes.ts) */
  retires: Uint8Array,
  /** Lieux importants (lieux.ts) : hauteur réelle, toit, style de façade, couleurs, clochers. */
  fiches: Map<number, FicheBatiment> = new Map(),
): Batiments {
  const n = c.n;
  const cx = new Float32Array(n);
  const cy = new Float32Array(n);
  const quartier = new Uint8Array(n);
  const etages = new Uint8Array(n);
  const visible = new Uint8Array(n);
  const T = new Tampon();

  for (let b = 0; b < n; b++) {
    const d0 = c.debut[b]!;
    const k = c.debut[b + 1]! - d0;
    let sx = 0;
    let sy = 0;
    let aire = 0;
    for (let i = 0; i < k; i++) {
      const x0 = c.pts[2 * (d0 + i)]!;
      const y0 = c.pts[2 * (d0 + i) + 1]!;
      const x1 = c.pts[2 * (d0 + ((i + 1) % k))]!;
      const y1 = c.pts[2 * (d0 + ((i + 1) % k)) + 1]!;
      sx += x0;
      sy += y0;
      aire += (x0 * y1 - x1 * y0) / 2;
    }
    cx[b] = sx / k;
    cy[b] = sy / k;
    etages[b] = c.attr[b]! & 255;
    visible[b] = retires[b] ? 0 : 1;
    if (!visible[b]) continue;
    const q = quartierDe(quartiers, cx[b]!, cy[b]!);
    quartier[b] = q;
    // limite entre deux quartiers fondue sur ~200 m, comme au sol : pas de damier de lumières
    let q2 = q;
    let d2 = Infinity;
    const d1 = Math.hypot(quartiers[q]!.x - cx[b]!, quartiers[q]!.y - cy[b]!);
    quartiers.forEach((o, i) => {
      if (i === q) return;
      const dd = Math.hypot(o.x - cx[b]!, o.y - cy[b]!);
      if (dd < d2) {
        d2 = dd;
        q2 = i;
      }
    });
    T.voisin = [q2, 0.5 * (1 - THREE.MathUtils.smootherstep(d2 - d1, 0, FONDU_QUARTIER))];
    const fiche = fiches.get(b);
    const h = fiche?.h ?? REZ + ETAGE * (etages[b]! - 1);
    if (fiche?.h) etages[b] = Math.max(1, Math.round(fiche.h / 3.4));
    const te = teintes[Math.floor(aleatoire(b) * teintes.length)]!;
    const cm = hex(fiche?.mur ?? te.mur);
    const cv = hex(te.volet);
    let ct = hex(fiche?.toit ?? toitDe(b, cx[b]!, cy[b]!, te.toit));
    // maquette : les tuiles relevées sur la photo aérienne (saturées pour la palette) sortaient
    // en orange vif à côté des dessins ; on les rapproche des tuiles de la bible
    if (MAQUETTE && fiche?.toit && estTuile(ct)) {
      const bible = hex(toitDe(b, cx[b]!, cy[b]!));
      ct = ct.map((v, i) => v * 0.35 + bible[i]! * 0.65) as Rvb;
    }
    T.styleCourant = fiche?.style ?? 0;
    // style de la façade générique : boutiques au rez, balcons au premier (bit 0 et 1)
    const style = fiche?.style
      ? 0
      : (aleatoire(b + 31) < 0.45 ? 1 : 0) + (aleatoire(b + 57) < 0.35 ? 2 : 0);
    const pt = (i: number) => [c.pts[2 * (d0 + (i % k))]!, c.pts[2 * (d0 + (i % k)) + 1]!] as const;

    // --- murs : seulement ceux tournés vers la caméra (+x, +y), elle ne tourne jamais ---
    for (let i = 0; i < k; i++) {
      const [ax, ay] = pt(i);
      const [bx, by] = pt(i + 1);
      const dx = bx - ax;
      const dy = by - ay;
      if (dy - dx <= 1e-6) continue;
      const L = Math.hypot(dx, dy);
      const d = eclairage(dy / L, -dx / L, 0);
      const gr = aleatoire(b * 131 + i);
      const inf: [number, number, number, number] = [b, q, 0, d];
      const s0 = T.sommet(ax, ay, 0, inf, [0, 0, 0, h], cm, cv, [L, gr + style]);
      const s1 = T.sommet(bx, by, 0, inf, [L, 0, 0, h], cm, cv, [L, gr + style]);
      const s2 = T.sommet(bx, by, h, inf, [L, h, 1, h], cm, cv, [L, gr + style]);
      const s3 = T.sommet(ax, ay, h, inf, [0, h, 1, h], cm, cv, [L, gr + style]);
      T.index.push(s0, s1, s2, s0, s2, s3);
    }

    // --- toit : faces du squelette droit, coupées en terrasse au-delà de T_MAX ---
    const nf = toits ? toits.faces[toits.debutFaces[b]!]! : 0;
    let sommetHaut: number[] | null = null;
    if (toits && nf > 0 && !fiche?.plat) {
      let o = toits.debutFaces[b]! + 1;
      const n0 = toits.debutNoeuds[b]!;
      const sommetDe = (j: number) => {
        if (j < k) return [...pt(j), 0];
        const m = 3 * (n0 + j - k);
        return [toits.noeuds[m]!, toits.noeuds[m + 1]!, toits.noeuds[m + 2]!];
      };
      for (let f = 0; f < nf; f++) {
        const m = toits.faces[o++]!;
        const idx = Array.from(toits.faces.subarray(o, o + m));
        o += m;
        const poly = idx.map(sommetDe);
        // l'égout de la face : ses deux sommets du contour, consécutifs
        let ea = -1;
        for (let a = 0; a < m; a++) {
          const i1 = idx[a]!;
          const i2 = idx[(a + 1) % m]!;
          if (i1 < k && i2 < k && ((i1 + 1) % k === i2 || (i2 + 1) % k === i1)) ea = a;
        }
        const A = poly[ea >= 0 ? ea : 0]!;
        const B = poly[ea >= 0 ? (ea + 1) % m : 1]!;
        const L = Math.hypot(B[0]! - A[0]!, B[1]! - A[1]!) || 1;
        const ux = (B[0]! - A[0]!) / L;
        const uy = (B[1]! - A[1]!) / L;
        const { bas, haut } = couper(poly, T_MAX);
        const gr = aleatoire(b * 977 + f);
        for (const [partie, plat] of [
          [bas, false],
          [haut, true],
        ] as const) {
          if (partie.length < 3) continue;
          // normale réelle du morceau (Newell)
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
          if (nz < 0) {
            nx = -nx;
            ny = -ny;
            nz = -nz;
          }
          const d = eclairage(nx, ny, nz);
          const base = T.v;
          for (const p of partie) {
            const s = (p[0]! - A[0]!) * ux + (p[1]! - A[1]!) * uy;
            const t = Math.min(p[2]!, T_MAX);
            T.sommet(p[0]!, p[1]!, h + t * PENTE, [b, q, plat ? 2 : 1, d], [s, t, 1, h], ct, cv, [
              0,
              gr,
            ]);
            if (!plat && (!sommetHaut || p[2]! > sommetHaut[2]!) && p[2]! > 1.2) sommetHaut = p;
          }
          for (const tri of trianguler(partie))
            T.index.push(base + tri[0]!, base + tri[1]!, base + tri[2]!);
        }
      }
    } else {
      // pas de squelette : toit plat
      const base = T.v;
      const contour: number[][] = [];
      for (let i = 0; i < k; i++) {
        const [x, y] = pt(i);
        contour.push([x, y, 0]);
        T.sommet(x, y, h, [b, q, 2, LUMIERE[2]], [0, 0, 1, h], ct, cv, [0, 0]);
      }
      for (const tri of trianguler(contour))
        T.index.push(base + tri[0]!, base + tri[1]!, base + tri[2]!);
    }

    // --- cheminée : un petit bloc enduit près du faîtage, pour les maisons ---
    if (!fiche && sommetHaut && aire > 35 && aire < 1500 && aleatoire(b + 4242) < 0.75) {
      const [px, py, pt0] = sommetHaut as [number, number, number];
      const z0 = h + Math.min(pt0, T_MAX) * PENTE - 0.3;
      const z1 = z0 + 1.3;
      const w = 0.35;
      const ox = px - 0.9 * aleatoire(b + 1);
      const oy = py - 0.9 * aleatoire(b + 2);
      const faces: [[[number, number], [number, number]], number][] = [
        [
          [
            [ox + w, oy - w],
            [ox + w, oy + w],
          ],
          eclairage(1, 0, 0),
        ],
        [
          [
            [ox + w, oy + w],
            [ox - w, oy + w],
          ],
          eclairage(0, 1, 0),
        ],
      ];
      for (const [[[ax, ay], [bx, by]], d] of faces) {
        const inf: [number, number, number, number] = [b, q, 4, d];
        const s0 = T.sommet(ax, ay, z0, inf, [0, 0, 1, h], cm, cv, [0, 0]);
        const s1 = T.sommet(bx, by, z0, inf, [0, 0, 1, h], cm, cv, [0, 0]);
        const s2 = T.sommet(bx, by, z1, inf, [0, 0, 1, h], cm, cv, [0, 0]);
        const s3 = T.sommet(ax, ay, z1, inf, [0, 0, 1, h], cm, cv, [0, 0]);
        T.index.push(s0, s1, s2, s0, s2, s3);
      }
      const inf: [number, number, number, number] = [b, q, 4, LUMIERE[2]];
      const s0 = T.sommet(ox - w, oy - w, z1, inf, [0, 0, 1, h], cm, cv, [0, 0]);
      const s1 = T.sommet(ox + w, oy - w, z1, inf, [0, 0, 1, h], cm, cv, [0, 0]);
      const s2 = T.sommet(ox + w, oy + w, z1, inf, [0, 0, 1, h], cm, cv, [0, 0]);
      const s3 = T.sommet(ox - w, oy + w, z1, inf, [0, 0, 1, h], cm, cv, [0, 0]);
      T.index.push(s0, s1, s2, s0, s2, s3);
    }

    // --- clochers (position relevée par l'IGN, forme d'après photo) : tour carrée dans l'axe de l'église ---
    if (fiche?.clochers.length) {
      let ux = 1;
      let uy = 0;
      let best = 0;
      for (let i = 0; i < k; i++) {
        const [ax, ay] = pt(i);
        const [bx, by] = pt(i + 1);
        const L = Math.hypot(bx - ax, by - ay);
        if (L > best) {
          best = L;
          ux = (bx - ax) / L;
          uy = (by - ay) / L;
        }
      }
      for (const cl of fiche.clochers) clocher(T, b, q, cl, ux, uy, cm, ct, cv);
    }
    T.styleCourant = 0;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(T.pos, 3));
  geo.setAttribute('aInfo', new THREE.Float32BufferAttribute(T.info, 4));
  geo.setAttribute('aMur', new THREE.Float32BufferAttribute(T.mur, 4));
  geo.setAttribute('aCoul', new THREE.Float32BufferAttribute(T.coul, 3));
  geo.setAttribute('aVolet', new THREE.Float32BufferAttribute(T.volet, 3));
  geo.setAttribute('aGraine', new THREE.Float32BufferAttribute(T.graine, 2));
  geo.setAttribute('aQ2', new THREE.Float32BufferAttribute(T.q2, 2));
  geo.setAttribute('aStyle', new THREE.Float32BufferAttribute(T.style, 1));
  geo.setIndex(
    T.v > 65535
      ? new THREE.Uint32BufferAttribute(T.index, 1)
      : new THREE.Uint16BufferAttribute(T.index, 1),
  );
  geo.computeBoundingSphere();
  geo.computeBoundingBox();

  const hauteurTex = Math.ceil(n / LARGEUR_ETAT);
  const etat = new Float32Array(LARGEUR_ETAT * hauteurTex * 4);
  const texEtat = new THREE.DataTexture(
    etat,
    LARGEUR_ETAT,
    hauteurTex,
    THREE.RGBAFormat,
    THREE.FloatType,
  );
  texEtat.needsUpdate = true;

  const uniforms: Record<string, THREE.IUniform> = {
    uEtat: { value: texEtat },
    uEtage: { value: ETAGE },
    uDetail: { value: 1 },
    uZoom: { value: 1 },
    uLum: { value: new Float32Array(MAX_QUARTIERS) },
    uEmo: { value: Array.from({ length: MAX_QUARTIERS }, () => new THREE.Vector4()) },
    uFen: { value: Array.from({ length: MAX_QUARTIERS }, () => new THREE.Vector3(1, 0.9, 0.66)) },
    uAllume: { value: new Float32Array(MAX_QUARTIERS) },
  };
  const mesh = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      side: THREE.DoubleSide,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 10;

  // Ombres portées : la même géométrie, écrasée au sol dans la direction opposée à la lumière.
  // Le pochoir (stencil) n'assombrit chaque pixel qu'une fois, même là où les ombres se croisent.
  const ombres = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: VERTEX_OMBRE,
      fragmentShader: FRAGMENT_OMBRE,
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      stencilWrite: true,
      stencilRef: 1,
      stencilFunc: THREE.NotEqualStencilFunc,
      stencilZPass: THREE.ReplaceStencilOp,
    }),
  );
  ombres.frustumCulled = false;
  ombres.renderOrder = 5;
  return {
    mesh,
    ombres,
    etat,
    texEtat,
    n,
    cx,
    cy,
    quartier,
    etages,
    visible,
    triangles: T.index.length / 3,
    uniforms,
  };
}

/**
 * Clocher : tour carrée posée au point relevé par l'IGN, orientée comme le plus long mur de l'église ;
 * abat-sons au sommet (style 7 du shader). Côté, hauteur et couverture d'après les photos : pavillon de
 * tuiles, flèche ou cône de pierre, ou sommet en terrasse.
 */
function clocher(
  T: Tampon,
  b: number,
  q: number,
  cl: Clocher,
  ux: number,
  uy: number,
  cm: number[],
  ct: number[],
  cv: number[],
) {
  const { x, y, h: hT, forme } = cl;
  const r = (cl.cote || 6.6) / 2;
  const couvCoupole = cl.couv ? hex(cl.couv) : cm;
  if (forme === 'coupole' && cl.base !== undefined) {
    // coupole posée sur le toit : tambour puis calotte, sans tour
    coupole(T, b, q, x, y, r, cl.base, hT, cm, couvCoupole, cv);
    return;
  }
  const wx = -uy;
  const wy = ux;
  const coin = (su: number, sw: number): [number, number] => [
    x + (ux * su + wx * sw) * r,
    y + (uy * su + wy * sw) * r,
  ];
  const C = [coin(-1, -1), coin(1, -1), coin(1, 1), coin(-1, 1)];
  T.styleCourant = STYLE_CLOCHER;
  // couverture : tuiles du toit (pavillon), pierre un peu plus sombre que le mur (flèche, cône, terrasse)
  const pierre = cm.map((v) => v * 0.86);
  const couv = forme === 'pavillon' ? ct : pierre;
  const sommet =
    forme === 'terrasse' ? hT : hT + (forme === 'pavillon' ? r * 0.95 : (cl.fleche ?? r * 2.5));
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = C[i]!;
    const [bx, by] = C[(i + 1) % 4]!;
    const dx = bx - ax;
    const dy = by - ay;
    const L = Math.hypot(dx, dy);
    // mur, seulement s'il est tourné vers la caméra
    if (dy - dx > 1e-6) {
      const d = eclairage(dy / L, -dx / L, 0);
      const inf: [number, number, number, number] = [b, q, 0, d];
      const s0 = T.sommet(ax, ay, 0, inf, [0, 0, 0, hT], cm, cv, [L, 0.5]);
      const s1 = T.sommet(bx, by, 0, inf, [L, 0, 0, hT], cm, cv, [L, 0.5]);
      const s2 = T.sommet(bx, by, hT, inf, [L, hT, 1, hT], cm, cv, [L, 0.5]);
      const s3 = T.sommet(ax, ay, hT, inf, [0, hT, 1, hT], cm, cv, [L, 0.5]);
      T.index.push(s0, s1, s2, s0, s2, s3);
    }
    if (forme === 'terrasse' || forme === 'coupole') continue;
    // pan du pavillon, de la flèche ou du cône : rangs parallèles à l'égout
    const nx = dy * (sommet - hT);
    const ny = -dx * (sommet - hT);
    const nz = r * L;
    const n = Math.hypot(nx, ny, nz);
    const inf: [number, number, number, number] = [b, q, 1, eclairage(nx / n, ny / n, nz / n)];
    const s0 = T.sommet(ax, ay, hT, inf, [0, 0, 1, hT], couv, cv, [0, 0.5]);
    const s1 = T.sommet(bx, by, hT, inf, [L, 0, 1, hT], couv, cv, [0, 0.5]);
    const s2 = T.sommet(x, y, sommet, inf, [L / 2, r, 1, hT], couv, cv, [0, 0.5]);
    T.index.push(s0, s1, s2);
  }
  if (forme === 'terrasse') {
    // sommet plat bordé d'un parapet : un carré de pierre au niveau hT
    const inf: [number, number, number, number] = [b, q, 2, eclairage(0, 0, 1)];
    const s = C.map(([px, py]) => T.sommet(px, py, hT, inf, [0, 0, 1, hT], pierre, cv, [0, 0.5]));
    T.index.push(s[0]!, s[1]!, s[2]!, s[0]!, s[2]!, s[3]!);
  }
  if (forme === 'coupole') coupole(T, b, q, x, y, r * 0.92, hT, hT, cm, couvCoupole, cv);
}

/** Coupole : tambour à 16 pans (de z0 à z1) puis calotte en demi-sphère, en aplats éclairés. */
function coupole(
  T: Tampon,
  b: number,
  q: number,
  x: number,
  y: number,
  r: number,
  z0: number,
  z1: number,
  cm: number[],
  cd: number[],
  cv: number[],
) {
  const N = 16;
  const K = 4;
  const P = (a: number, phi: number): [number, number, number] => [
    x + r * Math.cos(phi) * Math.cos(a),
    y + r * Math.cos(phi) * Math.sin(a),
    z1 + r * Math.sin(phi),
  ];
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * 2 * Math.PI;
    const a1 = ((i + 1) / N) * 2 * Math.PI;
    const am = (a0 + a1) / 2;
    const nx = Math.cos(am);
    const ny = Math.sin(am);
    // tambour, seulement les pans tournés vers la caméra
    if (z1 - z0 > 0.05 && nx + ny > 0) {
      const inf: [number, number, number, number] = [b, q, 3, eclairage(nx, ny, 0)];
      const [ax, ay] = P(a0, 0);
      const [bx, by] = P(a1, 0);
      const s0 = T.sommet(ax, ay, z0, inf, [0, 0, 0, z1], cm, cv, [0, 0.5]);
      const s1 = T.sommet(bx, by, z0, inf, [0, 0, 0, z1], cm, cv, [0, 0.5]);
      const s2 = T.sommet(bx, by, z1, inf, [0, 0, 0, z1], cm, cv, [0, 0.5]);
      const s3 = T.sommet(ax, ay, z1, inf, [0, 0, 0, z1], cm, cv, [0, 0.5]);
      T.index.push(s0, s1, s2, s0, s2, s3);
    }
    // calotte : K rangs de facettes, sans motif (type 2, comme une terrasse)
    for (let k = 0; k < K; k++) {
      const p0 = (k / K) * (Math.PI / 2);
      const p1 = ((k + 1) / K) * (Math.PI / 2);
      const pm = (p0 + p1) / 2;
      const inf: [number, number, number, number] = [
        b,
        q,
        2,
        eclairage(Math.cos(pm) * nx, Math.cos(pm) * ny, Math.sin(pm)),
      ];
      const v = [P(a0, p0), P(a1, p0), P(a1, p1), P(a0, p1)].map(([px, py, pz]) =>
        T.sommet(px, py, pz, inf, [0, 0, 1, z1], cd, cv, [0, 0.5]),
      );
      T.index.push(v[0]!, v[1]!, v[2]!);
      if (k < K - 1) T.index.push(v[0]!, v[2]!, v[3]!);
    }
  }
}

const glsl = (c: string) => {
  const [r, g, b] = hex(c);
  return `vec3(${r.toFixed(4)}, ${g.toFixed(4)}, ${b.toFixed(4)})`;
};

const ENTETE_VERTEX = /* glsl */ `
precision highp float;
precision highp int;
uniform sampler2D uEtat;
uniform float uEtage;
uniform float uZoom;
attribute vec4 aInfo;
attribute vec4 aMur;
// essai propre : les cheminées (type 4) n'existent qu'au niveau lieu
bool cache() { return ${PROPRE} && aInfo.z > 3.5 && uZoom < ${ZOOM_LIEU.toFixed(2)}; }
vec4 etatDe(float id) {
  int i = int(id + 0.5);
  return texelFetch(uEtat, ivec2(i % ${LARGEUR_ETAT}, i / ${LARGEUR_ETAT}), 0);
}
`;

const VERTEX = /* glsl */ `
${ENTETE_VERTEX}
attribute vec3 aCoul;
attribute vec3 aVolet;
attribute vec2 aGraine;
attribute vec2 aQ2;
attribute float aStyle;
flat varying float vStyle;
flat varying vec2 vQ2;
flat varying vec4 vInfo;
flat varying vec4 vEtat;
flat varying vec3 vCoul;
flat varying vec3 vVolet;
flat varying vec2 vGraine;
varying vec4 vMur;
void main() {
  if (cache()) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec4 e = etatDe(aInfo.x);
  float plus = e.r * uEtage;
  vec3 p = position;
  p.z += plus * aMur.z;
  // murs : la hauteur v suit le sommet ; toits : on garde (s, t)
  vMur = aInfo.z < 0.5 ? vec4(aMur.x, aMur.y + plus * aMur.z, aMur.z, aMur.w + plus) : vec4(aMur.xyz, aMur.w + plus);
  vInfo = aInfo;
  vEtat = e;
  vCoul = aCoul;
  vVolet = aVolet;
  vGraine = aGraine;
  vQ2 = aQ2;
  vStyle = aStyle;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

const VERTEX_OMBRE = /* glsl */ `
${ENTETE_VERTEX}
attribute vec2 aQ2;
flat varying float vQ;
flat varying vec2 vQ2;
void main() {
  if (cache()) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec4 e = etatDe(aInfo.x);
  vec3 p = position;
  p.z += e.r * uEtage * aMur.z;
  p.xy += vec2(${OMBRE_K}, -${OMBRE_K}) * p.z;
  p.z = 0.0;
  vQ = aInfo.y;
  vQ2 = aQ2;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

const FRAGMENT_OMBRE = /* glsl */ `
precision highp float;
uniform float uLum[${MAX_QUARTIERS}];
flat varying float vQ;
flat varying vec2 vQ2;
void main() {
  float s = mix(uLum[int(vQ + 0.5)], uLum[int(vQ2.x + 0.5)], vQ2.y);
  float a = 0.16 * (1.0 - smoothstep(0.5, 0.95, s));
  if (a < 0.003) discard;
  gl_FragColor = vec4(${glsl('#2b2440')}, a);
}
`;

// Lumière : mêmes formules que iso.py (Scene.col), pour retrouver les teintes des SVG.
export const GLSL_LUMIERE = /* glsl */ `
vec3 jourDe(vec3 base, float d) {
  float f = 0.78 + 0.42 * d;
  return f >= 1.0 ? mix(base, ${glsl('#fff8ec')}, (f - 1.0) * 1.6) : mix(base, ${glsl('#2b2440')}, (1.0 - f) * 1.2);
}
vec3 nuitDe(vec3 base, float d) {
  vec3 b = mix(base, ${glsl('#1c2140')}, ${MAQUETTE ? '0.7' : '0.58'});
  float f = 0.84 + 0.24 * d;
  return f >= 1.0 ? mix(b, ${glsl('#8d99c9')}, (f - 1.0) * 1.3) : mix(b, ${glsl('#0a0d1b')}, (1.0 - f) * 1.5);
}
// s : 0 jour, 0,5 crépuscule, 1 nuit. Crépuscule : « les versions jour et nuit superposées »
// (ville-vivante.md), avec un voile léger de ${CREPUSCULE} (palette.md, retouché à l'œil).
vec3 eclairer(vec3 base, float d, float s) {
  vec3 j = jourDe(base, d);
  vec3 n = nuitDe(base, d);
  vec3 c = mix(mix(j, n, ${CREP_NUIT}), ${glsl(CREPUSCULE)}, ${CREP_VOILE});
  return s <= 0.5 ? mix(j, c, s * 2.0) : mix(c, n, s * 2.0 - 1.0);
}
vec3 encre(vec3 c) { return mix(c, ${PROPRE ? glsl(ENCRE) + ', 0.34' : glsl('#140f1e') + ', 0.38'}); }
`;

const FRAGMENT = /* glsl */ `
precision highp float;
precision highp int;
uniform float uDetail;
uniform float uZoom;
uniform float uLum[${MAX_QUARTIERS}];
uniform vec4 uEmo[${MAX_QUARTIERS}];
uniform vec3 uFen[${MAX_QUARTIERS}];
uniform float uAllume[${MAX_QUARTIERS}];
flat varying vec4 vInfo;
flat varying vec4 vEtat;
flat varying vec3 vCoul;
flat varying vec3 vVolet;
flat varying vec2 vGraine;
flat varying vec2 vQ2;
flat varying float vStyle;
varying vec4 vMur;
${GLSL_LUMIERE}
// rectangle [a, b] adouci sur un pixel
float boite(float t, float a, float b) {
  float w = max(fwidth(t) * 0.5, 1e-4);
  return smoothstep(a - w, a + w, t) * (1.0 - smoothstep(b - w, b + w, t));
}
// trait d'environ un pixel tous les « periode » mètres, effacé quand les traits se serrent
float traits(float x, float periode) {
  float fw = max(fwidth(x), 1e-5);
  float dpx = abs(fract(x / periode + 0.5) - 0.5) * periode / fw;
  return (1.0 - smoothstep(0.35, 1.0, dpx)) * smoothstep(3.0, 7.0, periode / fw);
}
float hache(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}
const vec3 ENCADREMENT = ${glsl('#efe5cf')};
// arc en plein cintre : baie de largeur 2r centrée en c, de v0 au sommet v1 (le haut est arrondi)
float arc(float u, float v, float c, float r, float v0, float v1) {
  float w = max(fwidth(u), 1e-4);
  float droit = boite(u, c - r, c + r) * boite(v, v0, v1 - r);
  float rond = 1.0 - smoothstep(r - w, r + w, length(vec2(u - c, v - (v1 - r)))) ;
  return max(droit, rond * step(v1 - r, v) * step(v, v1));
}
// Façades des lieux importants (lieux.ts) : 1 église, 2 monument, 3 moderne, 4 école, 5 halle, 6 verre, 7 clocher.
vec3 facadeLieu(float st, vec3 col, float u, float v, float L, float haut, float d, float s, float part, vec3 lumiere, float nuit) {
  vec3 motif = col;
  vec3 pierre = eclairer(ENCADREMENT, d, s);
  vec3 vitre = eclairer(${glsl('#4a5d70')}, d, s);
  float graine = hache(vec3(vInfo.x, 7.0, 3.0));
  if (st < 1.5 || st > 6.5) {
    // pierre : assises, contreforts (église) ou abat-sons (clocher)
    motif = mix(motif, encre(col), 0.10 * traits(v, 0.55));
    if (st > 6.5) {
      float c = L * 0.5;
      float ab = arc(u, v, c - 0.9, 0.55, haut - 4.6, haut - 1.4) + arc(u, v, c + 0.9, 0.55, haut - 4.6, haut - 1.4);
      motif = mix(motif, pierre, boite(v, haut - 4.9, haut - 4.7) + boite(v, haut - 0.5, haut));
      motif = mix(motif, eclairer(${glsl('#2a2433')}, d, s), min(ab, 1.0));
      motif = mix(motif, encre(col), 0.5 * min(ab, 1.0) * traits(v, 0.3));
      return motif;
    }
    float nb = max(1.0, floor(L / 7.0));
    float bw = L / nb;
    float lu = mod(u, bw);
    float c = bw * 0.5 + 0.4;
    // contrefort au bord de chaque travée, un peu plus clair, liseré d'encre
    float cf = boite(lu, 0.0, 0.85) * step(0.5, u) * step(u, L - 0.5);
    motif = mix(motif, eclairer(mix(${glsl('#D6C6A2')}, ${glsl('#f3ead6')}, 0.35), d, s), cf * 0.6);
    motif = mix(motif, encre(col), 0.6 * cf * (1.0 - smoothstep(0.0, max(fwidth(lu), 1e-4) * 1.5, abs(lu - 0.85))));
    // baie haute en plein cintre ; la nuit, un vitrail qui luit
    float v0 = haut * 0.34;
    float v1 = haut * 0.8;
    float baie = arc(u, v, c, 0.62, v0, v1) * step(2.4, bw);
    float cadre = arc(u, v, c, 0.8, v0 - 0.2, v1 + 0.2) * step(2.4, bw);
    vec3 vitrail = mix(${glsl('#7a4a6e')}, ${glsl('#c98a3a')}, hache(vec3(vInfo.x, floor(u / bw), 1.0)));
    motif = mix(motif, pierre, cadre);
    motif = mix(motif, mix(eclairer(${glsl('#3d4a5c')}, d, s), vitrail * 1.15, 0.85 * nuit * step(0.25, part + 0.3)), baie);
    motif = mix(motif, pierre, boite(v, haut - 0.55, haut));
    return motif;
  }
  if (st < 2.5) {
    // monument XIXe : rez en bossages à refends, grandes baies cintrées ; étages hauts, baies à fronton
    float rez = min(5.0, haut * 0.4);
    float nb = max(1.0, floor(L / 4.2));
    float bw = L / nb;
    float lu = mod(u, bw);
    float c = bw * 0.5;
    if (v < rez) {
      motif = mix(motif, encre(col), 0.22 * traits(v, 0.5));
      float baie = arc(lu, v, c, 0.85, 0.5, rez - 0.6);
      motif = mix(motif, pierre, arc(lu, v, c, 1.0, 0.35, rez - 0.45));
      motif = mix(motif, mix(vitre, lumiere, step(hache(vec3(vInfo.x, 0.0, floor(u / bw))), part)), baie);
    } else {
      float he = 4.2;
      float e = floor((v - rez) / he);
      float lv = v - rez - e * he;
      float plein = step(rez + (e + 1.0) * he, haut - 0.6);
      float f = boite(lu, c - 0.65, c + 0.65) * boite(lv, 0.9, 3.4) * plein;
      float cadre = boite(lu, c - 0.8, c + 0.8) * boite(lv, 0.75, 3.55) * plein;
      float fronton = boite(lu, c - 1.0, c + 1.0) * boite(lv, 3.6, 3.85) * plein;
      motif = mix(motif, pierre, max(cadre, fronton));
      motif = mix(motif, mix(vitre, lumiere, step(hache(vec3(vInfo.x, e + 1.0, floor(u / bw))), part)), f);
      motif = mix(motif, pierre, boite(lv, 0.0, 0.18));
    }
    // chaînes d'angle et corniche
    float angle = max(boite(u, 0.0, 0.9), boite(u, L - 0.9, L));
    motif = mix(motif, pierre, angle * step(0.5, fract(v / 1.1)));
    motif = mix(motif, pierre, boite(v, haut - 0.7, haut - 0.15));
    motif = mix(motif, encre(col), boite(v, haut - 0.15, haut + 1.0));
    return motif;
  }
  if (st < 3.5 || st > 5.5) {
    // moderne : bandeaux de fenêtres continus par niveau, meneaux ; verre : mur rideau
    float he = 3.4;
    float e = floor(v / he);
    float lv = v - e * he;
    float plein = step((e + 1.0) * he, haut - 0.5);
    float meneau = traits(u, 1.6);
    bool rideau = st > 5.5;
    float bande = rideau ? step(v, haut - 0.6) : boite(lv, 0.95, 2.45) * boite(u, 0.6, L - 0.6) * plein;
    float allume = step(hache(vec3(vInfo.x, e, floor(u / 4.8))), part * 1.1);
    vec3 verre = mix(eclairer(rideau ? ${glsl('#a7bac2')} : ${glsl('#566b7c')}, d, s), lumiere, allume);
    motif = mix(motif, verre, bande);
    if (rideau) {
      // mur rideau : trame claire de montants (1,6 m) et de traverses (1,7 m), reflets d'un panneau sur trois
      vec3 trame = eclairer(${glsl('#e8edef')}, d, s);
      motif = mix(motif, eclairer(${glsl('#c5d3d8')}, d, s), 0.5 * step(0.66, hache(vec3(vInfo.x, floor(u / 1.6), floor(v / 1.7)))) * bande * (1.0 - nuit));
      motif = mix(motif, trame, 0.7 * max(traits(u, 1.6), traits(v, 1.7)) * bande);
    } else {
      motif = mix(motif, encre(motif), 0.55 * meneau * bande);
    }
    // acrotère clair en haut, soubassement
    motif = mix(motif, eclairer(${glsl('#f4f1ea')}, d, s), boite(v, haut - 0.6, haut));
    motif = mix(motif, encre(col), 0.15 * boite(v, 0.0, 0.4));
    return motif;
  }
  if (st < 4.5) {
    // école IIIe République : niveaux de 4 m, grandes baies encadrées de pierre, chaînes d'angle
    float he = 4.0;
    float e = floor(v / he);
    float lv = v - e * he;
    float nb = max(1.0, floor(L / 3.6));
    float bw = L / nb;
    float lu = mod(u, bw);
    float c = bw * 0.5;
    float plein = step((e + 1.0) * he, haut - 0.4);
    float f = boite(lu, c - 0.7, c + 0.7) * boite(lv, 0.9, 3.35) * plein;
    float cadre = boite(lu, c - 0.85, c + 0.85) * boite(lv, 0.75, 3.5) * plein;
    float allume = step(hache(vec3(vInfo.x, e, floor(u / bw))), part);
    motif = mix(motif, pierre, cadre);
    motif = mix(motif, mix(vitre, lumiere, allume), f);
    motif = mix(motif, encre(vitre), 0.5 * f * boite(lv, 2.45, 2.55));
    motif = mix(motif, pierre, boite(lv, 0.0, 0.2) * step(0.5, e));
    float angle = max(boite(u, 0.0, 0.8), boite(u, L - 0.8, L));
    motif = mix(motif, pierre, angle * step(0.5, fract(v / 0.9)));
    motif = mix(motif, pierre, boite(v, haut - 0.5, haut - 0.12));
    motif = mix(motif, encre(col), boite(v, haut - 0.12, haut + 1.0));
    return motif;
  }
  // halle, gymnase, piscine : bardage vertical, bande vitrée haute, socle
  motif = mix(motif, encre(col), 0.12 * traits(u, 0.55));
  float bande = boite(v, haut - 2.6, haut - 0.8) * boite(u, 0.8, L - 0.8);
  vec3 verre = mix(eclairer(${glsl('#617784')}, d, s), lumiere, step(0.3, part));
  motif = mix(motif, verre, bande);
  motif = mix(motif, encre(motif), 0.5 * traits(u, 1.2) * bande);
  motif = mix(motif, eclairer(${glsl('#b7b2a8')}, d, s), boite(v, 0.0, 0.9));
  motif = mix(motif, eclairer(${glsl('#f1eee8')}, d, s), boite(v, haut - 0.6, haut));
  return motif;
}
const vec3 STORES[3] = vec3[3](${glsl('#b8433c')}, ${glsl('#4f6b55')}, ${glsl('#d69520')});
void main() {
  int q = int(vInfo.y + 0.5);
  int q2 = int(vQ2.x + 0.5);
  float t2 = vQ2.y;
  float s = mix(uLum[q], uLum[q2], t2);
  vec4 emo = mix(uEmo[q], uEmo[q2], t2);
  float allumees = mix(uAllume[q], uAllume[q2], t2);
  vec3 fenQ = mix(uFen[q], uFen[q2], t2);
  float d = vInfo.w;
  float visite = vEtat.g;
  float type = vInfo.z;
  vec3 base = mix(vCoul, ${glsl(FENETRE_CHAUDE)}, 0.2 * visite);

  if (type > 0.5 && type < 2.5) {
    // toit : émotion du quartier en teinte (plus légère le jour) ; uEmo.a vaut 0 pour la colère
    base = mix(base, emo.rgb, emo.a * mix(0.22, 0.45, s));
    vec3 col = eclairer(base, d, s);
    if (type < 1.5 && uDetail > 0.5 && (!${PROPRE} || uZoom > ${ZOOM_LIEU.toFixed(2)})) {
      // rangs de tuiles parallèles à l'égout, tuiles canal perpendiculaires, égout à l'encre
      col = mix(col, encre(col), 0.35 * traits(vMur.y, 0.42));
      col = mix(col, encre(col), 0.14 * traits(vMur.x, 0.26));
      col = mix(col, encre(col), 1.0 - smoothstep(0.6, 1.4, vMur.y / max(fwidth(vMur.y), 1e-5)));
    }
    gl_FragColor = vec4(col, 1.0);
    return;
  }
  if (type > 2.5) {
    gl_FragColor = vec4(eclairer(base * 0.92, d, s), 1.0);
    return;
  }

  // --- mur ---
  vec3 col = eclairer(base, d, s);
  float v = vMur.y;
  float haut = vMur.w;
  float L = vGraine.x;
  float graine = fract(vGraine.y);
  float style = floor(vGraine.y);
  float boutique = mod(style, 2.0);
  float balcon = step(1.5, style);
  float nuit = smoothstep(0.25, 1.0, s);
  float part = clamp(allumees + 0.75 * visite, 0.0, 0.92) * nuit;
  vec3 lumiere = mix(fenQ, ${glsl(FENETRE_CHAUDE)}, 0.35 * visite);
  // taille d'un étage à l'écran : la façade n'apparaît que si elle se lit
  float pxEtage = ${ETAGE.toFixed(1)} / max(fwidth(v), 1e-5);
  float fondu = uDetail * smoothstep(5.0, 10.0, pxEtage) * step(2.2, L);
  if (fondu > 0.001 && vStyle > 0.5) {
    col = mix(col, facadeLieu(vStyle, col, vMur.x, v, L, haut, d, s, part, lumiere, nuit), fondu);
  } else if (fondu > 0.001) {
    float etage = v < ${REZ.toFixed(1)} ? 0.0 : 1.0 + floor((v - ${REZ.toFixed(1)}) / ${ETAGE.toFixed(1)});
    float bas = etage < 0.5 ? 0.0 : ${REZ.toFixed(1)} + (etage - 1.0) * ${ETAGE.toFixed(1)};
    float lv = v - bas;
    float nb = max(1.0, floor(L / 3.1));
    float bw = L / nb;
    float travee = floor(vMur.x / bw);
    float lu = vMur.x - travee * bw;
    float c = bw * 0.5;
    float r = hache(vec3(vInfo.x, etage, travee + graine * 97.0));
    vec3 motif = col;
    vec3 encad = eclairer(ENCADREMENT, d, s);
    vec3 volet = eclairer(vVolet, d, s);
    vec3 vitre = eclairer(${glsl('#4a5d70')}, d, s);
    float plein = step(bas + 2.4, haut - 0.4);
    if (etage < 0.5) {
      // rez-de-chaussée : boutique (vitrine et store rayé) ou porte et fenêtre basse
      bool estVitrine = boutique > 0.5 && r < 0.8;
      if (estVitrine) {
        float vit = boite(lu, c - 1.15, c + 1.15) * boite(lv, 0.0, 2.35);
        float allumee = step(r, 0.75) * nuit;
        motif = mix(motif, encad, boite(lu, c - 1.3, c + 1.3) * boite(lv, 0.0, 2.5));
        motif = mix(motif, mix(vitre, ${glsl(FENETRE_CHAUDE)}, allumee), vit);
        vec3 store = eclairer(STORES[int(mod(vInfo.x, 3.0))], d, s);
        float raie = step(0.5, fract(lu / 0.32));
        float bande = boite(lu, c - 1.35, c + 1.35) * boite(lv, 2.6, 3.15);
        motif = mix(motif, mix(store, eclairer(${glsl('#f4efe4')}, d, s), raie), bande);
      } else if (r < 0.3) {
        float porte = boite(lu, c - 0.6, c + 0.6) * boite(lv, 0.0, 2.45);
        motif = mix(motif, encad, boite(lu, c - 0.72, c + 0.72) * boite(lv, 0.0, 2.6));
        motif = mix(motif, eclairer(${glsl('#5b3a2a')}, d, s), porte);
      } else {
        float f = boite(lu, c - 0.5, c + 0.5) * boite(lv, 0.9, 2.3);
        float allume = step(r, part);
        motif = mix(motif, encad, boite(lu, c - 0.6, c + 0.6) * boite(lv, 0.8, 2.4));
        motif = mix(motif, mix(vitre, lumiere, allume), f);
      }
      // soubassement un peu plus sombre
      motif = mix(motif, encre(col), 0.18 * boite(lv, 0.0, 0.45));
    } else {
      // étages : fenêtre encadrée, deux volets, appui ; parfois balcon en fer au premier
      float ferme = max(vEtat.b, step(0.88, r) * (1.0 - nuit));
      float allume = step(r, part) * (1.0 - ferme);
      float f = boite(lu, c - 0.48, c + 0.48) * boite(lv, 0.7, 2.25) * plein;
      float cadre = boite(lu, c - 0.58, c + 0.58) * boite(lv, 0.6, 2.35) * plein;
      float vol = (boite(lu, c - 1.0, c - 0.6) + boite(lu, c + 0.6, c + 1.0)) * boite(lv, 0.7, 2.25) * plein;
      float appui = boite(lu, c - 0.68, c + 0.68) * boite(lv, 0.52, 0.64) * plein;
      motif = mix(motif, encad, max(cadre, appui));
      vec3 baie = mix(vitre, lumiere, allume);
      baie = mix(baie, volet, ferme);
      motif = mix(motif, baie, f);
      motif = mix(motif, volet, vol * (1.0 - ferme * 0.0));
      // lames des volets
      motif = mix(motif, encre(volet), 0.3 * vol * traits(lv, 0.16));
      if (balcon > 0.5 && etage < 1.5) {
        float rampe = boite(lu, c - 1.05, c + 1.05) * (boite(lv, 0.62, 0.7) + boite(lv, 1.55, 1.62));
        float barreaux = boite(lu, c - 1.05, c + 1.05) * boite(lv, 0.62, 1.62) * traits(lu, 0.14);
        motif = mix(motif, ${glsl('#2a2630')}, max(rampe, barreaux * 0.8) * mix(1.0, 0.6, nuit));
      }
      // cordon entre les étages
      motif = mix(motif, encad, boite(lv, 0.0, 0.13));
    }
    // corniche et génoise sous le toit
    motif = mix(motif, encad, boite(v, haut - 0.42, haut - 0.12));
    motif = mix(motif, encre(col), boite(v, haut - 0.12, haut + 1.0));
    col = mix(col, motif, fondu);
  }
  // De loin, la nuit, le mur prend la lueur moyenne de ses fenêtres allumées.
  col = mix(col, mix(col, lumiere, 0.28 * part), 1.0 - fondu);
  // arêtes à l'encre (angles verticaux, pied du mur), comme les traits des SVG
  float fu = max(fwidth(vMur.x), 1e-5);
  float arete = max(1.0 - smoothstep(0.5, 1.3, vMur.x / fu), 1.0 - smoothstep(0.5, 1.3, (L - vMur.x) / fu));
  arete = max(arete, 1.0 - smoothstep(0.5, 1.3, v / max(fwidth(v), 1e-5)));
  // essai propre : pas d'encre de loin, contours seuls au quartier (pied du mur au lieu)
  float dose = ${PROPRE ? `smoothstep(${(ZOOM_QUARTIER * 0.7).toFixed(3)}, ${ZOOM_QUARTIER.toFixed(2)}, uZoom) * 0.7` : '0.9'};
  col = mix(col, encre(col), arete * smoothstep(1.5, 4.0, 1.0 / fu) * dose);
  gl_FragColor = vec4(col, 1.0);
}
`;
