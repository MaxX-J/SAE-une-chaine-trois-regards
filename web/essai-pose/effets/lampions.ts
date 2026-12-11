// Joie, deuxième moitié : des guirlandes de lampions tendues d'une façade à l'autre, au-dessus de la
// rue. De petits mâts les portent au ras des toits : accrochées plus bas, les façades les cachaient.
// Chaque fil connaît ses deux maisons : si l'une bouge, la guirlande suit.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Couche, Monde, SceneEnCours } from '../jeu';
import { hasard, lin } from '../donnees';
import { altitude } from '../relief';
import { ecartScene } from '../scenes';
import type { FaceAFace } from '../voirie';
import { GLSL_COMMUN, Semis } from './commun';

const PAPIERS = ['#F9C22E', '#F25F5C', '#FF8FB1', '#FFF3DC', '#F58A2C', '#2EC4B6'].map((c) =>
  lin(c),
);
const BRINS = 10;
/** Hauteur des mâts au-dessus du mur (m). */
const MAT = 2.6;

/** Un lampion de papier plissé, rayon 1 : le globe, ses deux cercles de bois, un pompon. Peu de
 *  faces (il y en a des centaines) : les normales lissées font la rondeur. */
function lampion() {
  const part = (g: THREE.BufferGeometry, quoi: number) => {
    const n = g.attributes.position!.count;
    g.setAttribute('aPart', new THREE.Float32BufferAttribute(new Float32Array(n).fill(quoi), 1));
    g.deleteAttribute('uv');
    return g;
  };
  const galbe = Array.from({ length: 6 }, (_, i) => {
    const a = -1.25 + (2.5 * i) / 5;
    return new THREE.Vector2(Math.cos(a), Math.sin(a) * 0.9);
  });
  const tour = (pts: THREE.Vector2[], n: number) =>
    new THREE.LatheGeometry(pts, n).rotateX(Math.PI / 2);
  const cercle = (z: number) =>
    new THREE.CylinderGeometry(0.36, 0.36, 0.16, 6).rotateX(Math.PI / 2).translate(0, 0, z);
  return mergeGeometries([
    part(tour(galbe, 10), 0),
    part(cercle(0.9), 1),
    part(cercle(-0.9), 1),
    part(
      new THREE.ConeGeometry(0.16, 0.7, 4, 1, true).rotateX(Math.PI / 2).translate(0, 0, -1.3),
      2,
    ),
  ]);
}

const GLSL_FIL = /* glsl */ `
  attribute vec4 aA;      // accroche et bâtiment
  attribute vec4 aB;
  // un fil un peu lâche, que le vent balance
  vec3 surFil(float t, float g) {
    vec3 a = surMaison(aA.w, aA.xyz);
    vec3 b = surMaison(aB.w, aB.xyz);
    vec3 p = mix(a, b, t);
    float L = length(b.xy - a.xy);
    if (L < 1.0) return p;   // un mât
    float c = 4.0 * t * (1.0 - t);
    p.z -= c * L * 0.12;
    p.xy += vec2(a.y - b.y, b.x - a.x) / L * c * 0.3 * sin(uJeuT * 0.8 + g * 30.0);
    return p;
  }
  float tendue() { return max(jeuDe(aA.w).w, jeuDe(aB.w).w); }
`;

export class Lampions implements Couche {
  private readonly fils = new Semis(
    { aA: 4, aB: 4, aT: 3 },
    {
      vertexShader: /* glsl */ `
        attribute vec3 aT;   // début, fin du brin, graine
        varying vec3 vCoul;
        ${GLSL_COMMUN}
        ${GLSL_FIL}
        void main() {
          if (tendue() < 0.05) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          vec3 p = (modelMatrix * vec4(surFil(aT.x, aT.z), 1.0)).xyz;
          vec3 q = (modelMatrix * vec4(surFil(aT.y, aT.z), 1.0)).xyz;
          vec3 m = mix(p, q, position.x);
          float d = distance(cameraPosition, m);
          m += normalize(cross(q - p, cameraPosition - m)) * (position.y - 0.5) * max(0.1, 1.2 * uPx * d);
          vec3 e = etats(quartierEn(aA.xy).x);
          vCoul = vec3(0.1, 0.07, 0.05) * (0.8 * e.x + 0.4 * e.y + 0.25 * e.z);
          gl_Position = projectionMatrix * viewMatrix * vec4(m, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vCoul;
        void main() { gl_FragColor = vec4(vCoul, 1.0); }`,
    },
  );
  private readonly globes = new Semis(
    { aA: 4, aB: 4, aT: 3, aCoul: 3 },
    {
      vertexShader: /* glsl */ `
        attribute float aPart;
        attribute vec3 aT;   // place sur le fil, rayon, graine
        attribute vec3 aCoul;
        varying vec3 vN;
        varying vec3 vQ;
        varying vec3 vVue;
        flat varying vec3 vCoul;
        flat varying vec4 vE;
        varying float vPart;
        ${GLSL_COMMUN}
        ${GLSL_FIL}
        void main() {
          float k = smoothstep(0.1, 0.5, tendue() * 1.2 - 0.3 * aT.z);
          if (k < 0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          vec3 p = surFil(aT.x, fract(aT.z * 7.0));
          vec3 m = (modelMatrix * vec4(p, 1.0)).xyz;
          float d = distance(cameraPosition, m);
          float r = max(aT.y, 3.2 * uPx * d) * k;
          // il pend sous le fil et se balance
          vec3 q = position * r;
          q.z -= 1.15 * r;
          float a = 0.12 * sin(uJeuT * 1.1 + aT.z * 40.0);
          q.yz = mat2(cos(a), sin(a), -sin(a), cos(a)) * q.yz;
          vQ = position;
          vN = normal;
          vPart = aPart;
          vCoul = aCoul;
          vE = vec4(etats(quartierEn(p.xy).x), ombreEn(p));
          vec4 w = modelMatrix * vec4(p + q, 1.0);
          vVue = transpose(mat3(modelMatrix)) * (cameraPosition - w.xyz);
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vN;
        varying vec3 vQ;
        varying vec3 vVue;
        flat varying vec3 vCoul;
        flat varying vec4 vE;
        varying float vPart;
        ${GLSL_COMMUN}
        void main() {
          vec3 n = normalize(vN);
          vec3 L = lumiereCiel(n, vE.xyz, vE.w);
          vec3 c;
          if (vPart < 0.5) {
            // papier plissé : des côtes horizontales ; la bougie éclaire surtout le milieu
            float z = vQ.z * 7.0;
            float pli = 1.0 - 0.22 * (1.0 - smoothstep(0.0, 0.25 + fwidth(z), abs(fract(z) - 0.5) * 2.0)) * (1.0 - smoothstep(0.3, 1.0, fwidth(z)));
            float coeur = pow(max(dot(n, normalize(vVue)), 0.0), 1.4) * (1.0 - 0.35 * abs(vQ.z));
            c = vCoul * pli * (L * 0.8 + (0.3 * vE.x + 1.2 * vE.y + 1.7 * vE.z) * (0.45 + 1.25 * coeur));
          } else c = (vPart < 1.5 ? vec3(0.09, 0.045, 0.02) : vCoul * 0.8) * (L + 0.4);
          gl_FragColor = vec4(c, 1.0);
        }`,
    },
    lampion(),
  );
  readonly objet = new THREE.Group();

  constructor() {
    this.objet.add(this.fils.mesh, this.globes.mesh);
  }

  poser(enCours: readonly SceneEnCours[], { bati, voirie }: Monde) {
    const fils: number[][] = [];
    const globes: number[][] = [];
    const tendues: [number, number][] = [];
    for (const { scene: s, maisons } of enCours) {
      if (s.emotion !== 'joie') continue;
      const dela = new Set(maisons);
      const R = Math.max(s.r, 34) + 6;
      const long = Math.hypot(s.bx - s.ax, s.by - s.ay) / 2;
      const points = voirie
        .echantillons((s.ax + s.bx) / 2, (s.ay + s.by) / 2, R + long, 6)
        .filter((p) => ecartScene(s, p.x, p.y) < R)
        .sort((p, q) => Math.hypot(p.x - s.x, p.y - s.y) - Math.hypot(q.x - s.x, q.y - s.y));
      let n = 0;
      for (const p of points) {
        if (n >= 34) break;
        if (tendues.some(([x, y]) => Math.hypot(p.x - x, p.y - y) < 7.5)) continue;
        const f: FaceAFace | null = voirie.enFace(p, 24);
        if (!f || (!dela.has(f.ba) && !dela.has(f.bb))) continue;
        const haut = (b: number) => bati.haut[b]! + MAT;
        const bas = Math.min(haut(f.ba), haut(f.bb));
        // assez haut pour passer dessous
        if (bas - altitude(p.x, p.y) < 5.5) continue;
        tendues.push([p.x, p.y]);
        n++;
        const bout = (q: [number, number], b: number) => [...q, Math.min(haut(b), bas + 3), b + 1];
        const [a, b] = [bout(f.a, f.ba), bout(f.b, f.bb)];
        const fil = [...a, ...b];
        const g = hasard(Math.round(p.x * 31 + p.y * 17));
        const graine = g();
        for (const [x, y, z, m] of [a, b] as [number, number, number, number][])
          fils.push([x, y, z - MAT - 0.4, m, x, y, z + 0.25, m, 0, 1, 0]);
        for (let i = 0; i < BRINS; i++) fils.push([...fil, i / BRINS, (i + 1) / BRINS, graine]);
        const large = Math.hypot(f.a[0] - f.b[0], f.a[1] - f.b[1]);
        const combien = Math.max(2, Math.round(large / 2.5));
        const debut = Math.floor(g() * PAPIERS.length);
        for (let i = 0; i < combien; i++) {
          const c = PAPIERS[(debut + i) % PAPIERS.length]!;
          // « fract(graine × 7) » redonne la même houle que le fil
          globes.push([
            ...fil,
            (i + 0.5) / combien,
            0.74 + 0.24 * g(),
            graine / 7 + Math.floor(g() * 7) / 7,
            ...c.toArray(),
          ]);
        }
      }
    }
    this.fils.poser(fils);
    this.globes.poser(globes);
  }
}
