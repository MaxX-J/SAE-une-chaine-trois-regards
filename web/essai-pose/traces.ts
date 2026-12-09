// Les balades en pose longue : une lumière portée à hauteur de main (1,3 m) parcourt les rues ;
// l'appareil, posé, garde son sillage. Le rythme de son clignotement dit l'émotion, comme le motif
// du tracé dans la bible (la couleur ne la dit jamais seule) :
// joie plein épais · tristesse longs tirets · colère tirets courts · peur points ·
// surprise tiret-point · dégoût double trait · neutre plein fin.
import * as THREE from 'three';
import { EMOTIONS, type Emotion } from '../essai-ville/couleurs';
import { altitude } from './relief';

/** Les émotions de la bible, en lumière : même teinte, poussée vers la source lumineuse. */
export const LUMIERE: Record<Emotion, string> = {
  joie: '#FFC23A',
  tristesse: '#4C7DFF',
  colere: '#FF3A2E',
  peur: '#A066FF',
  surprise: '#21E6D2',
  degout: '#B9DA35',
  neutre: '#F1EAD8',
};

export interface Sillage {
  ordre: number;
  emotion: Emotion;
  /** points rééchantillonnés tous les 3 m : x, y, z */
  pts: Float32Array;
  d: Float32Array;
  longueur: number;
  tDebut: number;
  vitesse: number;
  force: number;
  /** jusqu'où la lumière a déjà été versée dans la carte des traces (m) */
  verse: number;
}

const PAS = 3;

export function sillage(
  brut: [number, number][],
  emotion: Emotion,
  ordre: number,
  tDebut: number,
  duree: number,
  force: number,
): Sillage | null {
  const xs: number[] = [];
  const ds: number[] = [];
  let total = 0;
  for (let i = 0; i < brut.length - 1; i++) {
    const [ax, ay] = brut[i]!;
    const [bx, by] = brut[i + 1]!;
    const L = Math.hypot(bx - ax, by - ay);
    if (L < 0.01) continue;
    const n = Math.max(1, Math.ceil(L / PAS));
    for (let k = i === 0 ? 0 : 1; k <= n; k++) {
      const x = ax + ((bx - ax) * k) / n;
      const y = ay + ((by - ay) * k) / n;
      xs.push(x, y, altitude(x, y) + 1.3);
      ds.push(total + (L * k) / n);
    }
    total += L;
  }
  if (ds.length < 2) return null;
  return {
    ordre,
    emotion,
    pts: Float32Array.from(xs),
    d: Float32Array.from(ds),
    longueur: total,
    tDebut,
    vitesse: total / duree,
    force,
    verse: 0,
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
    p[3 * lo + 1]! + (p[3 * hi]! - p[3 * lo + 1]!) * k,
    p[3 * lo + 2]! + (p[3 * hi + 2]! - p[3 * lo + 2]!) * k,
  ];
}

/** Morceau du sillage entre deux distances, en 2D (pour la carte de lumière). */
export function morceau(s: Sillage, a: number, b: number): [number, number][] {
  const out: [number, number][] = [point(s, a).slice(0, 2) as [number, number]];
  for (let i = 0; i < s.d.length; i++) {
    if (s.d[i]! <= a) continue;
    if (s.d[i]! >= b) break;
    out.push([s.pts[3 * i]!, s.pts[3 * i + 1]!]);
  }
  out.push(point(s, b).slice(0, 2) as [number, number]);
  return out;
}

export class Rubans {
  readonly mesh: THREE.Mesh;
  readonly uniforms: Record<string, THREE.IUniform>;
  private geo = new THREE.BufferGeometry();

  constructor() {
    this.uniforms = {
      uTemps: { value: 0 },
      uDernier: { value: 0 },
      uPx: { value: 0.001 },
      uDensite: { value: 1 / 9000 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
    });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
  }

  construire(liste: Sillage[]) {
    let n = 0;
    for (const s of liste) n += s.d.length;
    const pos = new Float32Array(n * 6);
    const tan = new Float32Array(n * 6);
    const cote = new Float32Array(n * 2);
    const dd = new Float32Array(n * 2);
    const coul = new Float32Array(n * 6);
    const bal = new Float32Array(n * 8);
    const index: number[] = [];
    let v = 0;
    for (const s of liste) {
      const c = new THREE.Color(LUMIERE[s.emotion]);
      const motif = EMOTIONS.indexOf(s.emotion);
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
          cote[v] = k;
          dd[v] = s.d[i]!;
          coul.set([c.r * s.force, c.g * s.force, c.b * s.force], 3 * v);
          bal.set([s.tDebut, s.vitesse, s.ordre, motif], 4 * v);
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
    g.setAttribute('aCote', new THREE.BufferAttribute(cote, 1));
    g.setAttribute('aD', new THREE.BufferAttribute(dd, 1));
    g.setAttribute('aCoul', new THREE.BufferAttribute(coul, 3));
    g.setAttribute('aBal', new THREE.BufferAttribute(bal, 4));
    g.setIndex(v > 65535 ? new THREE.Uint32BufferAttribute(index, 1) : index);
    this.geo = g;
    this.mesh.geometry = g;
  }
}

const VERTEX = /* glsl */ `
  attribute vec3 aTan;
  attribute float aCote;
  attribute float aD;
  attribute vec3 aCoul;
  attribute vec4 aBal;
  uniform float uPx;
  uniform float uDensite;
  varying float vX;
  varying float vD;
  varying vec3 vC;
  varying vec4 vBal;
  varying float vMpx;
  varying float vDemi;
  varying float vBrume;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vec3 t = normalize(mat3(modelMatrix) * aTan);
    vec3 vers = normalize(cameraPosition - w.xyz);
    vec3 cote = normalize(cross(t, vers));
    float dist = distance(cameraPosition, w.xyz);
    float mpx = uPx * dist;            // mètres par pixel à cette distance
    float demi = max(2.4, 9.0 * mpx);  // demi-largeur du ruban (m)
    w.xyz += cote * aCote * demi;
    vX = aCote * demi;
    vD = aD;
    vC = aCoul;
    vBal = aBal;
    vMpx = mpx;
    vDemi = demi;
    vBrume = exp(-dist * uDensite * 0.5);
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

const FRAGMENT = /* glsl */ `
  uniform float uTemps;
  uniform float uDernier;
  varying float vX;
  varying float vD;
  varying vec3 vC;
  varying vec4 vBal;
  varying float vMpx;
  varying float vDemi;
  varying float vBrume;

  // part allumée sur une période (de 0 à 1), adoucie selon la taille d'un pixel
  float creneau(float d, float periode, float a, float b, float lisse) {
    float x = fract(d / periode) * periode;
    float e = max(lisse, 0.05);
    return smoothstep(a - e, a + e, x) * (1.0 - smoothstep(b - e, b + e, x));
  }

  void main() {
    float tete = (uTemps - vBal.x) * vBal.y;
    if (vD > tete) discard;
    float motif = vBal.w;
    float px = max(vMpx, 1e-4);
    float lisse = fwidth(vD) * 0.75;

    // profil en travers : un cœur net (au moins ~1 px) et un halo
    float sc = max(0.2, 0.75 * px);
    if (motif < 0.5) sc *= 1.5;          // joie : épais
    if (motif > 5.5) sc *= 0.7;          // neutre : fin
    float x = vX;
    float coeur;
    if (motif > 4.5 && motif < 5.5) {    // dégoût : double trait
      float ec = max(0.65, 1.6 * px);
      coeur = exp(-pow((abs(x) - ec) / sc, 2.0));
    } else {
      coeur = exp(-pow(x / sc, 2.0));
    }
    float halo = exp(-pow(x / max(0.9, 2.2 * px), 2.0)) * 0.16 + exp(-pow(x / vDemi, 2.0) * 3.0) * 0.03;
    // compense l'élargissement de loin : l'énergie reste à peu près la même
    float k = inversesqrt(max(1.0, sc / 0.2));

    // clignotement (le motif) ; de loin, la moyenne du créneau
    float on = 1.0;
    float duty = 1.0;
    if (motif > 0.5 && motif < 1.5) { on = creneau(vD, 15.0, 0.0, 10.5, lisse); duty = 0.7; }
    else if (motif > 1.5 && motif < 2.5) { on = creneau(vD, 5.0, 0.0, 2.4, lisse); duty = 0.48; }
    else if (motif > 2.5 && motif < 3.5) {
      float x2 = fract(vD / 4.0) * 4.0 - 2.0;
      on = exp(-(x2 * x2) / max(0.12, lisse * lisse)); duty = 0.3;
    }
    else if (motif > 3.5 && motif < 4.5) { on = max(creneau(vD, 12.0, 0.0, 6.5, lisse), creneau(vD, 12.0, 8.6, 9.6, lisse)); duty = 0.62; }
    float loin = smoothstep(0.35, 1.2, lisse);
    on = mix(on, duty, loin);

    // âge : les plus récentes brillent, les anciennes restent comme une trace
    float age = uDernier - vBal.z;
    float vie = mix(1.0, 0.2, smoothstep(0.0, 24.0, age));
    // tête : la lumière qui avance, plus vive
    float pres = exp(-(tete - vD) / 14.0);
    float i = (coeur * 3.2 * k * on + halo * (0.5 + 0.5 * on)) * vie * (1.0 + 2.5 * pres);
    vec3 c = mix(vC, vec3(1.0), coeur * 0.35 * k) * i;
    gl_FragColor = vec4(c * vBrume, 1.0);
  }
`;

/** Têtes des balades en cours : une étoile à six branches (diaphragme fermé, f/16). */
export function construireEtoiles(max = 16) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(max * 3), 3));
  g.setAttribute('aCoul', new THREE.BufferAttribute(new Float32Array(max * 3), 3));
  g.setDrawRange(0, 0);
  const uniforms = { uTaille: { value: 120 }, uTemps: { value: 0 } };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec3 aCoul;
      uniform float uTaille;
      varying vec3 vC;
      void main() {
        vC = aCoul;
        vec4 mv = viewMatrix * modelMatrix * vec4(position, 1.0);
        gl_PointSize = uTaille;
        gl_Position = projectionMatrix * mv;
        gl_Position.z -= 0.002 * gl_Position.w; // passe un peu devant les murs qui la frôlent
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
        float scint = 0.85 + 0.15 * sin(uTemps * 17.0);
        vec3 c = mix(vC, vec3(1.0), 0.55) * (coeur + branches * 1.4 * scint);
        gl_FragColor = vec4(c * smoothstep(1.0, 0.7, r), 1.0);
      }`,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 20;
  return { points: pts, uniforms, max };
}
