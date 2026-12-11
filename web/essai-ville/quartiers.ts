// Quartiers de l'essai : un quartier = les bâtiments les plus proches d'un repère (diagramme de Voronoï).
// Ce découpage n'est qu'un exemple pour l'essai : le vrai découpage reste à décider.
import { iso } from './geo';
import type { Emotion } from './couleurs';

export interface Quartier {
  nom: string;
  x: number;
  y: number;
  /** 0 jour, 0,5 crépuscule, 1 nuit (valence moyenne des 20 derniers messages). */
  lumiere: number;
  /** Valeur affichée, qui rejoint « lumiere » en douceur. */
  lumiereVue: number;
  emotion: Emotion;
  /** Moyenne des intensités, 0 à 1. */
  force: number;
  /** Messages passés dans le quartier (fenêtres allumées la nuit). */
  messages: number;
}

const GRAINES: [string, number, number][] = [
  ['Cathédrale', 43.3415, 3.21005],
  ['Hôtel de ville', 43.34299, 3.21357],
  ['Halles', 43.34357, 3.21218],
  ['Allées Paul-Riquet', 43.34213, 3.21749],
  ['Pont-Vieux', 43.3392, 3.20773],
  ['Gare', 43.3361, 3.21878],
  ['Cimetière Vieux', 43.35053, 3.21379],
  ['Polygone', 43.33555, 3.22552],
  ['Arènes', 43.34341, 3.22877],
  ['Fonseranes', 43.3303, 3.19864],
  ['Faubourg nord-est', 43.3495, 3.226],
  ['Plateau des Poètes', 43.3384, 3.2204],
  ['Rive gauche', 43.3445, 3.2005],
  ['Sud', 43.332, 3.212],
];

export const MAX_QUARTIERS = 16;

export function creerQuartiers(): Quartier[] {
  return GRAINES.map(([nom, lat, lon]) => {
    const [x, y] = iso(lon, lat);
    return { nom, x, y, lumiere: 0, lumiereVue: 0, emotion: 'neutre', force: 0, messages: 0 };
  });
}

export function quartierDe(qs: Quartier[], x: number, y: number): number {
  let best = 0;
  let bd = Infinity;
  for (let i = 0; i < qs.length; i++) {
    const q = qs[i]!;
    const d = (q.x - x) ** 2 + (q.y - y) ** 2;
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return best;
}
