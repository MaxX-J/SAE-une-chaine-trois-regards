// Les bâtiments ordinaires : volumes extrudés depuis les emprises OpenStreetMap, à tous les zooms.
// Au zoom, le shader dessine sur les murs la façade des génériques de withRen (travées, fenêtres,
// volets, rez-de-chaussée, corniche) avec leurs teintes d'enduit et de volets (manifest.json).
// Un étage qui pousse = la hauteur du volume augmente, et la façade se répète un étage plus haut.
import * as THREE from 'three';
import type { Couche } from './lire-ville';
import { hex, CREPUSCULE, FENETRE_CHAUDE, TOITS } from './couleurs';
import { MAX_QUARTIERS, quartierDe, type Quartier } from './quartiers';

export const REZ = 3.4; // hauteur du rez-de-chaussée (génériques : 3,4 à 3,6 m)
export const ETAGE = 3.0; // hauteur d'un étage (génériques : 3 m)
const LARGEUR_ETAT = 512;

const LUMIERE = (() => {
  const l = [-0.35, 0.55, 0.76];
  const n = Math.hypot(...l);
  return l.map((v) => v / n) as [number, number, number];
})();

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

function aleatoire(i: number) {
  let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function construireBatiments(
  c: Couche,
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

  // Premier passage : compter les sommets pour tout allouer d'un coup.
  let nv = 0;
  let ni = 0;
  for (let b = 0; b < n; b++) {
    const d0 = c.debut[b]!;
    const d1 = c.debut[b + 1]!;
    const k = d1 - d0;
    let sx = 0;
    let sy = 0;
    for (let i = d0; i < d1; i++) {
      sx += c.pts[2 * i]!;
      sy += c.pts[2 * i + 1]!;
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
    quartier[b] = quartierDe(quartiers, cx[b]!, cy[b]!);
    for (let i = 0; i < k; i++) {
      const ax = c.pts[2 * (d0 + i)]!;
      const ay = c.pts[2 * (d0 + i) + 1]!;
      const j = d0 + ((i + 1) % k);
      const bx = c.pts[2 * j]!;
      const by = c.pts[2 * j + 1]!;
      // normale extérieure (contour antihoraire) : (dy, −dx). Visible si tournée vers la caméra (+x, +y).
      if (by - ay - (bx - ax) > 1e-6) {
        nv += 4;
        ni += 6;
      }
    }
    nv += k;
    ni += (k - 2) * 3;
  }

  const pos = new Float32Array(nv * 3);
  const info = new Float32Array(nv * 4); // bâtiment, quartier, type (0 mur, 1 toit), éclairage
  const mur = new Float32Array(nv * 4); // u, v, sommet du haut, hauteur du volume
  const coul = new Float32Array(nv * 3);
  const volet = new Float32Array(nv * 3);
  const graine = new Float32Array(nv * 2); // longueur du mur, graine du mur
  const index = new Uint32Array(ni);
  let v = 0;
  let t = 0;
  const contour: THREE.Vector2[] = [];

  const sommet = (
    x: number,
    y: number,
    z: number,
    b: number,
    q: number,
    type: number,
    d: number,
    u: number,
    vv: number,
    haut: number,
    h: number,
    cm: number[],
    cv: number[],
    long: number,
    gr: number,
  ) => {
    pos.set([x, y, z], v * 3);
    info.set([b, q, type, d], v * 4);
    mur.set([u, vv, haut, h], v * 4);
    coul.set(cm, v * 3);
    volet.set(cv, v * 3);
    graine.set([long, gr], v * 2);
    return v++;
  };

  for (let b = 0; b < n; b++) {
    if (!visible[b]) continue;
    const d0 = c.debut[b]!;
    const d1 = c.debut[b + 1]!;
    const k = d1 - d0;
    const h = REZ + ETAGE * (etages[b]! - 1);
    const q = quartier[b]!;
    const te = teintes[Math.floor(aleatoire(b) * teintes.length)]!;
    const cm = hex(te.mur);
    const cv = hex(te.volet);
    const ct = hex(te.toit ?? TOITS[Math.floor(aleatoire(b + 7919) * TOITS.length)]!);
    for (let i = 0; i < k; i++) {
      const ax = c.pts[2 * (d0 + i)]!;
      const ay = c.pts[2 * (d0 + i) + 1]!;
      const j = d0 + ((i + 1) % k);
      const bx = c.pts[2 * j]!;
      const by = c.pts[2 * j + 1]!;
      const dx = bx - ax;
      const dy = by - ay;
      if (dy - dx <= 1e-6) continue;
      const L = Math.hypot(dx, dy);
      const nx = dy / L;
      const ny = -dx / L;
      const d = Math.max(0, nx * LUMIERE[0] + ny * LUMIERE[1]);
      const gr = aleatoire(b * 131 + i);
      const s0 = sommet(ax, ay, 0, b, q, 0, d, 0, 0, 0, h, cm, cv, L, gr);
      const s1 = sommet(bx, by, 0, b, q, 0, d, L, 0, 0, h, cm, cv, L, gr);
      const s2 = sommet(bx, by, h, b, q, 0, d, L, h, 1, h, cm, cv, L, gr);
      const s3 = sommet(ax, ay, h, b, q, 0, d, 0, h, 1, h, cm, cv, L, gr);
      index.set([s0, s1, s2, s0, s2, s3], t);
      t += 6;
    }
    contour.length = 0;
    const premier = v;
    for (let i = 0; i < k; i++) {
      const x = c.pts[2 * (d0 + i)]!;
      const y = c.pts[2 * (d0 + i) + 1]!;
      contour.push(new THREE.Vector2(x, y));
      sommet(x, y, h, b, q, 1, LUMIERE[2], 0, h, 1, h, ct, cv, 0, 0);
    }
    const tris = THREE.ShapeUtils.triangulateShape(contour, []);
    for (const [a, bb, cc] of tris) {
      index[t++] = premier + a!;
      index[t++] = premier + bb!;
      index[t++] = premier + cc!;
    }
    // Les triangles manquants (polygone mal formé) restent dégénérés.
    for (let r = tris.length; r < k - 2; r++) {
      index[t++] = premier;
      index[t++] = premier;
      index[t++] = premier;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aInfo', new THREE.BufferAttribute(info, 4));
  geo.setAttribute('aMur', new THREE.BufferAttribute(mur, 4));
  geo.setAttribute('aCoul', new THREE.BufferAttribute(coul, 3));
  geo.setAttribute('aVolet', new THREE.BufferAttribute(volet, 3));
  geo.setAttribute('aGraine', new THREE.BufferAttribute(graine, 2));
  geo.setIndex(new THREE.BufferAttribute(index, 1));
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
    uDetail: { value: 0 },
    uLum: { value: new Float32Array(MAX_QUARTIERS) },
    uEmo: { value: Array.from({ length: MAX_QUARTIERS }, () => new THREE.Vector4()) },
    uFen: { value: Array.from({ length: MAX_QUARTIERS }, () => new THREE.Vector3(1, 0.9, 0.66)) },
    uAllume: { value: new Float32Array(MAX_QUARTIERS) },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 10;
  return {
    mesh,
    etat,
    texEtat,
    n,
    cx,
    cy,
    quartier,
    etages,
    visible,
    triangles: t / 3,
    uniforms,
  };
}

const glsl = (c: string) => {
  const [r, g, b] = hex(c);
  return `vec3(${r.toFixed(4)}, ${g.toFixed(4)}, ${b.toFixed(4)})`;
};

const VERTEX = /* glsl */ `
precision highp float;
precision highp int;
uniform sampler2D uEtat;
uniform float uEtage;
attribute vec4 aInfo;
attribute vec4 aMur;
attribute vec3 aCoul;
attribute vec3 aVolet;
attribute vec2 aGraine;
flat varying vec4 vInfo;
flat varying vec4 vEtat;
flat varying vec3 vCoul;
flat varying vec3 vVolet;
flat varying vec2 vGraine;
varying vec4 vMur;
void main() {
  int id = int(aInfo.x + 0.5);
  vec4 e = texelFetch(uEtat, ivec2(id % ${LARGEUR_ETAT}, id / ${LARGEUR_ETAT}), 0);
  float plus = e.r * uEtage;
  vec3 p = position;
  p.z += plus * aMur.z;
  vMur = vec4(aMur.x, aMur.y + plus * aMur.z, aMur.z, aMur.w + plus);
  vInfo = aInfo;
  vEtat = e;
  vCoul = aCoul;
  vVolet = aVolet;
  vGraine = aGraine;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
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
// s : 0 jour, 0,5 crépuscule (38 % de ${CREPUSCULE}), 1 nuit
vec3 eclairer(vec3 base, float d, float s) {
  vec3 j = jourDe(base, d);
  vec3 c = mix(j, ${glsl(CREPUSCULE)}, 0.38);
  return s <= 0.5 ? mix(j, c, s * 2.0) : mix(c, nuitDe(base, d), s * 2.0 - 1.0);
}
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
varying vec4 vMur;
${GLSL_LUMIERE}
float boite(float t, float a, float b) {
  float w = max(fwidth(t) * 0.5, 1e-4);
  return smoothstep(a - w, a + w, t) * (1.0 - smoothstep(b - w, b + w, t));
}
float hache(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}
void main() {
  int q = int(vInfo.y + 0.5);
  float s = uLum[q];
  vec4 emo = uEmo[q];
  float d = vInfo.w;
  float visite = vEtat.g;
  vec3 base = mix(vCoul, ${glsl(FENETRE_CHAUDE)}, 0.22 * visite);
  if (vInfo.z > 0.5) {
    // toit : émotion du quartier en teinte (plus légère le jour) ; uEmo.a vaut 0 pour la colère
    base = mix(base, emo.rgb, emo.a * mix(0.35, 0.55, s));
    gl_FragColor = vec4(eclairer(base, d, s), 1.0);
    return;
  }
  vec3 col = eclairer(base, d, s);
  if (uDetail > 0.001 && vGraine.x > 2.2) {
    float v = vMur.y;
    float haut = vMur.w;
    float etage = v < ${REZ.toFixed(1)} ? 0.0 : 1.0 + floor((v - ${REZ.toFixed(1)}) / ${ETAGE.toFixed(1)});
    float lv = etage < 0.5 ? v : v - ${REZ.toFixed(1)} - (etage - 1.0) * ${ETAGE.toFixed(1)};
    float nb = max(1.0, floor(vGraine.x / 3.2));
    float bw = vGraine.x / nb;
    float travee = floor(vMur.x / bw);
    float lu = vMur.x - travee * bw;
    float c = bw * 0.5;
    float corniche = boite(v, haut - 0.35, haut + 1.0);
    float r = hache(vec3(vInfo.x, etage, travee + vGraine.y * 97.0));
    float ww = etage < 0.5 ? (r < 0.35 ? 1.6 : 1.1) : 1.0;
    float y0 = etage < 0.5 ? (r < 0.35 ? 0.0 : 0.9) : 0.7;
    float y1 = etage < 0.5 ? 2.5 : 2.25;
    float bas = etage < 0.5 ? 0.0 : ${REZ.toFixed(1)} + (etage - 1.0) * ${ETAGE.toFixed(1)};
    float plein = step(bas + y1, haut - 0.35);
    float baie = boite(lu, c - ww * 0.5, c + ww * 0.5) * boite(lv, y0, y1) * plein;
    float vol = etage < 0.5 ? 0.0 : (boite(lu, c - ww * 0.5 - 0.5, c - ww * 0.5) + boite(lu, c + ww * 0.5, c + ww * 0.5 + 0.5)) * boite(lv, y0, y1) * plein;
    // volet fermé : message masqué (ville-vivante.md), ou au hasard de jour
    float ferme = max(vEtat.b, step(0.86, r) * (1.0 - step(0.5, s)));
    // la nuit, les fenêtres allumées comptent les messages du quartier ; les bâtiments visités s'allument
    float part = clamp(uAllume[q] + 0.75 * visite, 0.0, 0.92) * smoothstep(0.25, 1.0, s);
    float allume = step(r, part) * (1.0 - ferme);
    vec3 vitre = eclairer(${glsl('#55687a')}, d, s);
    vec3 lumiere = mix(uFen[q], ${glsl(FENETRE_CHAUDE)}, 0.35 * visite);
    vec3 couleurBaie = mix(vitre, lumiere, allume);
    couleurBaie = mix(couleurBaie, eclairer(vVolet, d, s), ferme);
    vec3 motif = col;
    motif = mix(motif, eclairer(vVolet, d, s), vol);
    motif = mix(motif, couleurBaie, baie);
    motif = mix(motif, eclairer(base * 0.82, d, s), corniche);
    col = mix(col, motif, uDetail);
  }
  gl_FragColor = vec4(col, 1.0);
}
`;
