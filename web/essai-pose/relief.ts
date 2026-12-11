// Relief : altitudes du RGE ALTI de l'IGN (grille relevée une fois, outils/relief), si présentes.
// Sans fichier, la ville est plate. Les altitudes sont ramenées au niveau de l'Orb (z = 0 au plus bas).
import { B } from './donnees';

export interface Relief {
  n: number;
  z: Float32Array;
  min: number;
  max: number;
}

let R: Relief | null = null;
/** Exagération verticale : 1 = vrai relief. */
export const EXAGERATION = 1.0;

export function poserRelief(json: { n: number; b: number; z: number[] } | null) {
  if (!json || json.b !== B) return;
  const z = Float32Array.from(json.z);
  let min = Infinity;
  let max = -Infinity;
  for (const v of z) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  R = { n: json.n, z, min, max };
}

export function aRelief() {
  return R !== null;
}

/** Altitude (m, au-dessus du point le plus bas) en un point des données, bilinéaire. */
export function altitude(x: number, y: number): number {
  if (!R) return 0;
  const n = R.n;
  const fx = Math.min(n - 1.001, Math.max(0, ((x + B) / (2 * B)) * (n - 1)));
  const fy = Math.min(n - 1.001, Math.max(0, ((y + B) / (2 * B)) * (n - 1)));
  const i = Math.floor(fx);
  const j = Math.floor(fy);
  const a = fx - i;
  const b = fy - j;
  const z = R.z;
  const v =
    z[j * n + i]! * (1 - a) * (1 - b) +
    z[j * n + i + 1]! * a * (1 - b) +
    z[(j + 1) * n + i]! * (1 - a) * b +
    z[(j + 1) * n + i + 1]! * a * b;
  return (v - R.min) * EXAGERATION;
}

/** La grille du sol dessiné (sol.ts) : demi-côté (m) et nombre de cases. */
export const GRILLE_SOL = { E: B * 1.9, N: 300 };

/** Altitude du sol tel qu'il est dessiné : lue sur sa grille, plus grossière que le relief. Ce qu'on
 *  pose au ras du sol (l'eau qui monte) doit la suivre, sinon le sol le traverse. */
export function altitudeSol(x: number, y: number): number {
  const { E, N } = GRILLE_SOL;
  const pas = (2 * E) / N;
  const i = Math.floor((x + E) / pas);
  const j = Math.floor((y + E) / pas);
  const a = (x + E) / pas - i;
  const b = (y + E) / pas - j;
  const z = (u: number, v: number) => altitude(u * pas - E, v * pas - E) - 0.05;
  return (
    (z(i, j) * (1 - a) + z(i + 1, j) * a) * (1 - b) +
    (z(i, j + 1) * (1 - a) + z(i + 1, j + 1) * a) * b
  );
}
