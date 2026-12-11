// La ville vivante (docs/bible-da/ville-vivante.md) : ce que l'humeur d'un quartier change dans ses
// arbres, ses passants et son mobilier. Seulement les règles, sans dessin : tests/vivante.test.ts.
// L'extension .js est voulue : les tests (nodenext) importent aussi ce fichier.
import type { Emotion, EtatQuartier } from './balades.js';

// ---------- arbres ----------

export const SAISONS = ['printemps', 'ete', 'automne', 'hiver'] as const;
export type Saison = (typeof SAISONS)[number];

/** Aucune vraie date : la saison vient de l'émotion (MaxX-J, 26/11). */
const SAISON: Record<Emotion, Saison> = {
  joie: 'printemps',
  surprise: 'printemps',
  neutre: 'ete',
  colere: 'automne',
  degout: 'automne',
  tristesse: 'hiver',
  peur: 'hiver',
};
export const saisonDe = (q: EtatQuartier): Saison => (q.emotion ? SAISON[q.emotion] : 'ete');

// ---------- passants ----------

/** Dessins de withRen (assets vie/personnages). */
export const POSES = [
  'joie',
  'tristesse',
  'colere',
  'peur',
  'surprise',
  'degout',
  'marche',
  'debout',
  'assis',
  'course',
] as const;
export type Pose = (typeof POSES)[number];

/** Couleurs de peau et de cheveux des assets : tirées au sort, jamais selon l'émotion. */
export const PEAUX = ['#f1c9a5', '#d9a47c', '#a86f4c', '#6f4630'] as const;
export const CHEVEUX = ['#2b211c', '#5a3a24', '#b88a4a', '#8c8c8c'] as const;

/** Tirage d'un passant : fait une fois pour toutes, il ne dépend pas de l'humeur du quartier. */
export interface Tirage {
  /** Rang dans son quartier, 0 à 1 : les petits rangs sortent les premiers. */
  rang: number;
  /** 0 à 1 : porte ou non la couleur du quartier. */
  habit: number;
  /** 0 à 1 : prend la pose de l'émotion, ou fait autre chose. */
  pose: number;
}

/** Part des passants dehors : leur nombre suit l'énergie. Quartier sans message : presque vide. */
export const partDehors = (q: EtatQuartier) => (q.messages ? 0.2 + 0.8 * q.energie : 0.12);

/** Allure (m/s) : de la flânerie au pas de course. */
export const allure = (q: EtatQuartier) => 0.6 + 2 * q.energie;

/** Ce que fait un passant, ou null s'il n'est pas dehors. « habit » : l'émotion portée, ou rien. */
export function passant(
  q: EtatQuartier,
  t: Tirage,
): { pose: Pose; habit: Emotion | null; bouge: boolean } | null {
  if (t.rang >= partDehors(q)) return null;
  // six passants sur dix portent la couleur du quartier ; les autres sont en gris et en beige
  const habit = q.emotion && t.habit < 0.6 ? q.emotion : null;
  // quatre sur dix prennent la pose de l'émotion, sur place
  if (q.emotion && q.emotion !== 'neutre' && t.pose < 0.4)
    return { pose: q.emotion, habit, bouge: false };
  if (q.energie > 0.6 && t.pose < 0.65) return { pose: 'course', habit, bouge: true };
  if (q.energie < 0.2 && t.pose > 0.75)
    return { pose: t.pose > 0.88 ? 'assis' : 'debout', habit, bouge: false };
  return { pose: 'marche', habit, bouge: true };
}

// ---------- mobilier ----------

/** Proposition (10/12) : ce que l'émotion pose sur les trottoirs, avec les assets de withRen. */
export const MOBILIER = {
  joie: ['terrasse-cafe', 'laurier-rose', 'pigeons', 'jardiniere'],
  surprise: ['velo', 'laurier-rose', 'chat'],
  neutre: ['banc', 'potelets', 'poubelle-rue'],
  tristesse: ['flaque', 'banc'],
  peur: ['chat', 'flaque', 'potelets'],
  colere: ['poubelle-debordante', 'panneau'],
  degout: ['poubelle-debordante', 'feuilles-mortes'],
} as const satisfies Record<Emotion, readonly string[]>;
export type Meuble = (typeof MOBILIER)[Emotion][number];
export const MEUBLES = [...new Set(Object.values(MOBILIER).flat())] as Meuble[];

/** Le meuble à cet endroit, ou null : plus les messages sont intenses, plus le décor est dense. */
export function meuble(q: EtatQuartier, rang: number, choix: number): Meuble | null {
  if (rang >= (q.messages ? 0.2 + 0.8 * q.force : 0.15)) return null;
  const l = MOBILIER[q.emotion ?? 'neutre'];
  return l[Math.min(l.length - 1, Math.floor(choix * l.length))]!;
}
