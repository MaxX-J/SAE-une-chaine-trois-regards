// Colère : les toits en feu. Chaque flamme est un rectangle tourné vers la caméra ; son dessin est
// calculé dans le shader (un bruit qui monte, plus chaud au cœur). La lumière reste stable : les
// langues bougent, l'éclat ne clignote pas.
import * as THREE from 'three';
import type { Couche, Monde, SceneEnCours } from '../jeu';
import { hasard } from '../donnees';
import { FONDU, GLSL_COMMUN, semer, Semis } from './commun';

export class Flammes implements Couche {
  private readonly semis = new Semis(
    { aPos: 3, aVar: 4 },
    {
      ...FONDU,
      vertexShader: /* glsl */ `
        attribute vec3 aPos;
        attribute vec4 aVar;   // bâtiment, hauteur (m), graine, largeur
        varying vec2 vUv;
        varying float vG;
        varying float vFeu;
        varying float vJour;
        ${GLSL_COMMUN}
        void main() {
          vFeu = jeuDe(aVar.x).z;
          if (vFeu < 0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          vec3 p = surMaison(aVar.x, aPos - vec3(0.0, 0.0, 0.8));
          vec3 m = (modelMatrix * vec4(p, 1.0)).xyz;
          float d = distance(cameraPosition, m);
          // elle respire lentement ; de loin, jamais plus petite que quelques pixels
          float h = aVar.y * smoothstep(0.0, 0.8, vFeu) * (0.92 + 0.08 * sin(uJeuT * 1.4 + aVar.z * 30.0));
          h = max(h, 9.0 * uPx * d * vFeu);
          vec3 haut = normalize(vec3(0.0, 0.0, 1.0) + 0.45 * hautEcran());
          vec2 q = vec2(position.x - 0.5, position.y);
          m += droiteEcran() * q.x * h * aVar.w + haut * q.y * h;
          // un peu en avant, pour ne pas entrer dans le toit
          m += normalize(cameraPosition - m) * 1.5;
          vUv = vec2(position.x * 2.0 - 1.0, position.y);
          vG = aVar.z * 91.0;
          vJour = 1.0 - smoothstep(0.1, 0.6, quartierEn(p.xy).x);
          gl_Position = projectionMatrix * viewMatrix * vec4(m, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying float vG;
        varying float vFeu;
        varying float vJour;
        ${GLSL_COMMUN}
        void main() {
          float t = uJeuT * 1.15;
          float y = vUv.y;
          float x = vUv.x + (bruitJ(vec2(vG, y * 2.2 - t * 1.5)) - 0.5) * 1.3 * y;
          // le bruit est étiré vers le haut et tordu par lui-même : des langues, pas des boules
          float w = bruitJ(vec2(x * 1.7 + vG, y * 1.5 - t * 1.3));
          float n = bruitJ(vec2(x * 2.6 + vG + 1.4 * w, y * 1.9 - t * 1.9)) * 0.55
                  + bruitJ(vec2(x * 6.5 - vG, y * 3.6 - t * 3.0 + w)) * 0.3
                  + bruitJ(vec2(x * 13.0 + vG, y * 7.0 - t * 4.2)) * 0.15;
          // large en bas, effilée en haut, mangée par le bruit ; les pointes se détachent
          float bord = 1.0 - abs(x) / (0.12 + 0.86 * (1.0 - y));
          float f = bord * 0.75 + (n - 0.56) * (1.1 + 2.3 * y) - 0.3 * y * y;
          f *= smoothstep(0.0, 0.22, y + 0.1 * w) * (1.0 - smoothstep(0.86, 1.0, y));
          if (f <= 0.01) discard;
          float a = smoothstep(0.0, 0.22, f);
          vec3 c = mix(vec3(0.5, 0.022, 0.004), vec3(1.05, 0.13, 0.008), smoothstep(0.02, 0.26, f));
          c = mix(c, vec3(1.7, 0.5, 0.03), smoothstep(0.2, 0.52, f));
          c = mix(c, vec3(2.1, 1.15, 0.2), smoothstep(0.5, 0.8, f) * (1.0 - 0.5 * y));
          // au soleil, il faut plus de matière et plus d'éclat pour être vue
          gl_FragColor = vec4(c * a, a * mix(0.6, 0.95, vJour)) * min(1.0, 1.4 * vFeu);
        }`,
    },
  );
  readonly objet: THREE.Object3D = this.semis.mesh;

  constructor() {
    this.semis.mesh.renderOrder = 6;
  }

  poser(enCours: readonly SceneEnCours[], monde: Monde) {
    const lignes: number[][] = [];
    for (const { scene, maisons } of enCours) {
      if (scene.emotion !== 'colere') continue;
      for (const b of maisons) {
        const aire = monde.bati.aire[b]!;
        const r = hasard(b * 7 + 1);
        const n = Math.round(Math.min(11, Math.max(3, aire / 20)));
        for (const p of semer(monde.toit(b), n, b * 3 + 5))
          lignes.push([...p, b + 1, 5 + 6.5 * r() ** 1.5, r(), 0.5 + 0.25 * r()]);
      }
    }
    this.semis.poser(lignes);
  }
}
