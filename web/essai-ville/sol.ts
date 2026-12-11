// Le sol : papier, parcs, bois, friches, eau, trottoirs et chaussées. Tout est posé à z = 0 et
// n'écrit pas la profondeur : les ombres, les volumes et les sprites passent toujours devant.
// Au zoom, certains sols portent un motif (touffes, rangs de vigne, parcelles, bandes de tonte),
// orienté comme le plus long côté de leur contour ; de loin, le motif se fond en sa teinte moyenne.
// Les terrains de sport reçoivent leurs lignes blanches.
import * as THREE from 'three';
import type { Ville } from './lire-ville';
import { hex, SOL, SOL_MOTIF, CREPUSCULE, CREP_NUIT, CREP_VOILE, FONDU_QUARTIER } from './couleurs';
import { MAX_QUARTIERS, type Quartier } from './quartiers';
import { MAQUETTE, PROPRE } from './propre';

const TYPES = [
  'papier',
  'parc',
  'eau',
  'cimetiere',
  'champ',
  'trottoir',
  'chaussee',
  'pieton',
  'chemin',
  'rail',
  'bois',
  'friche',
  'humide',
  'sport',
  'piste',
  'place',
  'vigne',
  'jardins',
  'verger',
  'ligne',
  'bordure',
  'axe',
  'empreinte',
] as const;
const NB = TYPES.length;
const T = (nom: (typeof TYPES)[number]) => TYPES.indexOf(nom);
/** Code de la couche « parc » (outils/extraire_overture.py, SOLS) vers le type de sol. */
const TYPE_PARC: Record<number, (typeof TYPES)[number]> = {
  1: 'parc',
  2: 'cimetiere',
  3: 'champ',
  4: 'bois',
  5: 'friche',
  6: 'humide',
  7: 'sport',
  8: 'piste',
  9: 'place',
  10: 'vigne',
  11: 'jardins',
  12: 'verger',
};
/** Demi-largeur de la chaussée par classe de rue (outils/extraire_overture.py), en mètres. */
export const DEMI_CHAUSSEE: Record<number, number> = {
  1: 5,
  2: 3.75,
  3: 2.75,
  4: 1.75,
  5: 2.5,
  6: 0.8,
  7: 1.5,
};
const TYPE_ROUTE: Record<number, number> = { 1: 6, 2: 6, 3: 6, 4: 6, 5: 7, 6: 8, 7: 9 };

export interface Sol {
  mesh: THREE.Mesh;
  triangles: number;
  uniforms: Record<string, THREE.IUniform>;
}

export interface Retouches {
  /** Sols (indices de la couche parc) passés en sol de place : sous un dessin de repère. */
  sols: Set<number>;
  /** Contours ajoutés en sol de place : bâtiments remplacés par un dessin de repère. */
  places: number[][][];
  /** Vrai sur un pont : la chaussée à plat n'est pas dessinée (le tablier la porte). */
  surPont: (x: number, y: number) => boolean;
}

export function construireSol(
  v: Ville,
  quartiers: Quartier[],
  bbox: THREE.Box3,
  retouches?: Retouches,
  /** Essai « maquette » : le papier s'arrête au bord du socle (4 coins) au lieu de filer à l'infini. */
  cadre?: number[][],
  /** Essai « maquette » : contours des vrais bâtiments, imprimés au sol sous les rues. */
  empreintes?: number[][][],
): Sol {
  const pos: number[] = [];
  const type: number[] = [];
  const dir: number[] = [];
  const idx: number[] = [];
  const quad = (pts: number[][], t: number) => {
    const b = pos.length / 3;
    for (const [x, y] of pts) {
      pos.push(x!, y!, 0);
      type.push(t);
      dir.push(1, 0);
    }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  /** Trait de largeur 2w entre a et b (lignes des terrains). */
  const trait = (ax: number, ay: number, bx: number, by: number, w: number, t: number) => {
    const L = Math.hypot(bx - ax, by - ay) || 1;
    const nx = (-(by - ay) / L) * w;
    const ny = ((bx - ax) / L) * w;
    quad(
      [
        [ax + nx, ay + ny],
        [ax - nx, ay - ny],
        [bx - nx, by - ny],
        [bx + nx, by + ny],
      ],
      t,
    );
  };
  const lignes: number[][][] = [];
  const m = 30000;
  quad(
    cadre ?? [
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
      // direction du plus long côté : les rangs et les parcelles la suivent
      let best = 0;
      let ux = 1;
      let uy = 0;
      for (let i = 0; i < contour.length; i++) {
        const a = contour[i]!;
        const z = contour[(i + 1) % contour.length]!;
        const L = a.distanceTo(z);
        if (L > best) {
          best = L;
          ux = (z.x - a.x) / L;
          uy = (z.y - a.y) / L;
        }
      }
      for (const p of contour) {
        pos.push(p.x, p.y, 0);
        type.push(t);
        dir.push(ux, uy);
      }
      for (const tri of THREE.ShapeUtils.triangulateShape(contour, []))
        idx.push(b + tri[0]!, b + tri[1]!, b + tri[2]!);
      if (t === T('sport')) lignes.push(contour.map((p) => [p.x, p.y]));
    }
  };
  const parc = retouches
    ? { ...v.parc, attr: v.parc.attr.map((a, e) => (retouches.sols.has(e) ? 9 : a)) }
    : v.parc;
  polys(parc, (a) => T(TYPE_PARC[a] ?? 'parc'));
  polys(v.eau, () => 2);
  // sous les dessins de repères : le contour des bâtiments retirés, en sol de place
  if (retouches?.places.length) {
    const n = retouches.places.length;
    const debut = new Uint32Array(n + 1);
    const pts: number[] = [];
    retouches.places.forEach((P, i) => {
      for (const [x, y] of P) pts.push(x!, y!);
      debut[i + 1] = pts.length / 2;
    });
    polys({ n, debut, attr: new Uint16Array(n).fill(9), pts: new Float32Array(pts) }, () =>
      T('place'),
    );
  }
  // Lignes des terrains de sport : rectangle (le plus petit qui contient le contour), ligne médiane
  // et, sur les grands terrains, rond central. Seulement si le contour est presque un rectangle.
  for (const P of lignes) {
    let aire = 0;
    for (let i = 0; i < P.length; i++) {
      const [ax, ay] = P[i]!;
      const [bx, by] = P[(i + 1) % P.length]!;
      aire += (ax! * by! - bx! * ay!) / 2;
    }
    aire = Math.abs(aire);
    let meilleur: { u: number[]; s0: number; s1: number; t0: number; t1: number } | null = null;
    let aireRect = Infinity;
    for (let i = 0; i < P.length; i++) {
      const [ax, ay] = P[i]!;
      const [bx, by] = P[(i + 1) % P.length]!;
      const L = Math.hypot(bx! - ax!, by! - ay!);
      if (L < 1) continue;
      const u = [(bx! - ax!) / L, (by! - ay!) / L];
      let s0 = Infinity,
        s1 = -Infinity,
        t0 = Infinity,
        t1 = -Infinity;
      for (const [x, y] of P) {
        const s = x! * u[0]! + y! * u[1]!;
        const t = -x! * u[1]! + y! * u[0]!;
        s0 = Math.min(s0, s);
        s1 = Math.max(s1, s);
        t0 = Math.min(t0, t);
        t1 = Math.max(t1, t);
      }
      const a = (s1 - s0) * (t1 - t0);
      if (a < aireRect) {
        aireRect = a;
        meilleur = { u, s0, s1, t0, t1 };
      }
    }
    if (!meilleur || aire < 150 || aire / aireRect < 0.8) continue;
    const { u, s1, t1 } = meilleur;
    // un mètre de marge à l'intérieur du contour
    const s0 = meilleur.s0 + 1;
    const t0 = meilleur.t0 + 1;
    const S1 = s1 - 1;
    const T1 = t1 - 1;
    const pt = (s: number, t: number) => [s * u[0]! - t * u[1]!, s * u[1]! + t * u[0]!] as const;
    const w = 0.11;
    const coins = [pt(s0, t0), pt(S1, t0), pt(S1, T1), pt(s0, T1)];
    for (let i = 0; i < 4; i++) {
      const [ax, ay] = coins[i]!;
      const [bx, by] = coins[(i + 1) % 4]!;
      trait(ax, ay, bx, by, w, T('ligne'));
    }
    const long = S1 - s0 >= T1 - t0;
    const [ma, mb] = long
      ? [pt((s0 + S1) / 2, t0), pt((s0 + S1) / 2, T1)]
      : [pt(s0, (t0 + T1) / 2), pt(S1, (t0 + T1) / 2)];
    trait(ma[0], ma[1], mb[0], mb[1], w, T('ligne'));
    if (aire > 1500) {
      const [cx, cy] = pt((s0 + S1) / 2, (t0 + T1) / 2);
      const r = Math.min(9.15, 0.16 * Math.min(S1 - s0, T1 - t0));
      for (let k = 0; k < 28; k++) {
        const a0 = (k / 28) * Math.PI * 2;
        const a1 = ((k + 1) / 28) * Math.PI * 2;
        trait(
          cx + r * Math.cos(a0),
          cy + r * Math.sin(a0),
          cx + r * Math.cos(a1),
          cy + r * Math.sin(a1),
          w,
          T('ligne'),
        );
      }
    }
  }
  // Maquette : le plan des vrais bâtiments, d'un ton plus soutenu que le papier ; les rues
  // passent par-dessus, si bien qu'aucune empreinte ne mord sur une chaussée.
  for (const P of empreintes ?? []) {
    if (P.length < 3) continue;
    const contour = P.map(([x, y]) => new THREE.Vector2(x!, y!));
    const b = pos.length / 3;
    for (const p of contour) {
      pos.push(p.x, p.y, 0);
      type.push(T('empreinte'));
      dir.push(1, 0);
    }
    for (const tri of THREE.ShapeUtils.triangulateShape(contour, []))
      idx.push(b + tri[0]!, b + tri[1]!, b + tri[2]!);
  }
  // Rues : un quadrilatère par tronçon, prolongé pour fermer les angles. D'abord les trottoirs de
  // toutes les rues, puis les chaussées par-dessus, les plus grandes en dernier.
  const ordre = Array.from({ length: v.route.n }, (_, i) => i).sort(
    (a, b) => v.route.attr[b]! - v.route.attr[a]!,
  );
  // Essai propre : joints ronds (un disque à chaque sommet) au lieu des bouts carrés prolongés,
  // qui dépassaient en dents de scie aux virages et aux carrefours ; même teinte pour toutes
  // les rues, pour que deux classes qui se croisent ne fassent pas deux gris superposés.
  const disque = (x: number, y: number, w: number, t: number) => {
    const b = pos.length / 3;
    const N = 12;
    pos.push(x, y, 0);
    type.push(t);
    dir.push(1, 0);
    for (let k = 0; k < N; k++) {
      const a = (k / N) * Math.PI * 2;
      pos.push(x + Math.cos(a) * w, y + Math.sin(a) * w, 0);
      type.push(t);
      dir.push(1, 0);
      idx.push(b, b + 1 + k, b + 1 + ((k + 1) % N));
    }
  };
  const ruban = (e: number, w: number, t: number) => {
    if (PROPRE) {
      for (let i = v.route.debut[e]!; i < v.route.debut[e + 1]!; i++) {
        const x = v.route.pts[2 * i]!;
        const y = v.route.pts[2 * i + 1]!;
        if (!retouches?.surPont(x, y)) disque(x, y, w, t);
      }
    }
    for (let i = v.route.debut[e]!; i < v.route.debut[e + 1]! - 1; i++) {
      const ax = v.route.pts[2 * i]!;
      const ay = v.route.pts[2 * i + 1]!;
      const bx = v.route.pts[2 * i + 2]!;
      const by = v.route.pts[2 * i + 3]!;
      if (retouches?.surPont((ax + bx) / 2, (ay + by) / 2)) continue;
      const L = Math.hypot(bx - ax, by - ay) || 1;
      const ux = (bx - ax) / L;
      const uy = (by - ay) / L;
      const nx = -uy * w;
      const ny = ux * w;
      const ex = PROPRE ? 0 : ux * w * 0.9;
      const ey = PROPRE ? 0 : uy * w * 0.9;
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
  };
  for (const e of ordre) {
    const cl = v.route.attr[e]!;
    if (cl <= 4) ruban(e, (DEMI_CHAUSSEE[cl] ?? 2) + 1.7, 5);
  }
  if (MAQUETTE) {
    // Maquette : des rues qui se lisent comme des rues. Trottoir clair, bordure (un trait
    // sombre de 30 cm au bord de la chaussée), chaussée en enrobé gris chaud, rue piétonne
    // dallée, chemins et voies ferrées dans leurs teintes, axe en tirets sur les grandes routes.
    for (const e of ordre) {
      const cl = v.route.attr[e]!;
      if (cl <= 4) ruban(e, (DEMI_CHAUSSEE[cl] ?? 2) + 0.3, T('bordure'));
    }
    for (const e of ordre) {
      const cl = v.route.attr[e]!;
      ruban(e, DEMI_CHAUSSEE[cl] ?? 2, cl <= 4 ? T('chaussee') : (TYPE_ROUTE[cl] ?? 6));
    }
    for (const e of ordre) {
      const cl = v.route.attr[e]!;
      if (cl > 2) continue;
      // tirets de 3 m tous les 7 m, continus d'un tronçon à l'autre
      let s = 0;
      for (let i = v.route.debut[e]!; i < v.route.debut[e + 1]! - 1; i++) {
        const ax = v.route.pts[2 * i]!;
        const ay = v.route.pts[2 * i + 1]!;
        const bx = v.route.pts[2 * i + 2]!;
        const by = v.route.pts[2 * i + 3]!;
        const L = Math.hypot(bx - ax, by - ay);
        if (L < 1e-3 || retouches?.surPont((ax + bx) / 2, (ay + by) / 2)) {
          s += L;
          continue;
        }
        for (let d = Math.ceil(s / 7) * 7 - s; d < L; d += 7) {
          const f = Math.min(L, d + 3);
          const t0 = d / L;
          const t1 = f / L;
          trait(ax + (bx - ax) * t0, ay + (by - ay) * t0, ax + (bx - ax) * t1, ay + (by - ay) * t1, 0.14, T('axe'));
        }
        s += L;
      }
    }
  } else
    for (const e of ordre) {
      const cl = v.route.attr[e]!;
      ruban(e, DEMI_CHAUSSEE[cl] ?? 2, PROPRE ? 6 : (TYPE_ROUTE[cl] ?? 6));
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aType', new THREE.Float32BufferAttribute(type, 1));
  geo.setAttribute('aDir', new THREE.Float32BufferAttribute(dir, 2));
  geo.setIndex(pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : idx);
  const uniforms: Record<string, THREE.IUniform> = {
    uJour: { value: TYPES.map((t) => new THREE.Vector3(...hex(SOL.jour[t]))) },
    uNuit: { value: TYPES.map((t) => new THREE.Vector3(...hex(SOL.nuit[t]))) },
    uMotifJ: {
      value: TYPES.map((t) => new THREE.Vector3(...hex(SOL_MOTIF.jour[t] ?? SOL.jour[t]))),
    },
    uMotifN: {
      value: TYPES.map((t) => new THREE.Vector3(...hex(SOL_MOTIF.nuit[t] ?? SOL.nuit[t]))),
    },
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
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute float aType;
      attribute vec2 aDir;
      flat varying int vType;
      flat varying vec2 vDir;
      varying vec2 vSol;
      void main() {
        vType = int(aType + 0.5);
        vDir = aDir;
        vSol = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform vec3 uJour[${NB}];
      uniform vec3 uNuit[${NB}];
      uniform vec3 uMotifJ[${NB}];
      uniform vec3 uMotifN[${NB}];
      uniform float uLum[${MAX_QUARTIERS}];
      uniform vec4 uEmoSol[${MAX_QUARTIERS}];
      uniform vec2 uGraines[${MAX_QUARTIERS}];
      uniform int uNbQuartiers;
      flat varying int vType;
      flat varying vec2 vDir;
      varying vec2 vSol;
      float h21(vec2 p) {
        vec3 q = fract(vec3(p.xyx) * 0.1031);
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
      }
      // touffes rondes : une case de « cell » mètres sur « part » en porte une
      float touffes(vec2 p, float cell, float part, float fw) {
        vec2 c = floor(p / cell);
        vec2 f = p / cell - c - 0.5;
        vec2 o = (vec2(h21(c + 17.0), h21(c + 31.0)) - 0.5) * 0.36;
        float r = 0.26 + 0.14 * h21(c + 5.0);
        float d = (length(f - o) - r) * cell;
        float a = step(h21(c), part) * (1.0 - smoothstep(-fw, fw, d));
        return mix(a, part * 0.32, smoothstep(cell * 0.12, cell * 0.3, fw));
      }
      // rangs parallèles de largeur l tous les « per » mètres
      float rangs(float x, float per, float l, float fw) {
        float d = abs(fract(x / per) - 0.5) * per;
        float a = 1.0 - smoothstep(l * 0.5 - fw, l * 0.5 + fw, d);
        return mix(a, l / per, smoothstep(per * 0.15, per * 0.35, fw));
      }
      float motif(vec2 p, float fw) {
        vec2 uv = vec2(dot(p, vDir), dot(p, vec2(-vDir.y, vDir.x)));
        if (vType == ${T('bois')}) return touffes(p, 2.2, 0.7, fw);
        if (vType == ${T('friche')}) return touffes(p, 2.6, 0.42, fw);
        if (vType == ${T('verger')}) return touffes(uv, 3.0, 0.5, fw) * 0.6;
        if (vType == ${T('vigne')}) {
          // ceps en rangs : un trait tous les 2,3 m, coupé tous les 1,2 m
          float r = rangs(uv.y, 2.3, 0.6, fw);
          float c = rangs(uv.x + 0.3, 1.2, 0.95, fw);
          return r * mix(c, 1.0, smoothstep(0.1, 0.3, fw));
        }
        if (vType == ${T('champ')}) return 0.6 * rangs(uv.y, 3.2, 1.2, fw);
        if (vType == ${T('sport')}) return 0.55 * step(0.5, fract(uv.x / 10.0));
        if (vType == ${T('humide')}) {
          float r = rangs(uv.y, 1.1, 0.25, fw);
          float c = step(0.45, fract(uv.x / 1.7 + h21(vec2(floor(uv.y / 1.1))) ));
          return r * mix(c, 0.55, smoothstep(0.15, 0.4, fw));
        }
        if (vType == ${T('place')} || vType == ${T('pieton')}) {
          float g = max(rangs(uv.x, 2.0, 0.08, fw), rangs(uv.y, 2.0, 0.08, fw));
          return g * (1.0 - smoothstep(0.08, 0.2, fw));
        }
        if (vType == ${T('jardins')}) {
          // parcelles de 6 × 9 m, chacune sa teinte, séparées par des passages clairs
          vec2 c = floor(uv / vec2(6.0, 9.0));
          float h = h21(c + 3.0);
          float passage = max(rangs(uv.x + 3.0, 6.0, 0.6, fw), rangs(uv.y + 4.5, 9.0, 0.6, fw));
          return mix(0.15 + 0.6 * h, -0.4, passage);
        }
        return 0.0;
      }
      vec3 couleur(int q, vec3 j, vec3 n) {
        float s = uLum[q];
        vec3 c = mix(mix(j, n, ${CREP_NUIT}), vec3(${hex(CREPUSCULE)
          .map((x) => x.toFixed(4))
          .join(',')}), ${CREP_VOILE});
        vec3 col = s <= 0.5 ? mix(j, c, s * 2.0) : mix(c, n, s * 2.0 - 1.0);
        vec4 e = uEmoSol[q];
        // l'émotion du quartier, large et floue : surtout dans les rues, à peine sur le papier ;
        // moins la nuit, où la moindre teinte vire au violet
        float force = (vType >= 5 && vType <= 8) ? ${MAQUETTE ? '0.5' : '1.0'} : (vType == 0 ? 0.4 : 0.15);
        return mix(col, e.rgb, e.a * force * mix(1.0, 0.45, s));
      }
      void main() {
        // les deux quartiers les plus proches : la limite est fondue sur ~200 m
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
        float t = 0.5 * (1.0 - smoothstep(0.0, ${FONDU_QUARTIER.toFixed(1)}, d2 - d1));
        vec2 fw2 = fwidth(vSol);
        float m = motif(vSol, max(fw2.x, fw2.y));
        vec3 j = mix(uJour[vType], uMotifJ[vType], m);
        vec3 n = mix(uNuit[vType], uMotifN[vType], m);
        gl_FragColor = vec4(mix(couleur(q1, j, n), couleur(q2, j, n), t), 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 0;
  return { mesh, triangles: idx.length / 3, uniforms };
}
