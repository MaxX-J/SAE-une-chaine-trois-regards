// Ciel de nuit : bleu profond en haut, halo mauve de la ville à l'horizon, quelques étoiles.
import * as THREE from 'three';
import { glsl, versEstNord } from './donnees';
import { COUCHANT, SOLEIL, U_JOUR } from './jour';

const monde = (v: THREE.Vector3) => {
  const [e, n] = versEstNord(v.x, v.y);
  return new THREE.Vector3(e, n, v.z).normalize();
};

export function construireCiel() {
  const uniforms = {
    uTemps: { value: 0 },
    uNuitG: U_JOUR.uNuitG,
    uSoleilM: { value: monde(SOLEIL) },
    uCouchantM: { value: monde(COUCHANT) },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uNuitG;
      uniform vec3 uSoleilM;
      uniform vec3 uCouchantM;
      varying vec3 vDir;
      float h12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      void main() {
        float z = vDir.z;
        float j = 1.0 - smoothstep(0.0, 0.5, uNuitG);
        float u = smoothstep(0.5, 1.0, uNuitG);
        float cr = 1.0 - j - u;
        // nuit
        vec3 cn = mix(${glsl('#15162F')}, ${glsl('#080A18')}, smoothstep(0.0, 0.35, z));
        cn = mix(cn, ${glsl('#03040B')}, smoothstep(0.35, 0.95, z));
        cn += ${glsl('#3A2440', 0.55)} * exp(-max(z, 0.0) * 14.0);
        // jour : bleu en haut, blanc laiteux à l'horizon, halo autour du soleil
        vec3 cj = mix(${glsl('#D3DFEA')}, ${glsl('#5F92D2')}, smoothstep(0.0, 0.4, z));
        cj = mix(cj, ${glsl('#3C6DB8')}, smoothstep(0.4, 1.0, z));
        float s = max(dot(vDir, uSoleilM), 0.0);
        cj += ${glsl('#FFF1D8')} * (pow(s, 600.0) * 6.0 + pow(s, 12.0) * 0.35);
        // crépuscule : heure bleue, bande orange et rose au couchant
        float w = max(dot(normalize(vec3(vDir.xy, 0.0)), normalize(vec3(uCouchantM.xy, 0.0))), 0.0);
        vec3 cc = mix(${glsl('#3B3A78')}, ${glsl('#1A2458')}, smoothstep(0.0, 0.45, z));
        cc = mix(cc, ${glsl('#0D1438')}, smoothstep(0.45, 1.0, z));
        cc += (${glsl('#FF9A62')} * exp(-max(z, 0.0) * 18.0) * 1.1 + ${glsl('#C85C86')} * exp(-max(z, 0.0) * 6.0) * 0.45) * (0.25 + 0.75 * w * w);
        vec3 c = cj * j + cc * cr + cn * u;
        // étoiles, discrètes
        vec2 g = vec2(atan(vDir.y, vDir.x) * 260.0, z * 260.0);
        vec2 id = floor(g);
        vec2 f = fract(g) - 0.5;
        float etoile = step(0.9965, h12(id)) * exp(-dot(f, f) * 30.0) * smoothstep(0.08, 0.4, z);
        c += vec3(0.55, 0.6, 0.75) * etoile * (0.4 + 0.6 * h12(id + 7.0)) * (u + 0.3 * cr);
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1000, 32, 16), mat);
  mesh.frustumCulled = false;
  // au plus loin (p.xyww), et dessiné en dernier : seulement là où rien ne le cache
  mesh.renderOrder = 6;
  return { mesh, uniforms };
}

/** Étalonnage de pellicule après la conversion en sRGB : aberration, virage, vignette, grain. */
export const ETALON = {
  uniforms: {
    tDiffuse: { value: null },
    uTemps: { value: 0 },
    uTaille: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTemps;
    uniform vec2 uTaille;
    varying vec2 vUv;
    float h12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    void main() {
      vec2 c = vUv - 0.5;
      c.x *= uTaille.x / uTaille.y;
      float r2 = dot(c, c);
      vec2 dec = (vUv - 0.5) * r2 * 0.006;
      vec3 col;
      col.r = texture2D(tDiffuse, vUv - dec).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv + dec).b;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      // virage : ombres vers le bleu nuit, hautes lumières vers l'ambre
      col += (1.0 - smoothstep(0.0, 0.3, l)) * vec3(-0.004, 0.002, 0.016);
      col = mix(col, col * vec3(1.05, 1.0, 0.92), smoothstep(0.45, 1.0, l));
      // noirs de pellicule, un peu relevés
      col = col * 0.975 + vec3(0.008, 0.010, 0.020);
      // vignette (plus légère sur une image claire)
      col *= 1.0 - smoothstep(0.12, 0.62, r2) * mix(0.5, 0.25, smoothstep(0.25, 0.6, l));
      // grain
      float g = h12(floor(vUv * uTaille) + fract(uTemps * 7.13) * 431.0) - 0.5;
      col += g * 0.04 * (1.0 - 0.6 * l);
      gl_FragColor = vec4(col, 1.0);
    }`,
};
