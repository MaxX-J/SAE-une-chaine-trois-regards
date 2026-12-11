// Lieux importants de Béziers (écoles, hôpitaux, églises, administrations…) : la liste classée par
// famille de `lieu` (charte éditoriale), et pour chacun un rendu fidèle au vrai bâtiment.
//
// lieux.json est produit par outils/lieux_importants.py : bâtiments OSM typés ou nommés (Overture),
// hauteurs et position des clochers relevées dans la BD TOPO de l'IGN, style de façade choisi d'après
// la nature du bâtiment, son époque et sa description. Voir lieux-importants.md.

import donnees from './lieux.json';
import type { Couche } from './lire-ville';
import { dansPolygone, polygoneDe } from './reperes';

export type Famille = 'culte' | 'savoir' | 'repere' | 'art' | 'fete' | 'commerce' | 'eau';

export interface Lieu {
  nom: string;
  famille: Famille;
  type_osm: string | null;
  secteur: boolean;
  lat: number;
  lon: number;
  /** generique, eglise, monument, moderne, ecole, halle, verre ; dessin = repère déjà dessiné */
  style: string;
  mur: string | null;
  toit: string | null;
  forme_toit: 'plat' | 'pente';
  ign: { hauteur: number | null; nature: string; usage: string; annee: number | null } | null;
  batiments: { x: number; y: number; h: number | null; principal: boolean }[];
  clochers: Clocher[];
  /** d'où viennent les couleurs et le clocher : orthophoto IGN, photo, ou estimation */
  releve?: { toit: string | null; mur: string | null; clocher: string | null };
}

/**
 * Clocher relevé par l'IGN (position). Forme et hauteur d'après les photos : pavillon (toit de
 * tuiles bas), fleche (flèche de pierre), terrasse (sommet plat), cone (tourelle coiffée),
 * coupole (vue aérienne : la Sainte-Famille).
 */
export interface Clocher {
  x: number;
  y: number;
  /** haut de la maçonnerie (m) */
  h: number;
  forme: 'pavillon' | 'fleche' | 'terrasse' | 'cone' | 'coupole';
  /** côté de la tour, ou diamètre de la coupole (m) */
  cote: number;
  /** hauteur de la flèche ou du cône (m) */
  fleche?: number;
  /** coupole posée sur le toit : bas du tambour (m) ; sans base, la coupole coiffe une tour */
  base?: number;
  /** couleur de la couverture, si elle n'est pas en tuiles ni en pierre (coupole blanche…) */
  couv?: string;
}

export const LIEUX = (donnees as unknown as { lieux: Lieu[] }).lieux;

/** Numéro du style de façade dans le shader des bâtiments (0 = générique, celui des SVG). */
export const STYLE_FACADE: Record<string, number> = {
  generique: 0,
  eglise: 1,
  monument: 2,
  moderne: 3,
  ecole: 4,
  halle: 5,
  verre: 6,
};
export const STYLE_CLOCHER = 7;

export interface FicheBatiment {
  lieu: number;
  style: number;
  mur: string | null;
  toit: string | null;
  /** hauteur des murs (m) : celle de l'IGN pour le bâtiment principal */
  h: number | null;
  plat: boolean;
  clochers: Clocher[];
}

/**
 * Relie chaque bâtiment d'un lieu à son volume dans la couche : le point de la fiche est dans
 * l'emprise. Les repères déjà dessinés (style « dessin ») gardent leur sprite.
 */
export function fichesBatiments(c: Couche): Map<number, FicheBatiment> {
  const boites = new Float32Array(c.n * 4);
  for (let b = 0; b < c.n; b++) {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (let i = c.debut[b]!; i < c.debut[b + 1]!; i++) {
      const x = c.pts[2 * i]!;
      const y = c.pts[2 * i + 1]!;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
    boites.set([x0, y0, x1, y1], b * 4);
  }
  const fiches = new Map<number, FicheBatiment>();
  LIEUX.forEach((l, k) => {
    if (l.style === 'dessin') return;
    for (const p of l.batiments) {
      for (let b = 0; b < c.n; b++) {
        if (p.x < boites[4 * b]! || p.x > boites[4 * b + 2]!) continue;
        if (p.y < boites[4 * b + 1]! || p.y > boites[4 * b + 3]!) continue;
        if (!dansPolygone(polygoneDe(c, b), p.x, p.y)) continue;
        fiches.set(b, {
          lieu: k,
          style: STYLE_FACADE[l.style] ?? 0,
          mur: l.mur,
          toit: l.toit,
          h: p.h,
          plat: l.forme_toit === 'plat',
          clochers: p.principal ? l.clochers : [],
        });
        break;
      }
    }
  });
  return fiches;
}

export const NOM_FAMILLE: Record<Famille, string> = {
  culte: 'culte',
  savoir: 'savoir',
  repere: 'repère',
  art: 'art',
  fete: 'fête',
  commerce: 'commerce',
  eau: 'eau',
};
