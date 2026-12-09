// Jour, crépuscule et nuit par quartier (bible, ville-vivante.md) : la moyenne de valence des
// 20 derniers messages d'un quartier le met au jour (≥ 0,12), au crépuscule, ou à la nuit (≤ −0,12) ;
// sans message, jour. Les quartiers se fondent l'un dans l'autre sur ~150 m ; le ciel suit le
// quartier regardé. Un quartier de nuit sous un ciel de jour : l'« Empire des lumières ».
//
// Ce module tient les uniformes partagés par tous les shaders (mêmes objets, un seul envoi) et les
// fonctions GLSL communes : nuit en un point, poids des trois états, ombre du soleil.
import * as THREE from 'three';
import { glsl, versDonnees } from './donnees';

export const MAX_Q = 16;

/** Vers le soleil (repère des données) : sud-sud-ouest, 30° au-dessus de l'horizon. */
export const SOLEIL = (() => {
  const [x, y] = versDonnees(-0.55, -0.83);
  const h = Math.cos(Math.PI / 6);
  const l = Math.hypot(x, y);
  return new THREE.Vector3((x / l) * h, (y / l) * h, Math.sin(Math.PI / 6));
})();
/** Lueur du couchant au crépuscule : vers l'ouest. */
export const COUCHANT = (() => {
  const [x, y] = versDonnees(-1, 0.1);
  const l = Math.hypot(x, y);
  return new THREE.Vector3((x / l) * 0.95, (y / l) * 0.95, 0.31);
})();

export const U_JOUR = {
  /** x, y, nuit (0 jour, 0,5 crépuscule, 1 nuit), part de fenêtres allumées (messages / 20) */
  uQ: { value: Array.from({ length: MAX_Q }, () => new THREE.Vector4(0, 0, 0, 0)) },
  uNbQ: { value: 0 },
  /** nuit là où l'on regarde : ciel, brume */
  uNuitG: { value: 1 },
  uOmbre: { value: null as THREE.Texture | null },
  uOmbreMat: { value: new THREE.Matrix4() },
  uTexel: { value: 1 / 4096 },
};

export function nuitEnJs(x: number, y: number): number {
  const q = U_JOUR.uQ.value;
  const n = U_JOUR.uNbQ.value;
  let dmin = Infinity;
  for (let i = 0; i < n; i++) dmin = Math.min(dmin, Math.hypot(q[i]!.x - x, q[i]!.y - y));
  let s = 0;
  let w = 0;
  for (let i = 0; i < n; i++) {
    const k = Math.exp(-(Math.hypot(q[i]!.x - x, q[i]!.y - y) - dmin) / 170);
    s += k * q[i]!.z;
    w += k;
  }
  return w > 0 ? s / w : 1;
}

export const GLSL_JOUR = /* glsl */ `
  uniform vec4 uQ[${MAX_Q}];
  uniform int uNbQ;
  uniform float uNuitG;
  uniform sampler2D uOmbre;
  uniform mat4 uOmbreMat;
  uniform float uTexel;

  /** x : nuit (0 jour, 0,5 crépuscule, 1 nuit), y : part de fenêtres allumées. */
  vec2 quartierEn(vec2 p) {
    float dmin = 1e9;
    for (int i = 0; i < ${MAX_Q}; i++) { if (i >= uNbQ) break; dmin = min(dmin, distance(uQ[i].xy, p)); }
    vec3 s = vec3(0.0);
    for (int i = 0; i < ${MAX_Q}; i++) {
      if (i >= uNbQ) break;
      float k = exp(-(distance(uQ[i].xy, p) - dmin) / 170.0);
      s += vec3(uQ[i].zw, 1.0) * k;
    }
    return s.z > 0.0 ? s.xy / s.z : vec2(1.0, 0.3);
  }
  /** poids du jour, du crépuscule, de la nuit */
  vec3 etats(float n) {
    float j = 1.0 - smoothstep(0.0, 0.5, n);
    float u = smoothstep(0.5, 1.0, n);
    return vec3(j, 1.0 - j - u, u);
  }
  /** 1 au soleil, 0 à l'ombre (carte d'ombre, 5 points) */
  float ombreEn(vec3 p) {
    vec4 s = uOmbreMat * vec4(p, 1.0);
    vec3 q = s.xyz / s.w * 0.5 + 0.5;
    if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) return 1.0;
    float z = q.z - 0.00025;
    float o = 0.0;
    o += step(z, texture2D(uOmbre, q.xy).r);
    o += step(z, texture2D(uOmbre, q.xy + vec2(uTexel, 0.0)).r);
    o += step(z, texture2D(uOmbre, q.xy - vec2(uTexel, 0.0)).r);
    o += step(z, texture2D(uOmbre, q.xy + vec2(0.0, uTexel)).r);
    o += step(z, texture2D(uOmbre, q.xy - vec2(0.0, uTexel)).r);
    return o / 5.0;
  }
  const vec3 SOLEIL = vec3(${SOLEIL.x.toFixed(4)}, ${SOLEIL.y.toFixed(4)}, ${SOLEIL.z.toFixed(4)});
  const vec3 COUCHANT = vec3(${COUCHANT.x.toFixed(4)}, ${COUCHANT.y.toFixed(4)}, ${COUCHANT.z.toFixed(4)});
  const vec3 LUNE = vec3(0.78, 0.07, 0.62);
  /** brume du jour, du crépuscule, de la nuit, selon l'endroit regardé */
  vec3 brume() {
    vec3 e = etats(uNuitG);
    return ${glsl('#B9C9DC')} * e.x + ${glsl('#4E3F72')} * e.y + ${glsl('#141631')} * e.z;
  }
  float densite() { return mix(1.0 / 32000.0, 1.0 / 9000.0, smoothstep(0.0, 0.6, uNuitG)); }
  /** lumière reçue (hors réverbères et balades) par une surface de normale n, avec l'ombre o */
  vec3 lumiereCiel(vec3 n, vec3 e, float o) {
    vec3 L = vec3(0.0);
    // jour : soleil d'après-midi, ciel bleu, un peu de lumière renvoyée par le sol
    L += e.x * (${glsl('#FFE6C0')} * 1.85 * max(dot(n, SOLEIL), 0.0) * o
              + ${glsl('#9FBCE8')} * 0.42 * (0.62 + 0.38 * n.z) + ${glsl('#C9B79A')} * 0.12 * (1.0 - n.z));
    // crépuscule (heure bleue) : soleil couché, ciel bleu profond, lueur rose à l'ouest
    L += e.y * (${glsl('#4458A8')} * 0.32 * (0.6 + 0.4 * n.z) + ${glsl('#FF8E6A')} * 0.32 * max(dot(n, COUCHANT), 0.0));
    // nuit : ciel et lune
    L += e.z * (${glsl('#1D2550', 0.55)} * (0.55 + 0.45 * n.z) + ${glsl('#5A6EA8', 0.32)} * max(dot(n, LUNE), 0.0));
    return L;
  }
`;

// ---------- la lumière qui marche : une lueur mobile autour de chaque tête ----------
// La carte des sillages n'est envoyée que 8 fois par seconde : seule, sa lumière avançait par
// à-coups sur les murs. La lueur de la tête, elle, suit la tête à chaque image.
export const MAX_TETES = 12;
export const U_TETES = {
  /** x, y, z (données), force (0 = éteinte) */
  uTeteP: { value: Array.from({ length: MAX_TETES }, () => new THREE.Vector4(0, 0, 0, 0)) },
  /** couleur linéaire */
  uTeteC: { value: Array.from({ length: MAX_TETES }, () => new THREE.Vector3()) },
};
export const GLSL_TETES = /* glsl */ `
  uniform vec4 uTeteP[${MAX_TETES}];
  uniform vec3 uTeteC[${MAX_TETES}];
  // douce, sans bord : moitié de sa force à 18 m, rien au-delà de 50 m
  vec3 lueurTetes(vec3 p, vec3 n) {
    vec3 s = vec3(0.0);
    for (int i = 0; i < ${MAX_TETES}; i++) {
      vec4 t = uTeteP[i];
      if (t.w <= 0.0) continue;
      vec3 d = t.xyz + vec3(0.0, 0.0, 2.5) - p;
      float l2 = dot(d, d);
      float k = t.w * 324.0 / (l2 + 324.0) * (1.0 - smoothstep(900.0, 2500.0, l2));
      float lam = 0.3 + 0.7 * max(dot(n, d * inversesqrt(l2 + 1e-3)), 0.0);
      s += uTeteC[i] * k * lam;
    }
    return s;
  }
`;
