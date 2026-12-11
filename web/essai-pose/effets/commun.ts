// Ce que partagent les couches d'effets : des milliers de petits rectangles envoyés en une fois à la
// carte graphique, et quelques morceaux de GLSL (tourner vers la caméra, s'effacer au loin).
import * as THREE from 'three';
import { hasard } from '../donnees';
import { GLSL_JEU, U_JEU } from '../joue';
import { GLSL_JOUR, U_JOUR } from '../jour';

/** Mètres par pixel à un mètre de la caméra : posé à chaque image par main.ts. */
export const U_PX: THREE.IUniform<number> = { value: 0.001 };
export const U_COMMUNS = { ...U_JOUR, ...U_JEU, uPx: U_PX };

export const GLSL_COMMUN = /* glsl */ `
  uniform float uPx;
  ${GLSL_JOUR}
  ${GLSL_JEU}
  /** la droite de l'écran, gardée à l'horizontale */
  vec3 droiteEcran() { return normalize(vec3(viewMatrix[0][0], viewMatrix[1][0], 0.0) + vec3(1e-5, 0.0, 0.0)); }
  vec3 hautEcran() { return vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]); }
  /** un point accroché à une maison, étages gagnés compris */
  vec3 surMaison(float b, vec3 p) {
    Corps k = corpsDe(b);
    return deformer(k, p + vec3(0.0, 0.0, k.e.x * 3.0));
  }
  vec4 jeuDe(float b) { return texelFetch(uJeuA, caseEtat(b), 0); }
`;

/** Alpha prémultiplié : alpha 0 = lumière ajoutée, alpha 1 = matière posée devant. */
export const FONDU = {
  transparent: true,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
} as const;

/** Beaucoup d'exemplaires d'une même petite forme (par défaut un rectangle, coins de 0 à 1). */
export class Semis {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;

  constructor(
    private readonly attributs: Record<string, number>,
    materiau: THREE.ShaderMaterialParameters,
    private readonly forme: THREE.BufferGeometry = RECTANGLE,
  ) {
    const mat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      ...materiau,
      uniforms: { ...U_COMMUNS, ...materiau.uniforms },
    });
    this.mesh = new THREE.Mesh(this.vide(), mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  private vide() {
    const g = new THREE.InstancedBufferGeometry();
    for (const [nom, a] of Object.entries(this.forme.attributes)) g.setAttribute(nom, a);
    g.setIndex(this.forme.index);
    return g;
  }

  /** Une ligne de nombres par exemplaire, dans l'ordre des attributs. */
  poser(lignes: readonly number[][]) {
    const g = this.vide();
    let de = 0;
    for (const [nom, taille] of Object.entries(this.attributs)) {
      const a = new Float32Array(lignes.length * taille);
      lignes.forEach((l, i) => {
        for (let k = 0; k < taille; k++) a[i * taille + k] = l[de + k]!;
      });
      g.setAttribute(nom, new THREE.InstancedBufferAttribute(a, taille));
      de += taille;
    }
    g.instanceCount = lignes.length;
    this.mesh.geometry.dispose();
    this.mesh.geometry = g;
    this.mesh.visible = lignes.length > 0;
  }
}

const RECTANGLE = new THREE.BufferGeometry();
RECTANGLE.setAttribute(
  'position',
  new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3),
);
RECTANGLE.setIndex([0, 1, 2, 0, 2, 3]);

/** Des points tirés au hasard sur des triangles (un toit), plus serrés nulle part : selon l'aire. */
export function semer(triangles: readonly number[], nombre: number, graine: number) {
  const r = hasard(graine);
  const aires: number[] = [];
  let total = 0;
  for (let i = 0; i < triangles.length; i += 9) {
    const [ax, ay, , bx, by, , cx, cy] = triangles.slice(i, i + 9) as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    total += Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2;
    aires.push(total);
  }
  const out: [number, number, number][] = [];
  for (let n = 0; n < nombre && total > 0; n++) {
    const x = r() * total;
    const i = 9 * aires.findIndex((a) => a >= x);
    let [u, v] = [r(), r()];
    if (u + v > 1) [u, v] = [1 - u, 1 - v];
    const p = (k: number) =>
      triangles[i + k]! +
      (triangles[i + 3 + k]! - triangles[i + k]!) * u +
      (triangles[i + 6 + k]! - triangles[i + k]!) * v;
    out.push([p(0), p(1), p(2)]);
  }
  return out;
}
