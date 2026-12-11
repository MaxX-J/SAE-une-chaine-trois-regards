// Les vrais lieux où une balade peut s'arrêter, par famille (bible DA, reperes.md).
// Noms et positions : OpenStreetMap (essai-ville/lieux.json), seulement dans la zone dessinée.
import type { Couche, Ville } from '../essai-ville/lire-ville';
import { LIEUX } from '../essai-ville/lieux';
import { iso } from '../essai-ville/geo';
import type { Quartier } from '../essai-ville/quartiers';
import { quartierDe } from '../essai-ville/quartiers';
import type { Famille, Lieu } from './balades';

/** Au-delà, la ville est dans la brume : aucune étape. */
const RAYON = 1750;

/** Noms d'OpenStreetMap trop longs, en double ou mal écrits. null : lieu laissé de côté. */
const NOMS: Record<string, string | null> = {
  'Arènes de Béziers': 'Arènes',
  'Polygone Béziers': 'Polygone',
  'Les Halles': 'Halles',
  'Gare de Béziers': 'Gare',
  'Gare SNCF de Béziers Bat Annexe': null,
  'Gare de Cars Bus Occitan': 'Gare routière',
  'Béziers Principal': 'Poste principale',
  'Béziers Citadelle': 'Poste de la Citadelle',
  'Béziers Faubourg du Pont': 'Poste du Faubourg du Pont',
  'Musée des Beaux Arts Fayet': 'Musée Fayet',
  'Théâtre Municipal': 'Théâtre municipal',
  'Ancien théâtre de Béziers': 'Ancien théâtre',
  'Institut Universitaire de Technologie de Béziers': 'IUT de Béziers',
  'Université Paul Valéry Centre universitaire Du Guesclin': 'Centre universitaire Du Guesclin',
  'Lo Cirdòc - Mediatèca occitana': 'Médiathèque occitane',
  "Ecole Occitane Calandréta l'Ametlier": 'École Calandreta l’Ametlier',
  'Ecloe élémentaire Pellisson A. Comte': 'École Pellisson',
  'École élémentaire Pellisson Barbeyrac': null,
  'École maternelle Pellisson': null,
  'School Sévigné': 'École Sévigné',
  'Nursery School Carpentier': 'École Carpentier',
  'Nursery School Carnot': 'École Carnot',
  'Église Des Pénitents Bleus': 'Église des Pénitents bleus',
  "L'usine à gaz": 'Usine à gaz',
  'La Prison': 'Ancienne prison',
  'Halle aux sport du four à chaux': 'Halle aux sports du Four à chaux',
  'Conseil Départemental Antenne Sociale de Béziers': null,
  'Antenne sociale Lorraine Conseil Départemental': null,
  "CPAM de l'Hérault": 'CPAM',
  CPAM: null,
  "Chambre de Commerce et d'Industrie Centre formalite Entre": 'Chambre de commerce',
  'Cité Judiciaire de Béziers': 'Cité judiciaire',
  'Sous-Préfecture de Béziers': 'Sous-Préfecture',
  'Ancien Palais de Justice': 'Ancien palais de justice',
  'Palais des Congrès': 'Palais des congrès',
  'Police nationale': null,
};
const MEMOIRE = new Set(['Maison Natale de Jean Moulin', 'Monument à Jean Moulin']);

/** Repères sans bâtiment à agrandir (reperes.md). */
const SANS_BATIMENT: [string, Famille, number, number][] = [
  ['Allées Paul-Riquet', 'repere', 43.34218, 3.21722],
  ['Monument à Jean Moulin', 'repere', 43.3389, 3.22039],
  ['Statue de Pierre-Paul Riquet', 'art', 43.34159, 3.21754],
  ['Cimetière Vieux', 'cimetiere', 43.35053, 3.21379],
  ['Plateau des Poètes', 'nature', 43.33838, 3.22036],
  ['Pont-Vieux', 'eau', 43.3392, 3.20773],
  ['Pont-canal de l’Orb', 'eau', 43.33456, 3.21277],
  ['Écluses de Fonseranes', 'eau', 43.33069, 3.1999],
];

/** Un logement est dit par son quartier, jamais par une adresse. */
const QUARTIER: Record<string, string> = {
  Cathédrale: 'quartier de la Cathédrale',
  'Hôtel de ville': 'quartier de l’Hôtel de ville',
  Halles: 'quartier des Halles',
  'Allées Paul-Riquet': 'quartier des Allées',
  'Pont-Vieux': 'quartier du Pont-Vieux',
  Gare: 'quartier de la Gare',
  'Cimetière Vieux': 'quartier du Cimetière Vieux',
  Polygone: 'quartier du Polygone',
  Arènes: 'quartier des Arènes',
  Fonseranes: 'quartier de Fonseranes',
  'Faubourg nord-est': 'faubourg nord-est',
  'Plateau des Poètes': 'quartier du Plateau des Poètes',
  'Rive gauche': 'quartier de la rive gauche',
  Sud: 'quartier sud',
};
export const nomQuartier = (q: Quartier) => QUARTIER[q.nom] ?? `quartier ${q.nom}`;

export function lieuxDeBalade(
  ville: Ville,
  centre: [number, number],
  quartiers: Quartier[],
  /** Bâtiment qui contient ce point, ou -1. */
  batimentEn: (x: number, y: number) => number,
): { lieux: Record<Famille, Lieu[]>; pris: Set<number>; recueillis: Set<number> } {
  const lieux: Record<Famille, Lieu[]> = {
    culte: [],
    cimetiere: [],
    nature: [],
    art: [],
    commerce: [],
    savoir: [],
    fete: [],
    repere: [],
    habitat: [],
    eau: [],
  };
  const pris = new Set<number>();
  /** Bâtiments de culte et de mémoire : ils ne jouent jamais de scène. */
  const recueillis = new Set<number>();
  const dedans = (x: number, y: number) => Math.hypot(x - centre[0], y - centre[1]) < RAYON;
  const deja = new Set<string>();
  const ajouter = (l: Lieu) => {
    if (!dedans(l.x, l.y) || deja.has(l.nom)) return;
    deja.add(l.nom);
    lieux[l.famille].push({ ...l, memoire: MEMOIRE.has(l.nom) });
  };

  for (const l of LIEUX) {
    const b = l.batiments.find((x) => x.principal) ?? l.batiments[0];
    if (!b || !l.secteur) continue;
    const ib = batimentEn(b.x, b.y);
    for (const p of l.batiments) {
      const i = batimentEn(p.x, p.y);
      if (i < 0) continue;
      pris.add(i);
      if (l.famille === 'culte' || MEMOIRE.has(l.nom)) recueillis.add(i);
    }
    // sans nom dans OpenStreetMap : on ne l'invente pas, le lieu est laissé de côté
    if (/sans nom/.test(l.nom)) continue;
    const nom = l.nom in NOMS ? NOMS[l.nom] : l.nom.replace(/'/g, '’');
    if (!nom) continue;
    ajouter({ nom, famille: l.famille, x: b.x, y: b.y, batiment: l.famille === 'eau' ? -1 : ib });
  }
  // l'hôtel de ville n'est pas dans lieux.json
  const [hx, hy] = iso(3.21357, 43.34299);
  ajouter({ nom: 'Hôtel de ville', famille: 'repere', x: hx, y: hy, batiment: batimentEn(hx, hy) });
  for (const [nom, famille, lat, lon] of SANS_BATIMENT) {
    const [x, y] = iso(lon, lat);
    ajouter({ nom, famille, x, y, batiment: -1 });
  }
  // nature : les jardins et les bois de plus de 2 500 m², nommés par leur quartier
  const poetes = iso(3.22036, 43.33838);
  for (const g of grandsSols(ville.parc, new Set([1, 4, 11]), 2500)) {
    if (Math.hypot(g.x - poetes[0], g.y - poetes[1]) < 220) continue;
    const q = quartiers[quartierDe(quartiers, g.x, g.y)]!;
    const mot = g.code === 4 ? 'bois' : g.code === 11 ? 'jardins familiaux' : 'jardin';
    const nom = `${mot} du ${nomQuartier(q)}`;
    if (dedans(g.x, g.y))
      lieux.nature.push({ nom, famille: 'nature', x: g.x, y: g.y, batiment: -1 });
  }
  return { lieux, pris, recueillis };
}

function grandsSols(c: Couche, codes: Set<number>, aireMin: number) {
  const out: { x: number; y: number; code: number }[] = [];
  for (let e = 0; e < c.n; e++) {
    if (!codes.has(c.attr[e]!)) continue;
    const a = c.debut[e]!;
    const z = c.debut[e + 1]!;
    let aire = 0;
    let x = 0;
    let y = 0;
    for (let i = a; i < z; i++) {
      const j = i + 1 < z ? i + 1 : a;
      aire += c.pts[2 * i]! * c.pts[2 * j + 1]! - c.pts[2 * j]! * c.pts[2 * i + 1]!;
      x += c.pts[2 * i]! / (z - a);
      y += c.pts[2 * i + 1]! / (z - a);
    }
    if (Math.abs(aire) / 2 > aireMin) out.push({ x, y, code: c.attr[e]! });
  }
  return out;
}
