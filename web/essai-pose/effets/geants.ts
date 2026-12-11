// Absurdité : l'objet incongru du message, grand comme un immeuble. Il a pris la place de quelques
// maisons, qui flottent autour de lui (jeu.ts). Le poisson, lui, nage en rond au-dessus des toits.
import * as THREE from 'three';
import type { Objet } from '../balades';
import type { Couche, Geant, Monde, SceneEnCours } from '../jeu';
import { glsl, hasard } from '../donnees';
import { TEMPS } from '../jour';
import { GLSL_COMMUN, U_COMMUNS } from './commun';
import { ECHELLE, MODELES } from './modeles';

function matiere() {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: U_COMMUNS,
    vertexShader: /* glsl */ `
      attribute vec3 aCoul;
      attribute vec2 aMat;
      varying vec3 vP;
      varying vec3 vN;
      varying vec3 vCoul;
      varying vec3 vCam;
      varying vec2 vMat;
      uniform mat4 uPose;      // place dans la ville (repère des données)
      ${GLSL_COMMUN}
      void main() {
        vec3 p = position;
        vec3 n = normal;
        if (aMat.y != 0.0) {
          // les ailes du poisson battent lentement, le bout plus que la base
          float a = aMat.y * (0.12 + 0.42 * sin(uJeuT * 1.8)) * smoothstep(0.1, 0.9, abs(p.y));
          mat2 r = mat2(cos(a), sin(a), -sin(a), cos(a));
          p.yz = r * p.yz;
          n.yz = r * n.yz;
        }
        vec4 q = uPose * vec4(p, 1.0);
        vP = q.xyz;
        vN = mat3(uPose) * n;
        vCoul = aCoul;
        vMat = aMat;
        vCam = (modelMatrix * vec4(cameraPosition, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * q;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vP;
      varying vec3 vN;
      varying vec3 vCoul;
      varying vec3 vCam;
      varying vec2 vMat;
      uniform float uSol;
      ${GLSL_COMMUN}
      void main() {
        vec3 vue = vP - vCam;
        float d = length(vue);
        vue /= d;
        vec3 n = normalize(vN);
        if (dot(n, vue) > 0.0) n = -n;
        vec3 e = etats(quartierEn(vP.xy).x);
        float o = e.x > 0.01 ? ombreEn(vP + n * 0.8) : 1.0;
        float h = vP.z - uSol;
        vec4 amb = ambianceEn(vP.xy);
        vec3 L = lumiereCiel(n, e, o) * (0.7 + 0.3 * smoothstep(0.0, 4.0, h));
        // le soir, des projecteurs à ses pieds : on le voit de loin
        float soir = e.y + e.z;
        L += vec3(1.0, 0.78, 0.5) * soir * (0.22 + 0.75 * exp(-max(h, 0.0) / 9.0)) * (0.65 + 0.35 * dot(n, normalize(vec3(vCam.xy - vP.xy, 1.0))));
        L += lueurFeu(amb.z, h);
        vec3 c = vCoul * L;
        // laque, émail, laiton : le ciel et les façades s'y reflètent
        vec3 r = reflect(vue, n);
        float f = vMat.x * (0.05 + 0.95 * pow(1.0 - max(dot(n, -vue), 0.0), 5.0));
        vec3 haut = ${glsl('#8FB4E6')} * e.x + ${glsl('#6A5A9C')} * 0.6 * e.y + ${glsl('#2B3670')} * 0.7 * e.z;
        vec3 horizon = ${glsl('#FFF1DC')} * 1.25 * e.x + ${glsl('#FF9E74')} * 0.8 * e.y + ${glsl('#FFB45C')} * 0.5 * e.z;
        vec3 bas = ${glsl('#8A7C6C')} * 0.6 * e.x + ${glsl('#5A4260')} * 0.4 * e.y + ${glsl('#3A2C30')} * 0.4 * e.z;
        vec3 env = mix(mix(horizon, haut, smoothstep(0.02, 0.5, r.z)), bas, smoothstep(0.02, -0.12, r.z));
        c += env * f * mix(0.75, 1.0, o);
        c += env * 0.07 * vMat.x * vMat.x;
        c += ${glsl('#FFF1D6')} * vMat.x * pow(max(dot(r, normalize(mix(LUNE, SOLEIL, e.x))), 0.0), 90.0) * (2.6 * e.x * o + 0.5 * e.y + 0.6 * e.z);
        if (amb.y > 0.004) c = brouillard(c, amb.y, vP.xy, h, e);
        c = mix(c, brume(), 1.0 - exp(-d * densite()));
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
}

interface Statue {
  g: Geant;
  vue: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  ombre: THREE.Mesh | null;
  pose: THREE.Matrix4;
  force: number;
}

/** Elle sort du sol en dépassant un peu sa taille, puis se pose. */
const rebond = (t: number) => {
  const u = t - 1;
  return 1 + 2.4 * u * u * u + 1.4 * u * u;
};

/** Le piano et la baignoire font face à la rue ; le taureau, trop étroit de face, montre son flanc. */
const TOURNE: Record<Objet, number> = {
  piano: 0,
  baignoire: 0,
  taureau: 1.2,
  'poisson-volant': 0,
};

export class Geants implements Couche {
  readonly objet = new THREE.Group();
  readonly ombre = new THREE.Group();
  private formes = new Map<Objet, THREE.BufferGeometry>();
  private statues = new Map<string, Statue>();
  private monde: Monde | null = null;
  private readonly base = matiere();
  private readonly noir = new THREE.MeshBasicMaterial({
    side: THREE.DoubleSide,
    colorWrite: false,
  });

  poser(_: readonly SceneEnCours[], monde: Monde) {
    this.monde = monde;
    const vus = new Set<string>();
    for (const g of monde.geants) {
      const cle = `${g.cle}:${g.objet}:${Math.round(g.x)},${Math.round(g.y)}`;
      vus.add(cle);
      if (this.statues.has(cle)) continue;
      let forme = this.formes.get(g.objet);
      if (!forme) this.formes.set(g.objet, (forme = MODELES[g.objet]()));
      const mat = this.base.clone();
      const pose = new THREE.Matrix4();
      // « clone » copie les uniformes : on remet ceux que toute la ville partage
      mat.uniforms = { ...U_COMMUNS, uPose: { value: pose }, uSol: { value: g.z } };
      const vue = new THREE.Mesh(forme, mat);
      vue.frustumCulled = false;
      this.objet.add(vue);
      let ombre: THREE.Mesh | null = null;
      if (g.objet !== 'poisson-volant') {
        ombre = new THREE.Mesh(forme, this.noir);
        ombre.matrixAutoUpdate = false;
        ombre.frustumCulled = false;
        this.ombre.add(ombre);
      }
      this.statues.set(cle, { g, vue, ombre, pose, force: -1 });
    }
    for (const [cle, s] of this.statues)
      if (!vus.has(cle)) {
        this.objet.remove(s.vue);
        s.vue.material.dispose();
        if (s.ombre) this.ombre.remove(s.ombre);
        this.statues.delete(cle);
      }
  }

  animer(): boolean {
    let bouge = false;
    for (const s of this.statues.values()) {
      const f = this.monde!.force(s.g.cle);
      const vole = s.g.objet === 'poisson-volant';
      if (f === s.force && !vole) continue;
      bouge ||= f !== s.force && !vole;
      s.force = f;
      const k = ECHELLE[s.g.objet] * Math.max(0.001, rebond(f));
      const [dx, dy] = s.g.vers;
      if (vole) {
        // une ronde de 30 m autour du lieu ; il penche dans le virage
        const r = hasard(Math.round(s.g.x * 13 + s.g.y));
        const a = r() * 6.28 + TEMPS.value * 0.16;
        const z = s.g.z + 46 + 4 * Math.sin(TEMPS.value * 0.5);
        s.pose
          .makeTranslation(s.g.x + 30 * Math.cos(a), s.g.y + 30 * Math.sin(a), z)
          .multiply(new THREE.Matrix4().makeRotationZ(a + Math.PI / 2))
          .multiply(new THREE.Matrix4().makeRotationX(-0.3))
          .multiply(new THREE.Matrix4().makeRotationY(0.08 * Math.sin(TEMPS.value * 0.9)));
      } else
        s.pose
          .makeTranslation(s.g.x, s.g.y, s.g.z - 0.1)
          .multiply(new THREE.Matrix4().makeRotationZ(Math.atan2(dy, dx) + TOURNE[s.g.objet]))
          // le piano est modélisé derrière son clavier : on ramène son milieu au centre
          .multiply(
            new THREE.Matrix4().makeTranslation(s.g.objet === 'piano' ? k * 0.95 : 0, 0, 0),
          );
      // la ville est dessinée en miroir (donnees.ts) : on retourne l'objet, pour que les graves du
      // piano restent à gauche du pianiste
      s.pose.scale(new THREE.Vector3(k, -k, k));
      s.vue.visible = f > 0.01;
      if (s.ombre) {
        s.ombre.visible = f > 0.01;
        s.ombre.matrix.copy(s.pose);
        s.ombre.matrixWorldNeedsUpdate = true;
      }
    }
    return bouge;
  }
}
