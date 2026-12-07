// Le sol : papier, parcs, eau, rues. Tout est posé à z = 0 et n'écrit pas la profondeur :
// les volumes et les sprites passent toujours devant.
import * as THREE from 'three';
import type { Ville } from './lire-ville';
import { hex, SOL, CREPUSCULE } from './couleurs';
import { MAX_QUARTIERS, type Quartier } from './quartiers';

const TYPES = [
  'papier',
  'parc',
  'eau',
  'cimetiere',
  'champ',
  'axe',
  'rue',
  'rue',
  'axe',
  'rail',
] as const;
const LARGEUR_ROUTE: Record<number, number> = { 1: 11, 2: 8, 3: 6, 4: 3.5, 5: 5, 6: 1.6, 7: 3 };
const TYPE_ROUTE: Record<number, number> = { 1: 5, 2: 5, 3: 6, 4: 6, 5: 7, 6: 8, 7: 9 };

export interface Sol {
  mesh: THREE.Mesh;
  triangles: number;
  uniforms: Record<string, THREE.IUniform>;
}

export function construireSol(v: Ville, quartiers: Quartier[], bbox: THREE.Box3): Sol {
  const pos: number[] = [];
  const type: number[] = [];
  const idx: number[] = [];
  const quad = (pts: number[][], t: number) => {
    const b = pos.length / 3;
    for (const [x, y] of pts) {
      pos.push(x!, y!, 0);
      type.push(t);
    }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  const m = 3000;
  quad(
    [
      [bbox.min.x - m, bbox.min.y - m],
      [bbox.max.x + m, bbox.min.y - m],
      [bbox.max.x + m, bbox.max.y + m],
      [bbox.min.x - m, bbox.max.y + m],
    ],
    0,
  );
  const polys = (c: Ville['parc'], typeDe: (a: number) => number) => {
    for (let e = 0; e < c.n; e++) {
      const d0 = c.debut[e]!;
      const d1 = c.debut[e + 1]!;
      const contour: THREE.Vector2[] = [];
      for (let i = d0; i < d1; i++)
        contour.push(new THREE.Vector2(c.pts[2 * i]!, c.pts[2 * i + 1]!));
      const b = pos.length / 3;
      const t = typeDe(c.attr[e]!);
      for (const p of contour) {
        pos.push(p.x, p.y, 0);
        type.push(t);
      }
      for (const tri of THREE.ShapeUtils.triangulateShape(contour, []))
        idx.push(b + tri[0]!, b + tri[1]!, b + tri[2]!);
    }
  };
  polys(v.parc, (a) => (a === 2 ? 3 : a === 3 ? 4 : 1));
  polys(v.eau, () => 2);
  // Rues : un quadrilatère par tronçon, prolongé d'une demi-largeur pour fermer les angles.
  const ordre = Array.from({ length: v.route.n }, (_, i) => i).sort(
    (a, b) => v.route.attr[b]! - v.route.attr[a]!,
  );
  for (const e of ordre) {
    const cl = v.route.attr[e]!;
    const w = (LARGEUR_ROUTE[cl] ?? 4) / 2;
    const t = TYPE_ROUTE[cl] ?? 6;
    for (let i = v.route.debut[e]!; i < v.route.debut[e + 1]! - 1; i++) {
      const ax = v.route.pts[2 * i]!;
      const ay = v.route.pts[2 * i + 1]!;
      const bx = v.route.pts[2 * i + 2]!;
      const by = v.route.pts[2 * i + 3]!;
      const L = Math.hypot(bx - ax, by - ay) || 1;
      const ux = (bx - ax) / L;
      const uy = (by - ay) / L;
      const nx = -uy * w;
      const ny = ux * w;
      const ex = ux * w * 0.9;
      const ey = uy * w * 0.9;
      quad(
        [
          [ax - ex + nx, ay - ey + ny],
          [ax - ex - nx, ay - ey - ny],
          [bx + ex - nx, by + ey - ny],
          [bx + ex + nx, by + ey + ny],
        ],
        t,
      );
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aType', new THREE.Float32BufferAttribute(type, 1));
  geo.setIndex(idx);
  const jour = TYPES.map((t) => new THREE.Vector3(...hex(SOL.jour[t])));
  const nuit = TYPES.map((t) => new THREE.Vector3(...hex(SOL.nuit[t])));
  const uniforms: Record<string, THREE.IUniform> = {
    uJour: { value: jour },
    uNuit: { value: nuit },
    uLum: { value: new Float32Array(MAX_QUARTIERS) },
    uEmoSol: { value: Array.from({ length: MAX_QUARTIERS }, () => new THREE.Vector4()) },
    uGraines: {
      value: Array.from(
        { length: MAX_QUARTIERS },
        (_, i) => new THREE.Vector2(quartiers[i]?.x ?? 1e9, quartiers[i]?.y ?? 1e9),
      ),
    },
    uNbQuartiers: { value: quartiers.length },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute float aType;
      flat varying int vType;
      varying vec2 vSol;
      void main() {
        vType = int(aType + 0.5);
        vSol = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform vec3 uJour[10];
      uniform vec3 uNuit[10];
      uniform float uLum[${MAX_QUARTIERS}];
      uniform vec4 uEmoSol[${MAX_QUARTIERS}];
      uniform vec2 uGraines[${MAX_QUARTIERS}];
      uniform int uNbQuartiers;
      flat varying int vType;
      varying vec2 vSol;
      vec3 couleur(int q) {
        float s = uLum[q];
        vec3 j = uJour[vType];
        vec3 c = mix(j, vec3(${hex(CREPUSCULE)
          .map((x) => x.toFixed(4))
          .join(',')}), 0.38);
        vec3 col = s <= 0.5 ? mix(j, c, s * 2.0) : mix(c, uNuit[vType], s * 2.0 - 1.0);
        vec4 e = uEmoSol[q];
        float surRue = (vType >= 5 && vType <= 8) ? 1.0 : (vType == 0 ? 0.7 : 0.25);
        return mix(col, e.rgb, e.a * surRue);
      }
      void main() {
        // deux quartiers les plus proches : la limite est fondue sur ~150 m (palette, point 2)
        int q1 = 0;
        int q2 = 0;
        float d1 = 1e20;
        float d2 = 1e20;
        for (int i = 0; i < ${MAX_QUARTIERS}; i++) {
          if (i >= uNbQuartiers) break;
          float d = distance(vSol, uGraines[i]);
          if (d < d1) { d2 = d1; q2 = q1; d1 = d; q1 = i; }
          else if (d < d2) { d2 = d; q2 = i; }
        }
        float t = 0.5 * (1.0 - smoothstep(0.0, 150.0, d2 - d1));
        vec3 col = mix(couleur(q1), couleur(q2), t);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 0;
  return { mesh, triangles: idx.length / 3, uniforms };
}
