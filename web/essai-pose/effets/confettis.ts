// Surprise : à chaque maison qui saute, une gerbe de confettis part de son toit et retombe dans la
// rue. Le départ suit exactement celui du saut (même temps, même rang : joue.ts).
import * as THREE from 'three';
import type { Couche, Monde, SceneEnCours } from '../jeu';
import { hasard, lin } from '../donnees';
import { altitude } from '../relief';
import { TOUR } from '../scenes';
import { GLSL_COMMUN, semer, Semis } from './commun';

/** Les couleurs de la palette du projet, sans le gris du neutre. */
const PAPIERS = ['#F9C22E', '#F25F5C', '#FFFFFF', '#2EC4B6', '#FF8FB1', '#7B4FC9', '#4D96FF'].map(
  (c) => lin(c),
);

export class Confettis implements Couche {
  private readonly semis = new Semis(
    { aPos: 3, aVit: 4, aVar: 3, aCoul: 3 },
    {
      vertexShader: /* glsl */ `
        attribute vec3 aPos;
        attribute vec4 aVit;   // vitesse de départ (m/s), graine
        attribute vec3 aVar;   // bâtiment, altitude du sol, taille
        attribute vec3 aCoul;
        varying vec3 vCoul;
        ${GLSL_COMMUN}
        const float G = 9.0;
        void main() {
          Corps k = corpsDe(aVar.x);
          float t = mod(uJeuT - k.c.x, ${TOUR.toFixed(1)}) - 0.42 - 0.12 * aVit.w;
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          if (k.b.z < 0.02 || t < 0.0) return;
          // freiné par l'air : il monte vite puis plane en se balançant
          vec3 p = aPos + vec3(0.0, 0.0, k.e.x * 3.0);
          float f = (1.0 - exp(-1.5 * t)) / 1.5;
          p += aVit.xyz * f;
          p.z -= G * (t / 1.5 - f / 1.5);
          float g = aVit.w * 40.0;
          p.xy += 0.5 * vec2(sin(t * 2.6 + g), cos(t * 2.1 + g * 1.7)) * min(t, 1.5);
          float sol = aVar.y + 0.12 + 0.1 * fract(g);
          bool pose = p.z < sol;
          p.z = max(p.z, sol);
          vec3 m = (modelMatrix * vec4(p, 1.0)).xyz;
          float d = distance(cameraPosition, m);
          // il naît, vit, puis s'efface avant le tour suivant
          float vie = smoothstep(0.0, 0.12, t) * (1.0 - smoothstep(6.4, 7.2, t)) * min(1.0, 2.0 * k.b.z);
          float r = max(aVar.z, 2.4 * uPx * d) * vie;
          float a = pose ? 0.0 : t * (3.0 + 3.0 * fract(g * 1.3)) + g;
          vec3 u = vec3(cos(g), sin(g), 0.0);
          vec3 w = vec3(-sin(g) * cos(a), cos(g) * cos(a), sin(a));
          vec2 q = position.xy - 0.5;
          m += mat3(modelMatrix) * (u * q.x * 1.5 + w * q.y) * r;
          vec3 e = etats(quartierEn(p.xy).x);
          // une face au soleil, l'autre moins : il scintille doucement en tournant
          float l = 0.62 + 0.38 * abs(sin(a));
          vCoul = aCoul * l * (1.25 * e.x + 0.62 * e.y + 0.5 * e.z);
          gl_Position = projectionMatrix * viewMatrix * vec4(m, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vCoul;
        void main() { gl_FragColor = vec4(vCoul, 1.0); }`,
    },
  );
  readonly objet: THREE.Object3D = this.semis.mesh;

  poser(enCours: readonly SceneEnCours[], monde: Monde) {
    const lignes: number[][] = [];
    for (const { scene, maisons } of enCours) {
      if (scene.emotion !== 'surprise') continue;
      const n = maisons.length < 4 ? 220 : maisons.length < 16 ? 130 : 90;
      for (const b of maisons) {
        const r = hasard(b * 13 + 7);
        for (const p of semer(monde.toit(b), n, b * 5 + 1)) {
          const a = r() * Math.PI * 2;
          const v = 4 + 11 * Math.sqrt(r());
          const [vx, vy] = [Math.cos(a) * v, Math.sin(a) * v];
          const c = PAPIERS[Math.floor(r() * PAPIERS.length)]!;
          lignes.push([
            ...[p[0], p[1], p[2] + 0.5],
            ...[vx, vy, 17 + 15 * r(), r()],
            // le sol là où il retombera, à peu près
            ...[b + 1, altitude(p[0] + vx / 1.5, p[1] + vy / 1.5), 0.75 + 0.6 * r()],
            ...c.toArray(),
          ]);
        }
      }
    }
    this.semis.poser(lignes);
  }
}
