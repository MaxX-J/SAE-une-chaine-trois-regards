// Jour, crépuscule et nuit par quartier (bible, ville-vivante.md) : la moyenne de valence des
// 20 derniers messages d'un quartier le met au jour (≥ 0,12), au crépuscule, ou à la nuit (≤ −0,12) ;
// sans message, jour. Les quartiers se fondent l'un dans l'autre sur ~150 m ; le ciel suit le
// quartier regardé. Un quartier de nuit sous un ciel de jour : l'« Empire des lumières ».
//
// Ce module tient les uniformes partagés par tous les shaders (mêmes objets, un seul envoi) et les
// fonctions GLSL communes : nuit en un point, poids des trois états, ombre du soleil.
import * as THREE from 'three';
import { B, glsl, lin, versDonnees } from './donnees';
import { EMOTION } from './palette';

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

// ---------- la carte des quartiers ----------
// L'humeur des quartiers, fondue de l'un à l'autre, est calculée ici une fois par changement, dans
// deux petites textures. La refaire pour chaque pixel coûtait la moitié des images par seconde.

/** Une case tous les 34 m : assez pour un fondu de 110 à 170 m. */
const CASES = 128;
const octets = () => new Uint8Array(CASES * CASES * 4);
function petite(donnees: Uint8Array, couleur: boolean) {
  const t = new THREE.DataTexture(donnees, CASES, CASES, THREE.RGBAFormat);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.colorSpace = couleur ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}
/** nuit, part de fenêtres allumées, force de l'émotion au sol, sur les toits */
const etatsQ = octets();
/** couleur de l'émotion, puis tension */
const couleursQ = octets();

/** Le temps des effets de la ville (s) : il s'arrête si le visiteur demande moins de mouvement. */
export const TEMPS = { value: 0 };
export const GLSL_TEMPS = /* glsl */ `
  #ifndef TEMPS
  #define TEMPS
  uniform float uJeuT;
  #endif
`;

// Ce qui flotte autour des scènes (scenes.ts), une case tous les 8,6 m :
// pluie, brouillard, lueur du feu, coulée verte.
export const AMBIANCE = 512;
export const ambiance = new Uint8Array(AMBIANCE * AMBIANCE * 4);
const texAmbiance = new THREE.DataTexture(ambiance, AMBIANCE, AMBIANCE, THREE.RGBAFormat);
texAmbiance.minFilter = texAmbiance.magFilter = THREE.LinearFilter;
texAmbiance.needsUpdate = true;

export const U_JOUR = {
  uJeuT: TEMPS,
  uAmb: { value: texAmbiance },
  uQEtat: { value: petite(etatsQ, false) },
  uQCoul: { value: petite(couleursQ, true) },
  /** nuit là où l'on regarde : ciel, brume */
  uNuitG: { value: 1 },
  uOmbre: { value: null as THREE.Texture | null },
  uOmbreMat: { value: new THREE.Matrix4() },
  uTexel: { value: 1 / 4096 },
};

export interface QuartierVu {
  x: number;
  y: number;
  /** 0 jour, 0,5 crépuscule, 1 nuit */
  nuit: number;
  /** part de fenêtres allumées : messages / 20 */
  fenetres: number;
  /** émotion dominante : force au sol, et sur les toits (0 pour la colère, la tuile est déjà rouge) */
  force: number;
  toit: number;
  couleur: THREE.Vector3;
  /** 0 lumière douce, 1 lumière dure */
  tension: number;
}

/** Poids de chaque quartier en un point : le plus proche compte, les autres s'effacent sur « l » m. */
function poids(qs: readonly { x: number; y: number }[], x: number, y: number, l: number) {
  const d = qs.map((q) => Math.hypot(q.x - x, q.y - y));
  const dmin = Math.min(...d);
  const k = d.map((v) => Math.exp(-(v - dmin) / l));
  const s = k.reduce((a, b) => a + b, 0);
  return k.map((v, i) => [i, v / s] as const).filter(([, v]) => v > 0.004);
}

/** Poids de chaque case, calculés une fois : les quartiers ne bougent pas. */
let cases: { lumiere: (readonly [number, number])[]; emotion: (readonly [number, number])[] }[] =
  [];

export function peindreQuartiers(qs: readonly QuartierVu[]) {
  if (!cases.length)
    cases = Array.from({ length: CASES * CASES }, (_, c) => {
      const x = (((c % CASES) + 0.5) / CASES) * 2 * B - B;
      const y = ((Math.floor(c / CASES) + 0.5) / CASES) * 2 * B - B;
      return { lumiere: poids(qs, x, y, 170), emotion: poids(qs, x, y, 110) };
    });
  const srgb = (v: number) =>
    255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.min(1, v) ** (1 / 2.4) - 0.055);
  cases.forEach(({ lumiere, emotion }, c) => {
    let nuit = 0;
    let fenetres = 0;
    for (const [i, k] of lumiere) {
      nuit += k * qs[i]!.nuit;
      fenetres += k * qs[i]!.fenetres;
    }
    let force = 0;
    let toit = 0;
    let tension = 0;
    let [r, g, b] = [0, 0, 0];
    for (const [i, k] of emotion) {
      const q = qs[i]!;
      const f = k * q.force;
      force += f;
      toit += k * q.toit;
      tension += k * q.tension;
      r += f * q.couleur.x;
      g += f * q.couleur.y;
      b += f * q.couleur.z;
    }
    etatsQ[4 * c] = 255 * nuit;
    etatsQ[4 * c + 1] = 255 * fenetres;
    etatsQ[4 * c + 2] = 255 * force;
    etatsQ[4 * c + 3] = 255 * toit;
    const n = Math.max(force, 1e-4);
    couleursQ[4 * c] = srgb(r / n);
    couleursQ[4 * c + 1] = srgb(g / n);
    couleursQ[4 * c + 2] = srgb(b / n);
    couleursQ[4 * c + 3] = 255 * tension;
  });
  U_JOUR.uQEtat.value.needsUpdate = true;
  U_JOUR.uQCoul.value.needsUpdate = true;
}

/** La carte des ambiances a changé (jeu.ts) : elle repart vers la carte graphique. */
export const envoyerAmbiance = () => (texAmbiance.needsUpdate = true);

/** La nuit en un point, côté page : pour le ciel et la brume. */
export function nuitEnJs(qs: readonly QuartierVu[], x: number, y: number): number {
  return poids(qs, x, y, 170).reduce((s, [i, k]) => s + k * qs[i]!.nuit, 0);
}

const vec3 = (v: THREE.Vector3) =>
  `vec3(${v
    .toArray()
    .map((x) => x.toFixed(4))
    .join(', ')})`;
const COULEURS = Object.values(EMOTION).map((c) => lin(c));

export const GLSL_JOUR = /* glsl */ `
  ${GLSL_TEMPS}
  uniform sampler2D uAmb;
  uniform sampler2D uQEtat;
  uniform sampler2D uQCoul;
  uniform float uNuitG;
  uniform sampler2D uOmbre;
  uniform mat4 uOmbreMat;
  uniform float uTexel;

  vec2 uvQuartier(vec2 p) { return p / ${(2 * B).toFixed(1)} + 0.5; }
  /** x : nuit (0 jour, 0,5 crépuscule, 1 nuit), y : part de fenêtres allumées. */
  vec2 quartierEn(vec2 p) { return texture2D(uQEtat, uvQuartier(p)).rg; }
  /** émotion du quartier ici : couleur, force au sol (toit = false) ou sur les toits */
  vec4 emotionEn(vec2 p, bool toit) {
    vec2 f = texture2D(uQEtat, uvQuartier(p)).ba;
    return vec4(texture2D(uQCoul, uvQuartier(p)).rgb, toit ? f.y : f.x);
  }
  /** La matière prend la teinte de l'émotion, et la moitié de sa clarté : avec la seule clarté de
   *  la tuile, un toit de joie (jaune) restait marron. Les nuances de la matière restent visibles. */
  vec3 teinter(vec3 alb, vec3 c, float k) {
    vec3 y = vec3(0.2126, 0.7152, 0.0722);
    float clair = max(dot(c, y), 0.02);
    return mix(alb, c * (mix(dot(alb, y), clair, 0.55) / clair), k);
  }
  /** Sur une surface teintée, la lumière colorée du soir devient grise : le violet reste violet. */
  vec3 neutre(vec3 L, float k) { return mix(L, vec3(dot(L, vec3(0.2126, 0.7152, 0.0722))), k); }
  /** Couleur d'une rue empruntée : rgb l'émotion du dernier passage, a la force. La lumière lue est
   *  floue et plus ou moins vive : on retrouve la couleur exacte de la palette par sa teinte. */
  const vec3 EMOTIONS[${COULEURS.length}] = vec3[${COULEURS.length}](${COULEURS.map(vec3).join(', ')});
  const vec3 TEINTES[${COULEURS.length}] = vec3[${COULEURS.length}](${COULEURS.map((c) => vec3(c.clone().normalize())).join(', ')});
  vec4 teinteRue(vec3 trace) {
    float s = max(trace.r, max(trace.g, trace.b));
    if (s < 0.0006) return vec4(0.0);
    vec3 d = normalize(trace);
    vec4 c = vec4(0.0);
    for (int i = 0; i < ${COULEURS.length}; i++)
      c += vec4(EMOTIONS[i], 1.0) * pow(max(0.0, dot(d, TEINTES[i])), 50.0);
    return vec4(c.rgb / max(c.a, 1e-5), smoothstep(0.0006, 0.006, s));
  }
  /** Ce qu'une surface teintée renvoie d'elle-même le soir : les couleurs sombres un peu plus. */
  vec3 lueur(vec3 c) { return c / max(0.35, sqrt(max(c.r, max(c.g, c.b)))); }
  /** Tension du quartier : la lumière se durcit, les ombres se creusent (o : 1 au soleil). */
  vec3 durcir(vec3 L, vec2 p, float o, vec3 e) {
    float t = texture2D(uQCoul, uvQuartier(p)).a;
    return L * mix(1.0, mix(0.6, 1.12, o), t * e.x);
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
  float aleaJ(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float bruitJ(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(aleaJ(i), aleaJ(i + vec2(1, 0)), f.x), mix(aleaJ(i + vec2(0, 1)), aleaJ(i + vec2(1, 1)), f.x), f.y);
  }
  /** autour des scènes : x pluie, y brouillard, z lueur du feu, w coulée verte */
  vec4 ambianceEn(vec2 p) { return texture2D(uAmb, uvQuartier(p)); }
  /** la lueur d'un incendie, sur les murs et le sol ; elle respire lentement, sans clignoter */
  vec3 lueurFeu(float k, float h) {
    return vec3(1.0, 0.33, 0.07) * k * exp(-max(h, 0.0) / 30.0) * (0.9 + 0.1 * sin(uJeuT * 1.7));
  }
  /** le brouillard de la peur : posé au sol (h : hauteur), il dérive ; les toits en sortent */
  vec3 brouillard(vec3 col, float k, vec2 p, float h, vec3 e) {
    if (k < 0.004) return col;
    float n = bruitJ(p * 0.028 + uJeuT * vec2(0.035, 0.02)) * 0.65 + bruitJ(p * 0.07 - uJeuT * vec2(0.05, 0.03)) * 0.35;
    float haut = mix(9.0, 24.0, n);
    float a = k * (1.0 - smoothstep(haut * 0.15, haut, h)) * mix(0.78, 1.0, n);
    vec3 c = ${glsl('#B7AFC6')} * e.x + ${glsl('#5B4C7E')} * e.y + ${glsl('#3B3563')} * e.z;
    return mix(col, c * mix(0.82, 1.1, n), min(a, 0.94));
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
