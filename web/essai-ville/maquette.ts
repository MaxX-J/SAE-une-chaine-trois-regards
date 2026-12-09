// Prototype de direction « la maquette » (09/12, demande de Rahim : refonte visuelle avancée).
// La ville devient un objet photographié : posée sur un socle, sur le fond nuit de la bible,
// vue à travers un objectif de photo de maquette (bascule : net au centre, flou en haut et en bas),
// avec un étalonnage léger dans la palette, un halo sur les lumières et un grain de pellicule.
// ?da=carte rend l'essai sans ce traitement.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { hex } from './couleurs';

export const MAQUETTE = new URLSearchParams(location.search).get('da') !== 'carte';

const v3 = (c: string) => `vec3(${hex(c).map((x) => x.toFixed(4)).join(', ')})`;

/** Flou de bascule (tilt-shift) : une passe horizontale puis une verticale. */
const BASCULE = {
  uniforms: {
    tDiffuse: { value: null },
    uDir: { value: new THREE.Vector2(1, 0) },
    uTaille: { value: new THREE.Vector2(1, 1) },
    uRayon: { value: 6 },
    uNet: { value: 0.16 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uDir;
    uniform vec2 uTaille;
    uniform float uRayon;
    uniform float uNet;
    varying vec2 vUv;
    void main() {
      // bande nette un peu sous le centre (là où l'œil se pose), flou qui monte vers les bords
      float d = abs(vUv.y - 0.46);
      float r = uRayon * smoothstep(uNet, uNet + 0.32, d);
      if (r < 0.3) { gl_FragColor = texture2D(tDiffuse, vUv); return; }
      vec4 s = vec4(0.0);
      float t = 0.0;
      for (int i = -6; i <= 6; i++) {
        float k = float(i) / 6.0;
        float w = exp(-k * k * 2.2);
        s += texture2D(tDiffuse, vUv + uDir * k * r / uTaille) * w;
        t += w;
      }
      gl_FragColor = s / t;
    }`,
};

/** Étalonnage dans la palette, vignette et grain. */
const ETALON = {
  uniforms: {
    tDiffuse: { value: null },
    uTemps: { value: 0 },
    uNuit: { value: 0 },
    uTaille: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: BASCULE.vertexShader,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTemps;
    uniform float uNuit;
    uniform vec2 uTaille;
    varying vec2 vUv;
    float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.299, 0.587, 0.114));
      // ombres vers l'encre-nuit, hautes lumières vers le halo : deux teintes de la palette
      vec3 ombre = ${v3('#1C2140')};
      vec3 lumiere = ${v3('#FFCF86')};
      c = mix(c, c * mix(vec3(1.0), ombre * 2.2, 0.35), (1.0 - smoothstep(0.0, 0.55, l)) * 0.55);
      c = mix(c, c * mix(vec3(1.0), lumiere * 1.12, 0.5), smoothstep(0.45, 1.0, l) * mix(0.12, 0.35, uNuit));
      // le jour : soleil de fin d'après-midi, un peu plus de couleur et une lumière dorée
      float jour = 1.0 - uNuit;
      float mx = max(c.r, max(c.g, c.b));
      float sat = (mx - min(c.r, min(c.g, c.b))) / max(mx, 1e-4);
      // « vibrance » : on ravive les teintes sourdes (sol, murs), pas les tuiles déjà vives
      c = mix(vec3(dot(c, vec3(0.299, 0.587, 0.114))), c, 1.0 + 0.22 * jour * (1.0 - sat));
      c *= mix(vec3(1.0), vec3(1.02, 1.0, 0.96), jour);
      // un peu de contraste en S, comme un tirage
      c = clamp(c, 0.0, 1.0);
      c = mix(c, c * c * (3.0 - 2.0 * c), 0.35);
      // vignette ovale, plus marquée la nuit
      vec2 q = (vUv - 0.5) * vec2(uTaille.x / uTaille.y, 1.0);
      float vig = smoothstep(0.35, 1.05, length(q));
      // vignette : terre chaude le jour, encre-nuit la nuit
      c = mix(c, mix(${v3('#7A5840')}, ombre * 0.6, uNuit), vig * mix(0.2, 0.62, uNuit));
      // grain de pellicule, très fin
      float g = h(vUv * uTaille + fract(uTemps) * 97.0) - 0.5;
      c += g * mix(0.025, 0.035, uNuit);
      gl_FragColor = vec4(c, 1.0);
    }`,
};

export interface Maquette {
  rendre(scene: THREE.Scene, camera: THREE.Camera): void;
  cadrer(w: number, h: number, dpr: number, zoom: number, nuit: number): void;
}

export function creerMaquette(renderer: THREE.WebGLRenderer): Maquette {
  const cible = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    samples: 4,
    stencilBuffer: true,
    depthBuffer: true,
  });
  const composer = new EffectComposer(renderer, cible);
  const rendu = new RenderPass(new THREE.Scene(), new THREE.Camera());
  composer.addPass(rendu);
  // halo : seules les vraies lumières (fenêtres, lampadaires, tête de la chaîne) débordent
  const halo = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.35, 0.55, 0.8);
  composer.addPass(halo);
  const h = new ShaderPass(BASCULE);
  const v = new ShaderPass(BASCULE);
  v.uniforms.uDir!.value = new THREE.Vector2(0, 1);
  composer.addPass(h);
  composer.addPass(v);
  const etalon = new ShaderPass(ETALON);
  composer.addPass(etalon);
  const t0 = performance.now();
  return {
    rendre(scene, camera) {
      rendu.scene = scene;
      rendu.camera = camera;
      etalon.uniforms.uTemps!.value = (performance.now() - t0) / 1000;
      composer.render();
    },
    cadrer(w, hh, dpr, zoom, nuit) {
      composer.setPixelRatio(dpr);
      composer.setSize(w, hh);
      const T = new THREE.Vector2(w * dpr, hh * dpr);
      for (const p of [h, v, etalon]) (p.uniforms.uTaille!.value as THREE.Vector2).copy(T);
      // la bascule se voit surtout de loin : c'est elle qui fait « maquette » ; au zoom lieu, presque nette
      const r = 7 * dpr * THREE.MathUtils.clamp(1.25 - zoom, 0.25, 1);
      h.uniforms.uRayon!.value = v.uniforms.uRayon!.value = r;
      halo.strength = (0.03 + 0.55 * nuit * nuit) * THREE.MathUtils.clamp(1.2 - zoom, 0.35, 1);
      halo.radius = 0.3 + 0.15 * nuit;
      halo.threshold = 0.97 - 0.3 * nuit;
      etalon.uniforms.uNuit!.value = nuit;
    },
  };
}

import { iso } from './geo';

/** Cadre du secteur (meta.json, cadre_secteur) : ouest, sud, est, nord. */
const CADRE = [3.196, 43.328, 3.234, 43.354] as const;

/** Les quatre coins du secteur dans le repère des SVG : sud-ouest, sud-est, nord-est, nord-ouest. */
export function coinsSecteur(): number[][] {
  const [o, s, e, n] = CADRE;
  return [iso(o, s), iso(e, s), iso(e, n), iso(o, n)].map(([x, y]) => [x, y]);
}

/**
 * Le socle : la tranche sud du secteur, seule face vue par la caméra, en coupe de terrain
 * (terre, roche, puis la nuit). La ville devient un objet posé, comme la maquette de Rome du moodboard.
 */
export function construireSocle(coins: number[][]) {
  const P = 60; // profondeur du socle (m)
  const couches: [number, string][] = [
    [0, '#9A7556'],
    [0.05, '#7A5840'],
    [0.3, '#4E3D3C'],
    [1, '#1C2140'],
  ];
  const [so, se] = coins as [[number, number], [number, number]];
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  for (let k = 0; k < couches.length - 1; k++) {
    const [z0, c0] = couches[k]!;
    const [z1, c1] = couches[k + 1]!;
    const base = pos.length / 3;
    pos.push(so[0], so[1], -z0 * P, se[0], se[1], -z0 * P, se[0], se[1], -z1 * P, so[0], so[1], -z1 * P);
    col.push(...hex(c0), ...hex(c0), ...hex(c1), ...hex(c1));
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  const m = new THREE.Mesh(
    g,
    new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }),
  );
  m.renderOrder = 1;
  m.frustumCulled = false;
  return m;
}
