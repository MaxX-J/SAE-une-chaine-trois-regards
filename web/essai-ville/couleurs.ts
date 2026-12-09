// Couleurs : bible DA (palette.md v3.2, ville-vivante.md) et moteur des SVG (iso.py).
// Le rendu ne gère pas les espaces colorimétriques : les valeurs sRGB passent telles quelles,
// pour retrouver exactement les teintes des SVG.
import { MAQUETTE, PROPRE } from './propre';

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

/** Sol (palette « Sol et eau », et la nuit : papier, place, rue, pavé). */
// Essai propre : on revient au papier de la bible (#F6F1E6) et à un trottoir de la palette
// (#E8DFCB), pour que la chaussée #D6CEBF se lise. Avant : papier #EFE8D8, trottoir #E6DECD.
export const SOL = {
  jour: {
    papier: PROPRE ? '#F6F1E6' : '#EFE8D8',
    parc: '#C9D2A8',
    eau: '#7FB1BD',
    cimetiere: '#DCDCCB',
    champ: '#ECE4CC',
    // maquette : une vraie chaussée (gris chaud d'enrobé), bordée d'un trottoir clair
    trottoir: MAQUETTE ? '#E7E0D3' : PROPRE ? '#E8DFCB' : '#E6DECD',
    chaussee: MAQUETTE ? '#ABA396' : '#D6CEBF',
    pieton: MAQUETTE ? '#E3D6BC' : '#E8DFCB',
    chemin: '#DDD3BD',
    rail: '#BFB5A4',
    berge: '#4F8C9E',
    bois: '#B7C292',
    friche: '#DDD6B4',
    humide: '#C3D1BC',
    sport: '#BFCD98',
    piste: '#D9A88E',
    place: '#E8DFCB',
    vigne: '#E3DABB',
    jardins: '#D6D7AE',
    verger: '#DCDCB6',
    ligne: '#F6F1E6',
    bordure: '#8C8476',
    axe: '#F4EEE2',
    empreinte: '#E9DDC6',
  },
  nuit: {
    papier: '#404253',
    parc: '#353F3E',
    eau: '#27384D',
    cimetiere: '#3B3F4C',
    champ: '#3F4152',
    trottoir: '#3D3E4D',
    chaussee: '#393B4B',
    pieton: '#3D3E4D',
    chemin: '#353646',
    rail: '#2E2F3E',
    berge: '#1F2C3E',
    bois: '#303B3A',
    friche: '#3D4147',
    humide: '#2F3B45',
    sport: '#33403D',
    piste: '#493F4A',
    place: '#3D3E4D',
    vigne: '#3C4047',
    jardins: '#373F40',
    verger: '#394042',
    ligne: '#5A5D70',
    bordure: '#2E2F3D',
    axe: '#55586A',
    empreinte: '#373848',
  },
};

/**
 * Motif dessiné sur certains sols au zoom (sol.ts) : touffes des broussailles et des bois,
 * rangs de vigne, parcelles des jardins familiaux, roseaux, bandes de tonte, dalles des places.
 * Teintes prises dans la palette Végétation, éclaircies pour rester un sol.
 */
export const SOL_MOTIF: Record<'jour' | 'nuit', Partial<Record<string, string>>> = {
  jour: {
    bois: '#97A86F',
    friche: '#AEB281',
    humide: '#97B0A2',
    sport: '#B1C189',
    place: '#D9CFB8',
    pieton: '#D3C5A9',
    vigne: '#A4AD7A',
    jardins: '#B3B985',
    verger: '#B9BE8E',
    champ: '#E2D9BC',
    cimetiere: '#D0CFBC',
  },
  nuit: {
    bois: '#2A3434',
    friche: '#353A3D',
    humide: '#2A3640',
    sport: '#2F3B38',
    place: '#383948',
    pieton: '#363746',
    vigne: '#30383A',
    jardins: '#313A3A',
    verger: '#343B3C',
    champ: '#3A3C4C',
    cimetiere: '#373A47',
  },
};

export const CREPUSCULE = '#8A5672'; // voile du crépuscule (palette : 38 %, à retoucher à l'œil)
/** Crépuscule = versions jour et nuit superposées (ville-vivante.md) : part de la nuit, puis voile. */
export const CREP_NUIT = '0.45';
export const CREP_VOILE = '0.12';
/** Largeur (m) sur laquelle la lumière passe d'un quartier à l'autre. */
export const FONDU_QUARTIER = 320;
export const FENETRE_CHAUDE = '#FFA957';
export const FENETRE_CLAIRE = '#FFE7A8';

/** Tracé la nuit : chaque émotion éclaircie à sa mesure (palette.md, « La nuit »). */
export const TRACE_NUIT: Record<Emotion, string> = {
  joie: '#FBE8C2',
  tristesse: '#7C9FF2',
  colere: '#DB847F',
  peur: '#9E8AB9',
  surprise: '#A8FEF0',
  degout: '#9AA53A',
  neutre: '#BDB9B3',
};

/** Motif du tracé (palette.md) : la couleur ne dit jamais l'émotion seule. */
export const MOTIF: Record<Emotion, string> = {
  joie: 'plein, épais',
  tristesse: 'longs tirets',
  colere: 'tirets courts',
  peur: 'points',
  surprise: 'tiret et point',
  degout: 'double trait',
  neutre: 'plein, fin',
};

export const ENCRE = '#1C2140';
