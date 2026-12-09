// Le sol de nuit : une grille qui suit le relief, teintée par le plan (chaussées, eau, végétation),
// éclairée par les réverbères et par la lumière des balades. Chaussée un peu mouillée : elle renvoie
// davantage les lumières. L'eau de l'Orb et du canal reflète les berges en tremblant.
import * as THREE from 'three';
import { B, glsl } from './donnees';
import { altitude } from './relief';

export function construireSol(
  plan: THREE.Texture,
  lampes: THREE.Texture,
  traces: THREE.Texture,
) {
  const E = B * 1.9;
  const N = 300;
  const g = new THREE.PlaneGeometry(2 * E, 2 * E, N, N);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) p.setZ(i, altitude(p.getX(i), p.getY(i)) - 0.05);
  g.computeBoundingSphere();
  const uniforms = {
    uPlan: { value: plan },
    uLampes: { value: lampes },
    uTraces: { value: traces },
    uTemps: { value: 0 },
    uDensite: { value: 1 / 9000 },
    uBrume: { value: new THREE.Color('#141631') },
    uCentre: { value: new THREE.Vector2() },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec3 vP;
      varying float vDist;
      void main() {
        vP = position;
        vec4 m = modelMatrix * vec4(position, 1.0);
        vDist = distance(m.xyz, cameraPosition);
        gl_Position = projectionMatrix * viewMatrix * m;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uPlan;
      uniform sampler2D uLampes;
      uniform sampler2D uTraces;
      uniform float uTemps;
      uniform float uDensite;
      uniform vec3 uBrume;
      uniform vec2 uCentre;
      varying vec3 vP;
      varying float vDist;
      float h12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      float bruit(vec2 p) {
        vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h12(i), h12(i + vec2(1, 0)), f.x), mix(h12(i + vec2(0, 1)), h12(i + vec2(1, 1)), f.x), f.y);
      }
      void main() {
        vec2 uv = (vP.xy + ${B.toFixed(1)}) / ${(2 * B).toFixed(1)};
        float dedans = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
        vec3 pl = texture2D(uPlan, uv).rgb * dedans;
        vec3 lamp = texture2D(uLampes, uv).rgb * dedans;
        vec3 tr = texture2D(uTraces, uv).rgb * dedans;
        float pave = smoothstep(0.18, 0.42, pl.r);
        float asphalte = smoothstep(0.6, 0.9, pl.r);
        float eau = smoothstep(0.4, 0.6, pl.g) * (1.0 - asphalte);
        float vert = pl.b;

        // grain du sol : de loin presque uni
        float gr = bruit(vP.xy * 0.35) * 0.5 + bruit(vP.xy * 0.05) * 0.5;
        vec3 alb = mix(${glsl('#4B463E')}, ${glsl('#57524A')}, gr);
        alb = mix(alb, mix(${glsl('#26321F')}, ${glsl('#1D2819')}, gr), vert);
        alb = mix(alb, ${glsl('#625D57')}, pave);
        alb = mix(alb, ${glsl('#2E3036')}, asphalte);
        vec3 L = ${glsl('#1D2550', 0.55)} + ${glsl('#5A6EA8', 0.32)} * 0.62;
        L += lamp * 20.0;
        L += tr * 5.0;
        vec3 col = alb * L;
        // chaussée mouillée : un reflet des lumières, moucheté
        float moir = 0.55 + 0.45 * bruit(vP.xy * vec2(0.9, 0.9));
        col += (lamp * 0.9 + tr * 0.5) * asphalte * moir;

        // eau : reflets tremblés des berges, ciel sombre
        if (eau > 0.01) {
          float onde = bruit(vec2(vP.x * 0.09, vP.y * 0.09 + uTemps * 0.25)) * 0.6 + bruit(vP.xy * 0.4 + uTemps * 0.6) * 0.4;
          vec2 dec = vec2(onde - 0.5) * 0.004;
          vec3 refl = textureLod(uLampes, uv + dec, 2.5).rgb * 1.9 + textureLod(uTraces, uv + dec, 1.5).rgb * 1.2;
          vec3 ceau = ${glsl('#0A0F22', 0.9)} + refl * (0.35 + 0.9 * onde * onde);
          col = mix(col, ceau, eau);
        }
        float bord = 1.0 - smoothstep(1350.0, 2000.0, distance(vP.xy, uCentre));
        col *= mix(0.2, 1.0, bord);
        float f = 1.0 - exp(-vDist * uDensite);
        gl_FragColor = vec4(mix(col, uBrume, f), 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}

/** Têtes des réverbères : de petits points chauds, à 6,5 m, que le halo fait briller. */
export function construireTetes(
  lampes: { x: number; y: number; sorte: number; force: number }[],
  teintes: string[],
) {
  const pos = new Float32Array(lampes.length * 3);
  const coul = new Float32Array(lampes.length * 3);
  const cols = teintes.map((t) => new THREE.Color(t));
  lampes.forEach((l, i) => {
    pos.set([l.x, l.y, altitude(l.x, l.y) + (l.sorte === 2 ? 4.2 : 6.5)], 3 * i);
    const c = cols[l.sorte]!;
    coul.set([c.r * l.force, c.g * l.force, c.b * l.force], 3 * i);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aCoul', new THREE.BufferAttribute(coul, 3));
  const uniforms = {
    uEchelle: { value: 800 },
    uDensite: { value: 1 / 9000 },
    uCentre: { value: new THREE.Vector2() },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec3 aCoul;
      uniform float uEchelle;
      uniform float uDensite;
      uniform vec2 uCentre;
      varying vec3 vC;
      void main() {
        float bord = 1.0 - smoothstep(1350.0, 2000.0, distance(position.xy, uCentre));
        vec4 mv = viewMatrix * modelMatrix * vec4(position, 1.0);
        float d = -mv.z;
        float taille = uEchelle * 2.2 / d;
        // en dessous de 2 px on garde 2 px mais on baisse l'éclat (pas de grésillement)
        float k = clamp(taille / 2.0, 0.0, 1.0);
        gl_PointSize = max(taille, 2.0);
        vC = aCoul * (2.2 + 3.5 * k) * exp(-d * uDensite * 0.6) * bord * bord;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vC;
      void main() {
        vec2 q = gl_PointCoord - 0.5;
        float r = length(q) * 2.0;
        float a = exp(-r * r * 5.0);
        gl_FragColor = vec4(vC * a, 1.0);
      }`,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  return { points: pts, uniforms };
}
