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
} from './couleurs';
import { MAX_QUARTIERS, quartierDe, type Quartier } from './quartiers';

export const REZ = 3.4; // hauteur du rez-de-chaussée (génériques : 3,4 à 3,6 m)
export const ETAGE = 3.0; // hauteur d'un étage (génériques : 3 m)
const PENTE = 0.32; // pente des toits des génériques
const T_MAX = 4.2; // au-delà de 4,2 m du bord, le toit devient une terrasse (îlots profonds)
const LARGEUR_ETAT = 512;
const OMBRE_K = 0.26; // iso.py, Scene.shadow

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

export interface Exclusion {
  x: number;
  y: number;
  demiX: number;
  demiY: number;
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
  index: number[] = [];
  v = 0;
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

export function construireBatiments(
  c: Couche,
  toits: Toits | null,
  quartiers: Quartier[],
  teintes: Teinte[],
  exclusions: Exclusion[],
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
    let garde = 1;
    for (const e of exclusions) {
      if (Math.abs(cx[b]! - e.x) < e.demiX && Math.abs(cy[b]! - e.y) < e.demiY) garde = 0;
    }
    visible[b] = garde;
    if (!garde) continue;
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
    const h = REZ + ETAGE * (etages[b]! - 1);
    const te = teintes[Math.floor(aleatoire(b) * teintes.length)]!;
    const cm = hex(te.mur);
    const cv = hex(te.volet);
    const ct = hex(te.toit ?? TOITS[Math.floor(aleatoire(b + 7919) * TOITS.length)]!);
    // style de la façade : boutiques au rez, balcons au premier (bit 0 et 1)
    const style = (aleatoire(b + 31) < 0.45 ? 1 : 0) + (aleatoire(b + 57) < 0.35 ? 2 : 0);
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
    if (toits && nf > 0) {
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
    if (sommetHaut && aire > 35 && aire < 1500 && aleatoire(b + 4242) < 0.75) {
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
        const inf: [number, number, number, number] = [b, q, 3, d];
        const s0 = T.sommet(ax, ay, z0, inf, [0, 0, 1, h], cm, cv, [0, 0]);
        const s1 = T.sommet(bx, by, z0, inf, [0, 0, 1, h], cm, cv, [0, 0]);
        const s2 = T.sommet(bx, by, z1, inf, [0, 0, 1, h], cm, cv, [0, 0]);
        const s3 = T.sommet(ax, ay, z1, inf, [0, 0, 1, h], cm, cv, [0, 0]);
        T.index.push(s0, s1, s2, s0, s2, s3);
      }
      const inf: [number, number, number, number] = [b, q, 3, LUMIERE[2]];
      const s0 = T.sommet(ox - w, oy - w, z1, inf, [0, 0, 1, h], cm, cv, [0, 0]);
      const s1 = T.sommet(ox + w, oy - w, z1, inf, [0, 0, 1, h], cm, cv, [0, 0]);
      const s2 = T.sommet(ox + w, oy + w, z1, inf, [0, 0, 1, h], cm, cv, [0, 0]);
      const s3 = T.sommet(ox - w, oy + w, z1, inf, [0, 0, 1, h], cm, cv, [0, 0]);
      T.index.push(s0, s1, s2, s0, s2, s3);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(T.pos, 3));
  geo.setAttribute('aInfo', new THREE.Float32BufferAttribute(T.info, 4));
  geo.setAttribute('aMur', new THREE.Float32BufferAttribute(T.mur, 4));
  geo.setAttribute('aCoul', new THREE.Float32BufferAttribute(T.coul, 3));
  geo.setAttribute('aVolet', new THREE.Float32BufferAttribute(T.volet, 3));
  geo.setAttribute('aGraine', new THREE.Float32BufferAttribute(T.graine, 2));
  geo.setAttribute('aQ2', new THREE.Float32BufferAttribute(T.q2, 2));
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

const glsl = (c: string) => {
  const [r, g, b] = hex(c);
  return `vec3(${r.toFixed(4)}, ${g.toFixed(4)}, ${b.toFixed(4)})`;
};

const ENTETE_VERTEX = /* glsl */ `
precision highp float;
precision highp int;
uniform sampler2D uEtat;
uniform float uEtage;
attribute vec4 aInfo;
attribute vec4 aMur;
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
flat varying vec2 vQ2;
flat varying vec4 vInfo;
flat varying vec4 vEtat;
flat varying vec3 vCoul;
flat varying vec3 vVolet;
flat varying vec2 vGraine;
varying vec4 vMur;
void main() {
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
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

const VERTEX_OMBRE = /* glsl */ `
${ENTETE_VERTEX}
attribute vec2 aQ2;
flat varying float vQ;
flat varying vec2 vQ2;
void main() {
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
  vec3 b = mix(base, ${glsl('#1c2140')}, 0.58);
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
vec3 encre(vec3 c) { return mix(c, ${glsl('#140f1e')}, 0.38); }
`;

const FRAGMENT = /* glsl */ `
precision highp float;
precision highp int;
uniform float uDetail;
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
    if (type < 1.5 && uDetail > 0.5) {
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
  if (fondu > 0.001) {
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
  col = mix(col, encre(col), arete * smoothstep(1.5, 4.0, 1.0 / fu) * 0.9);
  gl_FragColor = vec4(col, 1.0);
}
`;
