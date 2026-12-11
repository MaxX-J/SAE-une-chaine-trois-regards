// Le tracé d'une balade : un ruban à hauteur de main (1,3 m) le long des vraies rues.
//
// Règles de la bible (palette.md) :
// - couleur de l'émotion, prise dans la palette fermée : cinq crans d'intensité le jour, une teinte
//   par émotion la nuit, où l'intensité règle le halo ;
// - un motif par émotion, la couleur ne la dit jamais seule : joie plein épais · tristesse longs
//   tirets · colère tirets courts · peur points · surprise tiret et point · dégoût double trait ·
//   neutre plein fin. En attente de l'IA : trait fin gris ;
// - jamais plus large que la rue, zigzag compris (balades.ts, PART_TRAIT) ;
// - des lumières parcourent le chemin : leur nombre et leur vitesse disent l'énergie (scenes.ts) ;
// - une traînée : les TRAINEE dernières balades, de plus en plus effacées. Un seul tracé est fort
//   à la fois : la dernière balade, ou celle qu'on a choisie.
//
// Deux choix de MaxX-J (10/12) : le motif est dessiné dans un trait plein, pour ne jamais couper le
// chemin, et le liseré encre reste aussi la nuit (la bible le prévoit le jour et au crépuscule).
import * as THREE from 'three';
import { PART_TRAIT, type Balade, type Point } from './balades';
import { GLSL_JOUR, GLSL_TEMPS, U_JOUR } from './jour';
import {
  deJour,
  EMOTION,
  EMOTIONS,
  GRIS_ATTENTE,
  LISERE,
  motifEncre,
  PAPIER,
  TRACE_NUIT,
  versScene,
} from './palette';
import { altitude } from './relief';
import { ecartLumieres, TRAINEE, vitesseLumieres } from './scenes';

/** Motif des balades que l'IA n'a pas encore lues. */
const EN_ATTENTE = 7;

export interface Sillage {
  balade: Balade;
  ordre: number;
  /** points rééchantillonnés tous les 3 m : x, y, z */
  pts: Float32Array;
  /** demi-largeur (m) de la rue en chaque point */
  demi: Float32Array;
  d: Float32Array;
  longueur: number;
  tDebut: number;
  vitesse: number;
  /** distance (m) de chaque étape le long du tracé */
  arrets: number[];
}

const PAS = 3;

export function sillage(
  balade: Balade,
  points: readonly Point[],
  tDebut: number,
  duree: number,
): Sillage | null {
  const xs: number[] = [];
  const ds: number[] = [];
  const ls: number[] = [];
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    if (L < 0.01) continue;
    const n = Math.max(1, Math.ceil(L / PAS));
    for (let k = ds.length === 0 ? 0 : 1; k <= n; k++) {
      const x = a.x + ((b.x - a.x) * k) / n;
      const y = a.y + ((b.y - a.y) * k) / n;
      xs.push(x, y, altitude(x, y) + 1.3);
      ds.push(total + (L * k) / n);
      ls.push(Math.min(a.demi, b.demi));
    }
    total += L;
  }
  if (ds.length < 2) return null;
  // distance de chaque étape le long du tracé, cherchée dans l'ordre
  const arrets: number[] = [];
  let i0 = 0;
  for (const { px, py } of balade.etapes) {
    let best = i0;
    let bd = Infinity;
    for (let i = i0; i < ds.length && bd > 0.01; i++) {
      const d = (xs[3 * i]! - px) ** 2 + (xs[3 * i + 1]! - py) ** 2;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    i0 = best;
    arrets.push(ds[best]!);
  }
  return {
    balade,
    ordre: balade.ordre,
    pts: Float32Array.from(xs),
    demi: Float32Array.from(ls),
    d: Float32Array.from(ds),
    longueur: total,
    tDebut,
    vitesse: total / duree,
    arrets,
  };
}

/** Position de la tête au temps t (ou null si la balade est finie / pas commencée). */
export function tete(s: Sillage, t: number): [number, number, number] | null {
  const dh = (t - s.tDebut) * s.vitesse;
  if (dh < 0 || dh > s.longueur) return null;
  return point(s, dh);
}

export function point(s: Sillage, dh: number): [number, number, number] {
  let lo = 0;
  let hi = s.d.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (s.d[m]! <= dh) lo = m;
    else hi = m;
  }
  const k = (dh - s.d[lo]!) / Math.max(1e-6, s.d[hi]! - s.d[lo]!);
  const p = s.pts;
  return [
    p[3 * lo]! + (p[3 * hi]! - p[3 * lo]!) * k,
    p[3 * lo + 1]! + (p[3 * hi + 1]! - p[3 * lo + 1]!) * k,
    p[3 * lo + 2]! + (p[3 * hi + 2]! - p[3 * lo + 2]!) * k,
  ];
}

/** Distance (m) d'un point au tracé : sert à choisir une balade sur la carte. */
export function ecartAuTrace(s: Sillage, x: number, y: number): number {
  let best = Infinity;
  for (let i = 0; i < s.d.length; i++)
    best = Math.min(best, (s.pts[3 * i]! - x) ** 2 + (s.pts[3 * i + 1]! - y) ** 2);
  return Math.sqrt(best);
}

/** Les trois dessins d'un même ruban, dans l'ordre. */
const PASSES = { cache: 0, lisere: 1, trait: 2 };

export class Rubans {
  readonly objet = new THREE.Group();
  readonly uniforms: Record<string, THREE.IUniform>;
  private geo = new THREE.BufferGeometry();
  private meshes: THREE.Mesh[] = [];

  constructor() {
    this.uniforms = {
      ...U_JOUR,
      uTemps: { value: 0 },
      uDernier: { value: 0 },
      uChoisi: { value: 0 },
      uAChoisi: { value: 0 },
      uPx: { value: 0.001 },
      uPr: { value: 1 },
      uEncre: { value: versScene(LISERE) },
      uPapier: { value: versScene(PAPIER, 1.6) },
    };
    for (const [nom, passe] of Object.entries(PASSES)) {
      // alpha prémultiplié : alpha 0 = lumière ajoutée (halo), alpha 1 = trait posé par-dessus
      const mat = new THREE.ShaderMaterial({
        uniforms: { ...this.uniforms, uPasse: { value: passe } },
        transparent: true,
        depthWrite: false,
        depthFunc: nom === 'cache' ? THREE.GreaterDepth : THREE.LessEqualDepth,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        blendSrcAlpha: THREE.ZeroFactor,
        blendDstAlpha: THREE.OneFactor,
        side: THREE.DoubleSide,
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
      });
      const mesh = new THREE.Mesh(this.geo, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = 10 + passe;
      this.meshes.push(mesh);
      this.objet.add(mesh);
    }
  }

  construire(liste: readonly Sillage[]) {
    let n = 0;
    for (const s of liste) n += s.d.length;
    const pos = new Float32Array(n * 6);
    const tan = new Float32Array(n * 6);
    const cote = new Float32Array(n * 4);
    const nuit = new Float32Array(n * 6);
    const peint = new Float32Array(n * 6);
    const bal = new Float32Array(n * 8);
    const info = new Float32Array(n * 8);
    const file = new Float32Array(n * 4);
    const index: number[] = [];
    let v = 0;
    for (const s of liste) {
      const { emotion, intensite, energie } = s.balade.valeurs;
      const [ecart, vitesse] = [ecartLumieres(energie), vitesseLumieres(energie)];
      const attente = s.balade.message.etat === 'attente';
      const jourHex = attente ? GRIS_ATTENTE : deJour(emotion, intensite);
      const nuitHex = TRACE_NUIT[emotion];
      const c = versScene(nuitHex, 2.3);
      const cp = versScene(jourHex);
      const motif = attente ? EN_ATTENTE : EMOTIONS.indexOf(emotion);
      const encre = (motifEncre(jourHex) ? 1 : 0) + (motifEncre(nuitHex) ? 2 : 0);
      const m = s.d.length;
      for (let i = 0; i < m; i++) {
        const a = Math.max(0, i - 1);
        const b = Math.min(m - 1, i + 1);
        let tx = s.pts[3 * b]! - s.pts[3 * a]!;
        let ty = s.pts[3 * b + 1]! - s.pts[3 * a + 1]!;
        let tz = s.pts[3 * b + 2]! - s.pts[3 * a + 2]!;
        const l = Math.hypot(tx, ty, tz) || 1;
        tx /= l;
        ty /= l;
        tz /= l;
        for (const k of [-1, 1]) {
          pos.set([s.pts[3 * i]!, s.pts[3 * i + 1]!, s.pts[3 * i + 2]!], 3 * v);
          tan.set([tx, ty, tz], 3 * v);
          cote.set([k, s.d[i]!], 2 * v);
          nuit.set([c.x, c.y, c.z], 3 * v);
          peint.set([cp.x, cp.y, cp.z], 3 * v);
          bal.set([s.tDebut, s.vitesse, s.ordre, motif], 4 * v);
          info.set([s.demi[i]!, encre, intensite, 0], 4 * v);
          file.set([ecart, vitesse], 2 * v);
          v++;
        }
        if (i < m - 1) {
          const o = v - 2;
          index.push(o, o + 1, o + 3, o, o + 3, o + 2);
        }
      }
    }
    this.geo.dispose();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aTan', new THREE.BufferAttribute(tan, 3));
    g.setAttribute('aCote', new THREE.BufferAttribute(cote, 2));
    g.setAttribute('aNuit', new THREE.BufferAttribute(nuit, 3));
    g.setAttribute('aPeint', new THREE.BufferAttribute(peint, 3));
    g.setAttribute('aBal', new THREE.BufferAttribute(bal, 4));
    g.setAttribute('aInfo', new THREE.BufferAttribute(info, 4));
    g.setAttribute('aFile', new THREE.BufferAttribute(file, 2));
    g.setIndex(v > 65535 ? new THREE.Uint32BufferAttribute(index, 1) : index);
    this.geo = g;
    for (const m of this.meshes) m.geometry = g;
  }
}

const VERTEX = /* glsl */ `
  attribute vec3 aTan;
  attribute vec2 aCote;
  attribute vec3 aNuit;
  attribute vec3 aPeint;
  attribute vec4 aBal;
  attribute vec4 aInfo;
  attribute vec2 aFile;
  uniform float uPx;
  uniform float uPr;
  ${GLSL_JOUR}
  varying vec3 vPeint;
  varying float vNuit;
  varying float vX;
  varying float vD;
  varying vec3 vC;
  varying vec4 vBal;
  varying vec4 vInfo;
  varying vec2 vFile;
  varying float vMpx;
  varying float vDemi;
  varying float vBrume;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vec3 t = normalize(mat3(modelMatrix) * aTan);
    vec3 vers = normalize(cameraPosition - w.xyz);
    // vu dans l'axe de la rue, le produit vectoriel s'annule et le ruban se retournait :
    // on bascule alors en douceur vers un ruban posé à plat
    vec3 c1 = cross(t, vers);
    vec3 c2 = cross(t, vec3(0.0, 0.0, 1.0));
    float l1 = length(c1);
    vec3 cote = normalize(mix(c2 / max(length(c2), 1e-4), c1 / max(l1, 1e-4), smoothstep(0.08, 0.3, l1)));
    float dist = distance(cameraPosition, w.xyz);
    float mpx = uPx * dist;            // mètres par pixel à cette distance
    float demi = max(5.0, 12.0 * mpx * uPr);  // demi-largeur du ruban (m), halo compris
    w.xyz += cote * aCote.x * demi;
    vX = aCote.x * demi;
    vD = aCote.y;
    vC = aNuit;
    vBal = aBal;
    vInfo = aInfo;
    vFile = aFile;
    vMpx = mpx;
    vDemi = demi;
    vBrume = exp(-dist * densite() * 0.5);
    vPeint = aPeint;
    vNuit = quartierEn(position.xy).x;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

const FRAGMENT = /* glsl */ `
  ${GLSL_TEMPS}
  uniform float uTemps;
  uniform float uDernier;
  uniform float uChoisi;
  uniform float uAChoisi;
  uniform float uPr;
  uniform float uPasse;
  uniform vec3 uEncre;
  uniform vec3 uPapier;
  varying float vX;
  varying float vD;
  varying vec3 vC;
  varying vec4 vBal;
  varying vec4 vInfo;
  varying vec2 vFile;      // écart entre deux lumières (m), vitesse (m/s)
  varying float vMpx;
  varying float vDemi;
  varying float vBrume;
  varying vec3 vPeint;
  varying float vNuit;

  // une marque aux bouts ronds, répétée le long du chemin : centre et demi-longueur en part de la
  // période, r : demi-largeur (m), e : adouci (m). Demi-longueur 0 : un point.
  float marque(float periode, float centre, float demi, float r, float e) {
    float p = abs((fract(vD / periode - centre + 0.5) - 0.5) * periode);
    float q = max(p - max(demi * periode - r, 0.0), 0.0);
    return 1.0 - smoothstep(r - e, r + e, length(vec2(q, vX)));
  }

  // le motif de l'émotion, agrandi « ech » fois
  float rythme(float motif, float ech, float r, float e) {
    if (motif > 0.5 && motif < 1.5) return marque(20.0 * ech, 0.5, 0.31, r, e);       // longs tirets
    if (motif > 1.5 && motif < 2.5) return marque(8.5 * ech, 0.5, 0.24, r, e);        // tirets courts
    if (motif > 2.5 && motif < 3.5) return marque(6.5 * ech, 0.5, 0.0, r * 1.2, e);   // points
    if (motif > 3.5 && motif < 4.5)                                                   // tiret et point
      return max(marque(19.0 * ech, 0.3, 0.2, r, e), marque(19.0 * ech, 0.76, 0.0, r * 1.3, e));
    return 0.0;
  }

  void main() {
    float tete = (uTemps - vBal.x) * vBal.y;
    if (vD > tete) discard;
    float motif = floor(vBal.w + 0.5);
    float px = max(vMpx, 1e-4);      // mètres par pixel physique
    float css = px * uPr;            // mètres par pixel de l'écran
    float lisse = max(fwidth(vD), px) * 0.75;

    // un seul tracé fort : la balade choisie, sinon la dernière
    float age = max(0.0, uDernier - vBal.z);
    float choisie = (1.0 - step(0.5, abs(vBal.z - uChoisi))) * uAChoisi;
    float neuf = max((1.0 - smoothstep(0.0, 1.2, age)) * (1.0 - uAChoisi), choisie);
    // la traînée : nette sur un bon tiers, puis de plus en plus effacée
    float vie = 1.0 - smoothstep(0.3, 1.0, age / ${TRAINEE.toFixed(1)});
    vie = max(mix(0.9 * vie, vie, neuf) * mix(1.0, 0.4, uAChoisi), neuf);
    if (vie < 0.004) discard;

    float jour = 1.0 - smoothstep(0.45, 0.75, vNuit);
    // demi-largeur : environ 1 m, jamais plus que la rue ; de loin, au moins 1,5 px (2 px au soleil)
    float f = motif < 0.5 ? 1.35 : motif > 6.5 ? 0.6 : motif > 5.5 ? 0.95 : motif > 4.5 ? 1.9 : 1.25;
    f *= mix(0.9, 1.4, neuf);
    float w = max(min(1.0 * f, ${PART_TRAIT.toFixed(2)} * vInfo.x), mix(1.5, 2.0, jour) * css * f);
    float x = abs(vX);
    float aa = 0.75 * px;
    float trait = 1.0 - smoothstep(w - aa, w + aa, x);
    if (motif > 4.5 && motif < 5.5)   // dégoût : double trait, dans la même largeur
      trait *= smoothstep(0.3 * w - aa, 0.3 * w + aa, x);

    // le motif garde sa taille à l'écran : on passe d'un palier à l'autre (× 2) en fondu
    float n = log2(max(1.0, 2.4 * css));
    float n0 = floor(n);
    float r = w * mix(0.42, 0.55, smoothstep(0.25, 1.0, css));
    float e = 0.5 * (lisse + aa);
    float marques = mix(
      rythme(motif, exp2(n0), r, e),
      rythme(motif, exp2(n0 + 1.0), r, e),
      smoothstep(0.35, 0.65, n - n0)
    );

    if (uPasse > 0.5 && uPasse < 1.5) {
      // liseré encre : il détache le chemin du sol clair, des toits et des réverbères
      // (les deux gris, neutre et en attente, en ont plus besoin de jour : la rue est grise aussi)
      float gris = step(5.5, motif) * jour * neuf;
      float lis = w + max(0.3, mix(1.1, 2.4, gris) * css);
      float a = (1.0 - smoothstep(lis - aa, lis + aa, x)) * mix(0.75, 0.95, jour) * vie;
      gl_FragColor = vec4(uEncre * a, a);
      return;
    }

    float pres = exp(-max(0.0, tete - vD) / 14.0);   // près de la tête, la lumière est plus vive
    vec3 plein = mix(vC, vPeint, jour);
    plein = mix(plein, uPapier * 1.4, 0.5 * pres);
    // le motif : encre ou papier, celui des deux qui se détache le mieux du trait
    float encreNuit = step(1.5, vInfo.y);
    float encreJour = step(0.5, vInfo.y - 2.0 * encreNuit);
    vec3 craie = mix(uPapier, uEncre, mix(encreNuit, encreJour, jour));
    vec3 c = mix(plein, craie, marques);

    // les lumières qui parcourent le chemin : une tête ronde, une traîne derrière elle
    float lumiere = 0.0;
    if (motif < 6.5) {
      float u = fract((vD - vFile.y * uJeuT) / vFile.x);
      float derriere = (1.0 - u) * vFile.x;
      float R = max(1.25 * min(w, 1.6), 3.1 * css) * mix(0.75, 1.0, neuf);
      float tete2 = 1.0 - smoothstep(0.55 * R, R, length(vec2(min(u * vFile.x, derriere), vX)));
      // plus elle va vite, plus la traîne est longue, sans jamais couvrir la couleur du chemin
      float lt = min(0.1 * vFile.y + 3.0 * R, 0.14 * vFile.x);
      float traine = exp(-derriere / lt) * (1.0 - smoothstep(0.1 * w, 0.7 * w, x));
      lumiere = max(tete2, 0.6 * traine) * mix(0.5, 1.0, neuf) * vie;
      c = mix(c, uPapier * 1.35, min(1.0, lumiere));
      trait = max(trait, tete2);
    }

    if (uPasse < 0.5) {
      // derrière un bâtiment : le chemin se devine
      float a = trait * mix(mix(0.2, 0.34, smoothstep(0.25, 1.0, css)), 0.6, neuf) * vie;
      gl_FragColor = vec4(c * a, a);
      return;
    }
    float a = trait * vie;
    // le halo : la nuit, autour du tracé fort ; sa force dit l'intensité
    float halo = exp(-pow(x / (w * 2.6), 2.0)) * mix(0.03, 0.22, neuf) * mix(0.6, 1.4, vInfo.z) * vie;
    halo *= smoothstep(vDemi, vDemi * 0.7, x) * (1.0 - step(6.5, motif));
    halo *= 1.0 + lumiere;
    gl_FragColor = vec4(c * a + vC * halo * (1.0 - jour) * vBrume, a);
  }
`;

/** Têtes des balades en cours : une étoile à six branches (diaphragme fermé, f/16). */
export function construireEtoiles(max = 16) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(max * 3), 3));
  g.setAttribute('aCoul', new THREE.BufferAttribute(new Float32Array(max * 3), 3));
  g.setDrawRange(0, 0);
  const uniforms = { uTaille: { value: 120 }, uPr: { value: 1 }, uTemps: { value: 0 } };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec3 aCoul;
      uniform float uTaille;
      uniform float uPr;
      varying vec3 vC;
      void main() {
        vC = aCoul;
        vec4 mv = viewMatrix * modelMatrix * vec4(position, 1.0);
        // environ 60 m de large, entre 28 et 110 px
        gl_PointSize = clamp(uTaille * 60.0 / -mv.z, 28.0 * uPr, 110.0 * uPr);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTemps;
      varying vec3 vC;
      void main() {
        vec2 q = (gl_PointCoord - 0.5) * 2.0;
        float r = length(q);
        float a = atan(q.y, q.x) + 0.3;
        float branches = pow(abs(cos(a * 3.0)), 60.0) * exp(-r * 3.2);
        float coeur = exp(-r * r * 90.0) * 3.0 + exp(-r * 9.0) * 0.6;
        vec3 c = mix(vC, vec3(1.0), 0.55) * (coeur + branches * 1.4);
        gl_FragColor = vec4(c * smoothstep(1.0, 0.7, r), 1.0);
      }`,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 20;
  return { points: pts, uniforms, max };
}

/** Départ et étapes du tracé fort (dernière balade ou balade choisie) : de petits disques. */
export class Etapes {
  readonly points: THREE.Points;
  readonly uniforms = {
    uTemps: { value: 0 },
    uPr: { value: 1 },
    uEncre: { value: versScene(LISERE) },
    uPapier: { value: versScene(PAPIER, 1.6) },
  };
  private geo = new THREE.BufferGeometry();

  constructor() {
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      vertexShader: /* glsl */ `
        attribute vec3 aCoul;
        attribute vec2 aQuand;
        uniform float uTemps;
        uniform float uPr;
        varying vec3 vC;
        varying float vDepart;
        void main() {
          vC = aCoul;
          vDepart = aQuand.y;
          gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
          // l'étape apparaît quand la lumière y arrive
          float k = smoothstep(0.0, 0.35, uTemps - aQuand.x);
          gl_PointSize = k * mix(17.0, 13.0, vDepart) * uPr;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uEncre;
        uniform vec3 uPapier;
        varying vec3 vC;
        varying float vDepart;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          float e = fwidth(r);
          float a = 1.0 - smoothstep(1.0 - e, 1.0, r);
          if (a < 0.01) discard;
          // bord sombre, anneau de l'émotion, cœur clair (étape) ou sombre (départ)
          vec3 sombre = uEncre;
          vec3 c = mix(mix(uPapier, sombre, vDepart), vC, smoothstep(0.42 - e, 0.42 + e, r));
          c = mix(c, sombre, smoothstep(0.8 - e, 0.8 + e, r));
          gl_FragColor = vec4(c, a);
        }`,
    });
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 15;
  }

  montrer(s: Sillage | null) {
    this.points.visible = s !== null;
    if (!s) return;
    const [dx, dy] = point(s, 0);
    // x, y, distance le long du sillage ; le premier est le départ
    const lieux: [number, number, number][] = [[dx, dy, 0]];
    s.balade.etapes.forEach((e, i) => lieux.push([e.px, e.py, s.arrets[i]!]));
    const c = versScene(EMOTION[s.balade.valeurs.emotion]);
    const g = new THREE.BufferGeometry();
    const n = lieux.length;
    const pos = new Float32Array(n * 3);
    const coul = new Float32Array(n * 3);
    const quand = new Float32Array(n * 2);
    lieux.forEach(([x, y, d], i) => {
      pos.set([x, y, altitude(x, y) + 1.6], 3 * i);
      coul.set([c.x, c.y, c.z], 3 * i);
      quand.set([s.tDebut + d / s.vitesse, i === 0 ? 1 : 0], 2 * i);
    });
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aCoul', new THREE.BufferAttribute(coul, 3));
    g.setAttribute('aQuand', new THREE.BufferAttribute(quand, 2));
    this.geo.dispose();
    this.geo = g;
    this.points.geometry = g;
  }
}
