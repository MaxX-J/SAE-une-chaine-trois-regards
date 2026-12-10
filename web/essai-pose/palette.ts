// Les couleurs des balades : la palette fermée de la bible (palette.md), rien d'autre.
// La scène passe par un rendu photo (tons ACES, puis étalonnage de ciel.ts) qui décale les teintes :
// versScene() calcule la couleur à donner au shader pour retrouver celle de la palette à l'écran.
import * as THREE from 'three';
import { EMOTION, EMOTIONS, TRACE_NUIT, type Emotion } from '../essai-ville/couleurs';

/** De jour : cinq crans d'intensité (0, 0,25, 0,5, 0,75, 1). */
export const CRANS: Record<Emotion, [string, string, string, string, string]> = {
  joie: ['#F5DDAD', '#F4CD82', '#F3BE58', '#F2B134', '#D69520'],
  tristesse: ['#C1C7D2', '#98A8C3', '#7089B4', '#4F6FA8', '#3A5C9E'],
  colere: ['#E7B9AF', '#DC8E86', '#D1645C', '#C8413A', '#B73031'],
  peur: ['#C5B7C9', '#A18CB2', '#7C609C', '#5E3C8A', '#4D2D85'],
  surprise: ['#B6D8D0', '#87C5BF', '#57B3AE', '#2FA3A0', '#188F95'],
  degout: ['#D9D9AF', '#C2C686', '#ACB45C', '#9AA53A', '#84912D'],
  neutre: ['#D9D3C9', '#C2BDB2', '#ACA79C', '#9A948A', '#747274'],
};
export const LISERE = '#1C2140';
/** Pas encore lu par l'IA : trait fin gris. Le plus clair des gris neutres, pour sortir de la rue. */
export const GRIS_ATTENTE = CRANS.neutre[0];
export const PAPIER = '#F6F1E6';

/** Couleur du tracé de jour ; la nuit, une seule teinte par émotion (TRACE_NUIT). */
export const deJour = (e: Emotion, intensite: number) =>
  // neutre : seulement ses deux gris clairs, les autres se confondent avec le gris de la rue
  CRANS[e][Math.round((e === 'neutre' ? Math.min(intensite, 0.25) : intensite) * 4)]!;

/** Clarté relative (WCAG). */
export function clarte(c: string): number {
  const k = new THREE.Color(c);
  return 0.2126 * k.r + 0.7152 * k.g + 0.0722 * k.b;
}
export function contraste(a: string, b: string): number {
  const [x, y] = [clarte(a), clarte(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
/** Le motif prend le ton qui se détache le mieux du trait : encre ou papier. */
export const motifEncre = (c: string) => contraste(c, LISERE) >= contraste(c, PAPIER);

// ---------- de la palette à la scène ----------

export const EXPOSITION = 1.05;
const versSrgb = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const lisse = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const borner = (v: number) => Math.min(1, Math.max(0, v));
type RVB = [number, number, number];

/** Ce que l'écran montre (sRGB, 0 à 1) d'une couleur de la scène : tons ACES, puis ciel.ts. */
function aLEcran([r, g, b]: RVB): RVB {
  const k = EXPOSITION / 0.6;
  // mêmes nombres que three.js (ACESFilmicToneMapping)
  const courbe = (v: number) =>
    (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081);
  const x = courbe(k * (0.59719 * r + 0.35458 * g + 0.04823 * b));
  const y = courbe(k * (0.076 * r + 0.90834 * g + 0.01566 * b));
  const z = courbe(k * (0.0284 * r + 0.13383 * g + 0.83777 * b));
  const c = [
    1.60475 * x - 0.53108 * y - 0.07367 * z,
    -0.10208 * x + 1.10813 * y - 0.00605 * z,
    -0.00327 * x - 0.07276 * y + 1.07602 * z,
  ].map((v) => versSrgb(borner(v)));
  // l'étalonnage de ciel.ts au centre de l'image (sans vignette ni grain)
  const l = 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
  const bas = 1 - lisse(0, 0.3, l);
  const haut = lisse(0.45, 1, l);
  const ombre = [-0.004, 0.002, 0.016];
  const ambre = [1.05, 1, 0.92];
  const releve = [0.008, 0.01, 0.02];
  return c.map((v, i) =>
    borner((v + ombre[i]! * bas) * (1 + (ambre[i]! - 1) * haut) * 0.975 + releve[i]!),
  ) as RVB;
}

/**
 * Couleur (linéaire) à écrire dans la scène pour voir « hex » à l'écran, ou la plus proche possible :
 * on part d'une couleur moyenne et on avance à petits pas tant que l'écart diminue. « plafond »
 * borne la lumière : au-delà, le halo de la nuit noierait le trait.
 */
export function versScene(hex: string, plafond = 2.5): THREE.Vector3 {
  const cle = `${hex} ${plafond}`;
  let v = DEJA.get(cle);
  if (!v) DEJA.set(cle, (v = chercher(hex, plafond)));
  return v.clone();
}
const DEJA = new Map<string, THREE.Vector3>();

function chercher(hex: string, plafond: number): THREE.Vector3 {
  const t = new THREE.Color(hex);
  const but = [versSrgb(t.r), versSrgb(t.g), versSrgb(t.b)];
  const ecart = (c: RVB) =>
    aLEcran(c).reduce((s, v, i) => s + [0.6, 1, 0.5][i]! * (v - but[i]!) ** 2, 0);
  let c: RVB = [t.r, t.g, t.b].map((v) => Math.min(plafond, 0.02 + 0.6 * v)) as RVB;
  let e = ecart(c);
  for (let pas = 0.5; pas > 0.002;) {
    let mieux = false;
    for (let i = 0; i < 3; i++)
      for (const f of [1 + pas, 1 / (1 + pas)]) {
        const essai = [...c] as RVB;
        essai[i] = Math.min(plafond, Math.max(0.0005, essai[i]! * f));
        const ee = ecart(essai);
        if (ee < e) {
          c = essai;
          e = ee;
          mieux = true;
        }
      }
    if (!mieux) pas /= 2;
  }
  return new THREE.Vector3(...c);
}

export { EMOTION, EMOTIONS, TRACE_NUIT, type Emotion };
