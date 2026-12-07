// Couleurs : bible DA (palette.md v3.2, ville-vivante.md) et moteur des SVG (iso.py).
// Le rendu ne gère pas les espaces colorimétriques : les valeurs sRGB passent telles quelles,
// pour retrouver exactement les teintes des SVG.

export type Rvb = [number, number, number];

export function hex(c: string): Rvb {
  const v = parseInt(c.replace('#', ''), 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}

export const EMOTIONS = [
  'joie',
  'tristesse',
  'colere',
  'peur',
  'surprise',
  'degout',
  'neutre',
] as const;
export type Emotion = (typeof EMOTIONS)[number];

/** Cran 0,75 de la palette (couleur pleine du tracé et du quartier). */
export const EMOTION: Record<Emotion, string> = {
  joie: '#F2B134',
  tristesse: '#4F6FA8',
  colere: '#C8413A',
  peur: '#5E3C8A',
  surprise: '#2FA3A0',
  degout: '#9AA53A',
  neutre: '#9A948A',
};

/** Fenêtre de nuit : 30 % d'émotion, 70 % de lumière chaude. */
export const FENETRE_NUIT: Record<Emotion, string> = {
  joie: '#FBD785',
  tristesse: '#CAC3A8',
  colere: '#EEB587',
  peur: '#CFB49F',
  surprise: '#C1D3A6',
  degout: '#E1D387',
  neutre: '#E1CE9F',
};

/** Saison des arbres selon l'émotion du quartier (ville-vivante.md, proposé). */
export const SAISON: Record<Emotion, number> = {
  joie: 0,
  surprise: 0,
  neutre: 1,
  colere: 2,
  degout: 2,
  tristesse: 3,
  peur: 3,
};
export const SAISONS = ['printemps', 'ete', 'automne', 'hiver'] as const;

/** Toits de la palette (matières, de jour). */
export const TOITS = ['#C46A43', '#DB8F66', '#9E4F33', '#C46A43', '#B85E3D', '#CD7B4E'];

export const SOL = {
  jour: {
    papier: '#F6F1E6',
    rue: '#E8DFCB',
    axe: '#D6CEBF',
    parc: '#C9D0A9',
    eau: '#7FB1BD',
    cimetiere: '#D6D6C4',
    champ: '#EFE6CC',
    rail: '#BFB5A4',
  },
  nuit: {
    papier: '#404253',
    rue: '#393B4B',
    axe: '#353646',
    parc: '#38433F',
    eau: '#2C4257',
    cimetiere: '#3E4250',
    champ: '#434455',
    rail: '#2F3040',
  },
};

export const CREPUSCULE = '#8A5672'; // 38 % au crépuscule (palette)
export const FENETRE_CHAUDE = '#FFA957';
export const FENETRE_CLAIRE = '#FFE7A8';
