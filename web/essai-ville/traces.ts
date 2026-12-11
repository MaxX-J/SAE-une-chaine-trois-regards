// Les balades et les rues qu'elles colorent (palette.md, « Le tracé » et « Beaucoup de balades »).
// - Tracé : ruban de largeur fixe à l'écran, joints en onglet, motif de l'émotion dessiné par le
//   shader (distance signée), liseré encre de jour et au crépuscule, halo pour la plus récente.
//   Deux passes : nette là où il est visible, à 30 % là où un bâtiment ou un arbre le cache.
// - Rues : chaque rue empruntée prend l'émotion de son dernier passage, et brille un peu plus à
//   chaque passage, en se tassant. Posées au sol, cachées par les bâtiments.
import * as THREE from 'three';
import { EMOTIONS, EMOTION, TRACE_NUIT, ENCRE, hex, type Emotion } from './couleurs';
import { MAX_QUARTIERS, quartierDe, type Quartier } from './quartiers';
import { projeterSvg } from './projection';
import { MAQUETTE, PROPRE, ZOOM_QUARTIER } from './propre';

const glslTab = (cs: string[]) =>
  cs
    .map(
      (c) =>
        `vec3(${hex(c)
          .map((x) => x.toFixed(4))
          .join(', ')})`,
    )
    .join(', ');
const JOUR = glslTab(EMOTIONS.map((e) => EMOTION[e]));
const NUIT = glslTab(EMOTIONS.map((e) => TRACE_NUIT[e]));
const ENC = glslTab([ENCRE]);

export interface Trace {
  pts: [number, number][];
  emotion: Emotion;
  etapes: [number, number][];
  /** Tracé sans le zigzag de la tension (essai propre : c'est lui qu'on voit de loin). */
  lisse?: [number, number][];
}

const VERTEX = /* glsl */ `
attribute vec3 aPrec;
attribute vec3 aSuiv;
attribute vec4 aInfo; // côté (±1), distance le long (px de SVG), émotion, âge (0 = la plus récente)
attribute float aQ;
attribute float aVar; // 0 seul tracé, 1 zigzag (vu du quartier au lieu), 2 lisse (vu de loin)
uniform vec2 uRes;
uniform float uDpr;
uniform float uZoom;
uniform float uLum[${MAX_QUARTIERS}];
varying vec2 vUV;
flat varying float vEmo;
flat varying float vAge;
varying float vNuit;
varying float vW;
varying float vDemi;
vec2 ecran(vec3 p) {
  vec4 c = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  return c.xy * uRes * 0.5;
}
void main() {
  bool zz = uZoom >= ${ZOOM_QUARTIER.toFixed(2)};
  if ((aVar > 0.5 && aVar < 1.5 && !zz) || (aVar > 1.5 && zz)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float emo = aInfo.z;
  float age = aInfo.w;
  float recent = step(age, 0.001);
  // demi-largeur du trait (px CSS) : joie épaisse, neutre fine, la plus récente plus forte
  float w = (emo < 0.5 ? 3.2 : (emo > 5.5 ? 1.7 : 2.5)) * mix(0.75, 1.0, recent) * (1.0 + 0.45 * recent);
  w *= clamp(0.75 + uZoom * 0.5, 0.75, 1.5);
  ${PROPRE ? 'w *= mix(0.7, 1.0, recent);' : ''}
  float demi = w + ${PROPRE ? '(0.9 + 1.3 * recent)' : '2.2'} + recent * 7.0; // + liseré + bord adouci (+ halo)
  vec2 c = ecran(position);
  vec2 a = ecran(aPrec);
  vec2 b = ecran(aSuiv);
  vec2 d1 = c - a;
  vec2 d2 = b - c;
  if (dot(d1, d1) < 1e-6) d1 = d2;
  if (dot(d2, d2) < 1e-6) d2 = d1;
  d1 = normalize(d1);
  d2 = normalize(d2);
  vec2 t = normalize(d1 + d2 + vec2(1e-6, 0.0));
  vec2 m = vec2(-t.y, t.x);
  vec2 n = vec2(-d1.y, d1.x);
  float l = demi * uDpr / max(dot(m, n), 0.4);
  vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  clip.xy += m * l * aInfo.x / (uRes * 0.5);
  gl_Position = clip;
  vUV = vec2(aInfo.y * uZoom, aInfo.x * demi);
  vEmo = emo;
  vAge = age;
  vW = w;
  vDemi = demi;
  vNuit = smoothstep(0.55, 0.95, uLum[int(aQ + 0.5)]);
}`;

const FRAGMENT = /* glsl */ `
precision highp float;
uniform float uCache;
varying vec2 vUV;
flat varying float vEmo;
flat varying float vAge;
varying float vNuit;
varying float vW;
varying float vDemi;
const vec3 JOUR[7] = vec3[7](${JOUR});
const vec3 NUIT[7] = vec3[7](${NUIT});
const vec3 ENCRE = ${ENC};
float tiret(float u, float v, float P, float L, float w) {
  float m = mod(u, P) - L * 0.5;
  float a = max(abs(m) - max(L * 0.5 - w, 0.0), 0.0);
  return length(vec2(a, v)) - w;
}
void main() {
  float u = vUV.x;
  float v = vUV.y;
  float w = vW;
  int e = int(vEmo + 0.5);
  float d;
  if (e == 1) d = tiret(u, v, 10.0 * w, 6.5 * w, w);            // tristesse : longs tirets
  else if (e == 2) d = tiret(u, v, 5.0 * w, 2.6 * w, w);        // colère : tirets courts
  else if (e == 3) d = tiret(u, v, 3.4 * w, 2.0 * w, w);        // peur : points
  else if (e == 4) d = min(tiret(u, v, 11.0 * w, 5.5 * w, w), tiret(u - 7.6 * w, v, 11.0 * w, 2.0 * w, w)); // surprise
  else if (e == 5) d = abs(abs(v) - 0.62 * w) - 0.42 * w;       // dégoût : double trait
  else d = abs(v) - w;                                          // joie, neutre : plein
  vec3 col = mix(JOUR[e], NUIT[e], vNuit);
  float plein = 1.0 - smoothstep(-0.6, 0.6, d);
  float recent = step(vAge, 0.001);
  // essai propre : seule la tête de la chaîne garde son liseré d'encre
  float lisere = (1.0 - vNuit) * (1.0 - smoothstep(1.2, 2.2, d)) * ${PROPRE ? 'recent' : '1.0'};
  float halo = recent * (1.0 - uCache) * (1.0 - smoothstep(0.0, vDemi - w, abs(v) - w)) * mix(0.28, 0.45, vNuit);
  float fane = ${PROPRE ? 'recent > 0.5 ? 1.0 : mix(0.9, 0.4, vAge)' : 'mix(1.0, 0.45, vAge)'};
  float a = max(plein, lisere) * fane;
  vec3 rgb = mix(ENCRE, col, plein);
  float aTot = a + halo * (1.0 - a);
  if (aTot < 0.01) discard;
  rgb = (rgb * a + col * halo * (1.0 - a)) / aTot;
  gl_FragColor = vec4(rgb, aTot * mix(1.0, 0.3, uCache));
}`;

/** Étapes et arrivée de la balade la plus récente : épingles rondes, en px fixes. */
const VERTEX_EPINGLE = /* glsl */ `
attribute vec2 aCoin;
attribute vec3 aCentre;
attribute vec2 aType; // rayon (px), arrivée (1) ou étape (0)
uniform vec2 uRes;
uniform float uDpr;
varying vec2 vP;
flat varying vec2 vType;
void main() {
  vec4 clip = projectionMatrix * modelViewMatrix * vec4(aCentre, 1.0);
  float r = aType.x + 2.0;
  clip.xy += aCoin * r * uDpr / (uRes * 0.5);
  gl_Position = clip;
  vP = aCoin * r;
  vType = aType;
}`;
const FRAGMENT_EPINGLE = /* glsl */ `
precision highp float;
uniform vec3 uCouleur;
uniform float uNuit;
varying vec2 vP;
flat varying vec2 vType;
const vec3 ENCRE = ${ENC};
void main() {
  float d = length(vP) - vType.x;
  float dedans = 1.0 - smoothstep(-0.6, 0.6, d);
  float anneau = 1.0 - smoothstep(-0.6, 0.6, d + 2.0);
  vec3 fond = vType.y > 0.5 ? uCouleur : vec3(1.0, 0.985, 0.95);
  vec3 bord = uNuit > 0.5 ? uCouleur : ENCRE;
  if (vType.y < 0.5 && uNuit > 0.5) fond = ENCRE;
  vec3 rgb = mix(bord, fond, anneau);
  if (dedans < 0.01) discard;
  gl_FragColor = vec4(rgb, dedans);
}`;

/** Hauteur du sol (les ponts) : réglée par main.ts une fois les ponts construits. */
export type Altitude = (x: number, y: number) => number;

/** Points d'un tracé, avec des points ajoutés tous les 4 m là où il passe sur un pont. */
function densifier(pts: [number, number][], altitude: Altitude): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let i = 0; i < pts.length; i++) {
    const [x, y] = pts[i]!;
    if (i > 0) {
      const [px, py] = pts[i - 1]!;
      const L = Math.hypot(x - px, y - py);
      const n = Math.ceil(L / 4);
      if (
        n > 1 &&
        (altitude((x + px) / 2, (y + py) / 2) > 0 || altitude(px, py) > 0 || altitude(x, y) > 0)
      )
        for (let k = 1; k < n; k++) {
          const qx = px + ((x - px) * k) / n;
          const qy = py + ((y - py) * k) / n;
          out.push([qx, qy, altitude(qx, qy)]);
        }
    }
    out.push([x, y, altitude(x, y)]);
  }
  return out;
}

export class Traces {
  altitude: Altitude = () => 0;
  groupe = new THREE.Group();
  uniforms: Record<string, THREE.IUniform>;
  private geo = new THREE.BufferGeometry();
  private geoEpingles = new THREE.InstancedBufferGeometry();
  private uEpingles: Record<string, THREE.IUniform>;
  constructor(
    private quartiers: Quartier[],
    uLum: THREE.IUniform,
  ) {
    this.uniforms = {
      uRes: { value: new THREE.Vector2(1, 1) },
      uDpr: { value: 1 },
      uZoom: { value: 1 },
      uLum,
      uCache: { value: 0 },
    };
    const visible = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
    });
    const cache = new THREE.ShaderMaterial({
      uniforms: { ...this.uniforms, uCache: { value: 1 } },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      depthFunc: THREE.GreaterDepth,
    });
    const m1 = new THREE.Mesh(this.geo, visible);
    const m2 = new THREE.Mesh(this.geo, cache);
    m1.renderOrder = 31;
    m2.renderOrder = 30;
    m1.frustumCulled = m2.frustumCulled = false;
    this.uEpingles = {
      uRes: this.uniforms.uRes!,
      uDpr: this.uniforms.uDpr!,
      uCouleur: { value: new THREE.Color() },
      uNuit: { value: 0 },
    };
    this.geoEpingles.setAttribute(
      'aCoin',
      new THREE.Float32BufferAttribute([-1, -1, 1, -1, 1, 1, -1, 1], 2),
    );
    this.geoEpingles.setIndex([0, 1, 2, 0, 2, 3]);
    const ep = new THREE.Mesh(
      this.geoEpingles,
      new THREE.ShaderMaterial({
        uniforms: this.uEpingles,
        vertexShader: VERTEX_EPINGLE,
        fragmentShader: FRAGMENT_EPINGLE,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      }),
    );
    ep.renderOrder = 32;
    ep.frustumCulled = false;
    this.groupe.add(m2, m1, ep);
  }

  /** traces : de la plus ancienne à la plus récente. */
  maj(traces: Trace[]) {
    const pos: number[] = [];
    const prec: number[] = [];
    const suiv: number[] = [];
    const info: number[] = [];
    const q: number[] = [];
    const vari: number[] = [];
    const idx: number[] = [];
    const variantes: [Trace, number, [number, number][], number][] = [];
    traces.forEach((t, k) => {
      if (PROPRE && t.lisse) {
        variantes.push([t, k, t.pts, 1], [t, k, t.lisse, 2]);
      } else variantes.push([t, k, t.pts, 0]);
    });
    variantes.forEach(([t, k, pts, va]) => {
      const age = traces.length > 1 ? (traces.length - 1 - k) / (traces.length - 1) : 0;
      const e = EMOTIONS.indexOf(t.emotion);
      const P = densifier(pts, this.altitude);
      const n = P.length;
      if (n < 2) return;
      let dist = 0;
      let [X0, Y0] = projeterSvg(P[0]![0], P[0]![1], 0);
      for (let i = 0; i < n; i++) {
        const [x, y, z] = P[i]!;
        const [X, Y] = projeterSvg(x, y, 0);
        dist += Math.hypot(X - X0, Y - Y0);
        X0 = X;
        Y0 = Y;
        const a = P[Math.max(0, i - 1)]!;
        const b = P[Math.min(n - 1, i + 1)]!;
        const qi = quartierDe(this.quartiers, x, y);
        const base = pos.length / 3;
        for (const cote of [-1, 1]) {
          pos.push(x, y, z + 0.3);
          prec.push(a[0], a[1], a[2] + 0.3);
          suiv.push(b[0], b[1], b[2] + 0.3);
          info.push(cote, dist, e, age);
          q.push(qi);
          vari.push(va);
        }
        if (i < n - 1) idx.push(base, base + 1, base + 3, base, base + 3, base + 2);
      }
    });
    const g = this.geo;
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aPrec', new THREE.Float32BufferAttribute(prec, 3));
    g.setAttribute('aSuiv', new THREE.Float32BufferAttribute(suiv, 3));
    g.setAttribute('aInfo', new THREE.Float32BufferAttribute(info, 4));
    g.setAttribute('aQ', new THREE.Float32BufferAttribute(q, 1));
    g.setAttribute('aVar', new THREE.Float32BufferAttribute(vari, 1));
    g.setIndex(idx);

    // épingles de la plus récente : chaque étape, puis l'arrivée plus grosse et en couleur
    const der = traces[traces.length - 1];
    const centres: number[] = [];
    const types: number[] = [];
    if (der) {
      der.etapes.forEach(([x, y], i) => {
        const fin = i === der.etapes.length - 1;
        centres.push(x, y, this.altitude(x, y) + 0.3);
        types.push(fin ? 8 : 5, fin ? 1 : 0);
      });
      this.uEpingles.uCouleur!.value = new THREE.Color().setRGB(...hex(EMOTION[der.emotion]));
    }
    this.geoEpingles.setAttribute(
      'aCentre',
      new THREE.InstancedBufferAttribute(new Float32Array(centres), 3),
    );
    this.geoEpingles.setAttribute(
      'aType',
      new THREE.InstancedBufferAttribute(new Float32Array(types), 2),
    );
    this.geoEpingles.instanceCount = types.length / 2;
    this.derniere = der;
  }
  private derniere: Trace | undefined;

  cadrer(largeur: number, hauteur: number, dpr: number, zoom: number) {
    (this.uniforms.uRes!.value as THREE.Vector2).set(largeur * dpr, hauteur * dpr);
    this.uniforms.uDpr!.value = dpr;
    this.uniforms.uZoom!.value = zoom;
    const der = this.derniere;
    if (der) {
      const [x, y] = der.etapes[der.etapes.length - 1] ?? [0, 0];
      const s = (this.uniforms.uLum!.value as Float32Array)[quartierDe(this.quartiers, x, y)] ?? 0;
      this.uEpingles.uNuit!.value = s > 0.75 ? 1 : 0;
      this.uEpingles.uCouleur!.value = new THREE.Color().setRGB(
        ...hex(s > 0.75 ? TRACE_NUIT[der.emotion] : EMOTION[der.emotion]),
      );
    }
  }
}

/** Rues empruntées : émotion du dernier passage, éclat qui grandit avec le nombre de passages. */
export class RuesColorees {
  altitude: Altitude = () => 0;
  mesh: THREE.Mesh;
  private passages = new Map<
    number,
    { a: number; b: number; e: number; n: number; demi: number }
  >();
  constructor(
    uLum: THREE.IUniform,
    private quartiers: Quartier[],
  ) {
    this.mesh = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.ShaderMaterial({
        uniforms: { uLum },
        transparent: true,
        depthWrite: false,
        stencilWrite: true,
        stencilRef: 2,
        stencilFunc: THREE.NotEqualStencilFunc,
        stencilZPass: THREE.ReplaceStencilOp,
        vertexShader: /* glsl */ `
          attribute vec3 aCoul;
          attribute vec3 aCoulNuit;
          attribute vec2 aInfo; // éclat, quartier
          uniform float uLum[${MAX_QUARTIERS}];
          varying vec3 vCoul;
          varying float vA;
          void main() {
            float s = uLum[int(aInfo.y + 0.5)];
            vCoul = mix(aCoul, aCoulNuit, smoothstep(0.55, 0.95, s));
            vA = aInfo.x * mix(${MAQUETTE ? '0.34' : '0.5'}, 0.42, s);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          precision highp float;
          varying vec3 vCoul;
          varying float vA;
          void main() { gl_FragColor = vec4(vCoul, vA); }`,
      }),
    );
    this.mesh.renderOrder = 2;
    this.mesh.frustumCulled = false;
  }

  /** Un passage sur l'arête (a, b) du réseau, de demi-largeur « demi » (m). */
  passer(cle: number, a: number, b: number, emotion: Emotion, demi: number) {
    const p = this.passages.get(cle);
    const e = EMOTIONS.indexOf(emotion);
    if (p) {
      p.e = e;
      p.n++;
    } else this.passages.set(cle, { a, b, e, n: 1, demi });
  }

  construire(xs: number[], ys: number[]) {
    const pos: number[] = [];
    const coul: number[] = [];
    const nuit: number[] = [];
    const info: number[] = [];
    const idx: number[] = [];
    for (const p of this.passages.values()) {
      const ax = xs[p.a]!;
      const ay = ys[p.a]!;
      const bx = xs[p.b]!;
      const by = ys[p.b]!;
      const L = Math.hypot(bx - ax, by - ay) || 1;
      const ux = (bx - ax) / L;
      const uy = (by - ay) / L;
      const w = p.demi * 0.8;
      const nx = -uy * w;
      const ny = ux * w;
      // essai propre : bouts ronds (disques), le pochoir évite de foncer deux fois un pixel
      const ex = PROPRE ? 0 : ux * w;
      const ey = PROPRE ? 0 : uy * w;
      const eclat = 1 - Math.exp(-p.n / 2.5); // brille plus à chaque passage, en se tassant
      const qi = quartierDe(this.quartiers, (ax + bx) / 2, (ay + by) / 2);
      // sur un pont, le ruban est coupé en morceaux de 4 m qui suivent le tablier
      const alt = this.altitude;
      const morceaux =
        alt(ax, ay) > 0 || alt(bx, by) > 0 || alt((ax + bx) / 2, (ay + by) / 2) > 0
          ? Math.ceil(L / 4)
          : 1;
      for (let k = 0; k < morceaux; k++) {
        const k0 = k / morceaux;
        const k1 = (k + 1) / morceaux;
        const sx = ax + (bx - ax) * k0;
        const sy = ay + (by - ay) * k0;
        const tx = ax + (bx - ax) * k1;
        const ty = ay + (by - ay) * k1;
        const za = alt(sx, sy) + 0.05;
        const zb = alt(tx, ty) + 0.05;
        const debut = k === 0 ? 1 : 0;
        const fin = k === morceaux - 1 ? 1 : 0;
        const base = pos.length / 3;
        for (const [x, y, z] of [
          [sx - ex * debut + nx, sy - ey * debut + ny, za],
          [sx - ex * debut - nx, sy - ey * debut - ny, za],
          [tx + ex * fin - nx, ty + ey * fin - ny, zb],
          [tx + ex * fin + nx, ty + ey * fin + ny, zb],
        ] as const) {
          pos.push(x, y, z);
          coul.push(...hex(EMOTION[EMOTIONS[p.e]!]));
          nuit.push(...hex(TRACE_NUIT[EMOTIONS[p.e]!]));
          info.push(eclat, qi);
        }
        idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
      if (PROPRE) {
        for (const [cx, cy] of [
          [ax, ay],
          [bx, by],
        ] as const) {
          const base = pos.length / 3;
          const N = 12;
          const z = alt(cx, cy) + 0.05;
          for (let k = 0; k <= N; k++) {
            const a = (k / N) * Math.PI * 2;
            pos.push(k === N ? cx : cx + Math.cos(a) * w, k === N ? cy : cy + Math.sin(a) * w, z);
            coul.push(...hex(EMOTION[EMOTIONS[p.e]!]));
            nuit.push(...hex(TRACE_NUIT[EMOTIONS[p.e]!]));
            info.push(eclat, qi);
          }
          for (let k = 0; k < N; k++) idx.push(base + N, base + k, base + ((k + 1) % N));
        }
      }
    }
    const g = this.mesh.geometry;
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aCoul', new THREE.Float32BufferAttribute(coul, 3));
    g.setAttribute('aCoulNuit', new THREE.Float32BufferAttribute(nuit, 3));
    g.setAttribute('aInfo', new THREE.Float32BufferAttribute(info, 2));
    g.setIndex(idx);
  }

  get nombre() {
    return this.passages.size;
  }
}
