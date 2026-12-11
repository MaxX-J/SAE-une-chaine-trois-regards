// Le lieu : un grand faisceau de lumière descend du ciel sur l'endroit que le message raconte.
// Un seul est fort (la balade choisie, sinon la dernière), comme pour les chemins ; ceux de la
// traînée restent, très fins. Le faisceau s'allume quand la balade arrive au lieu.
import * as THREE from 'three';
import { FONDU, GLSL_COMMUN, U_COMMUNS } from './commun';

export interface Faisceau {
  id: string;
  x: number;
  y: number;
  z: number;
  couleur: THREE.Vector3;
  /** force voulue : 1 pour le tracé fort, moins pour la traînée */
  but: number;
  /** heure d'arrivée de la balade à ce lieu (s) */
  arrivee: number;
}

const MAX = 24;
const HAUTEUR = 430;

export class Faisceaux {
  readonly groupe = new THREE.Group();
  private liste = new Map<string, Faisceau & { vu: number }>();
  private readonly pos = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  private readonly coul = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
  private readonly geo: THREE.InstancedBufferGeometry;

  constructor() {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3),
    );
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aPos', this.pos);
    g.setAttribute('aCoul', this.coul);
    g.instanceCount = 0;
    this.geo = g;
    const colonne = new THREE.ShaderMaterial({
      ...FONDU,
      side: THREE.DoubleSide,
      uniforms: U_COMMUNS,
      vertexShader: /* glsl */ `
        attribute vec4 aPos;   // pied, force
        attribute vec3 aCoul;
        varying vec2 vUv;
        varying vec4 vCoul;
        varying vec3 vE;
        varying float vH;
        ${GLSL_COMMUN}
        void main() {
          vec3 m = (modelMatrix * vec4(aPos.xyz, 1.0)).xyz;
          float d = distance(cameraPosition, m);
          float fort = smoothstep(0.25, 1.0, aPos.w);
          // un peu plus large en haut ; de loin, toujours quelques pixels
          float r = max(mix(2.2, 6.5, fort), mix(2.0, 7.0, fort) * uPx * d) * mix(1.0, 1.7, position.y);
          vH = position.y * ${HAUTEUR.toFixed(1)} * mix(0.45, 1.0, fort);
          m += droiteEcran() * position.x * r * 2.2 + vec3(0.0, 0.0, vH - 2.0);
          vUv = vec2(position.x * 2.2, position.y);
          // de près, il s'affine et s'efface : on regarde ce qui se passe derrière lui
          vCoul = vec4(aCoul, aPos.w * mix(0.3, 1.0, smoothstep(110.0, 420.0, d)));
          vE = etats(quartierEn(aPos.xy).x);
          gl_Position = projectionMatrix * viewMatrix * vec4(m, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying vec4 vCoul;
        varying vec3 vE;
        varying float vH;
        ${GLSL_COMMUN}
        void main() {
          float x2 = vUv.x * vUv.x;
          float coeur = exp(-x2 * 5.0);
          float large = exp(-x2 * 1.1) - 0.005;
          // des poussières montent lentement dans la lumière
          float n = bruitJ(vec2(vUv.x * 2.4 + 7.0, vH * 0.035 - uJeuT * 0.35)) * 0.6
                  + bruitJ(vec2(vUv.x * 6.0, vH * 0.1 - uJeuT * 0.7)) * 0.4;
          // au bord, vUv.y dépasse 1 d'un rien : sans « max », la puissance d'un négatif donnait un
          // pixel invalide, que le halo étalait sur toute l'image (écran noir)
          float haut = pow(max(0.0, 1.0 - vUv.y), 1.35) * smoothstep(0.0, 0.015, vUv.y);
          float k = vCoul.a * haut * mix(0.82, 1.15, n);
          vec3 blanc = vec3(1.0, 0.97, 0.9);
          // le jour il faut de la matière pour être vu ; la nuit, la lumière suffit
          float jour = vE.x;
          vec3 c = mix(vCoul.rgb, blanc, 0.12 + 0.6 * coeur);
          float a = k * (0.5 * large + 0.42 * coeur) * mix(0.35, 1.0, jour);
          vec3 l = c * k * (large * mix(0.42, 0.85, jour) + coeur * mix(0.5, 1.05, jour));
          gl_FragColor = vec4(l, min(a, 0.9));
        }`,
    });
    // la flaque de lumière à son pied, sur les toits comme dans la rue
    const flaque = new THREE.ShaderMaterial({
      ...FONDU,
      depthTest: false,
      side: THREE.DoubleSide,
      uniforms: U_COMMUNS,
      vertexShader: /* glsl */ `
        attribute vec4 aPos;
        attribute vec3 aCoul;
        varying vec2 vUv;
        varying vec4 vCoul;
        ${GLSL_COMMUN}
        void main() {
          float fort = smoothstep(0.25, 1.0, aPos.w);
          vec3 p = aPos.xyz + vec3(vec2(position.x, position.y * 2.0 - 1.0) * mix(10.0, 34.0, fort), 6.0);
          vUv = vec2(position.x, position.y * 2.0 - 1.0);
          vCoul = vec4(mix(aCoul, vec3(1.0, 0.96, 0.88), 0.5), aPos.w * mix(0.4, 0.34, etats(quartierEn(aPos.xy).x).x));
          gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying vec4 vCoul;
        void main() {
          float r = length(vUv);
          float k = vCoul.a * pow(max(0.0, 1.0 - r), 1.8);
          gl_FragColor = vec4(vCoul.rgb * k, k * 0.25);
        }`,
    });
    [flaque, colonne].forEach((mat, i) => {
      const m = new THREE.Mesh(g, mat);
      m.frustumCulled = false;
      m.renderOrder = i ? 21 : 9;
      this.groupe.add(m);
    });
  }

  montrer(liste: readonly Faisceau[]) {
    const vus = new Set(liste.map((f) => f.id));
    for (const f of this.liste.values()) if (!vus.has(f.id)) f.but = 0;
    for (const f of liste) this.liste.set(f.id, { ...f, vu: this.liste.get(f.id)?.vu ?? 0 });
  }

  animer(t: number, dt: number, vite: boolean) {
    let n = 0;
    for (const [id, f] of this.liste) {
      const but = t >= f.arrivee ? f.but : 0;
      f.vu = vite ? but : f.vu + (but - f.vu) * (1 - Math.exp(-dt * 2.2));
      if (!f.but && f.vu < 0.004) this.liste.delete(id);
      if (f.vu < 0.004 || n >= MAX) continue;
      this.pos.setXYZW(n, f.x, f.y, f.z, f.vu);
      this.coul.setXYZ(n, f.couleur.x, f.couleur.y, f.couleur.z);
      n++;
    }
    this.geo.instanceCount = n;
    this.groupe.visible = n > 0;
    this.pos.needsUpdate = this.coul.needsUpdate = true;
  }
}
