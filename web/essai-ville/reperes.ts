// Les dix repères, calés sur le vrai lieu.
//
// Un repère est soit un « dessin » (le SVG de withRen prend la place du vrai bâtiment), soit un
// « lieu » (OpenStreetMap le dessine déjà : allées, cimetière, pont ; on ne pose rien par-dessus,
// on garnit le vrai tracé ailleurs, dans terrains.ts et ponts.ts).
//
// Pour un dessin : position = centre du vrai bâtiment (Overture / OSM, plus l'arrêt de bus du même
// nom), taille = celle du vrai bâtiment (même échelle dans les trois directions : une projection
// orthographique le permet sans fausser le dessin), et tout ce que la ville dessinait déjà à cet
// endroit est retiré : le volume OSM du bâtiment, ceux que le dessin recouvre, le décor posé dessous,
// le sol propre au lieu (la pelouse du stade sous les arènes). Les bâtiments retirés deviennent
// un sol de place, pour que le dessin ne flotte pas sur du papier.
import type { Couche } from './lire-ville';
import { iso } from './geo';

export interface Repere {
  id: string;
  nom: string;
  lat: number;
  lon: number;
  mode: 'dessin' | 'lieu';
  /** Agrandissement du dessin pour atteindre la taille du vrai bâtiment. */
  echelle?: number;
  /** Dessin tourné d'un quart de tour (outils/pivoter.py) : plus proche du vrai sens. */
  pivote?: boolean;
  rond?: boolean;
}

export const REPERES: Repere[] = [
  // bâtiment OSM « Cathédrale Saint-Nazaire », 1 559 m²
  {
    id: 'cathedrale-saint-nazaire',
    nom: 'Cathédrale Saint-Nazaire',
    lat: 43.34151,
    lon: 3.21005,
    mode: 'dessin',
    echelle: 1.1,
  },
  // bâtiment de 896 m² au pied du beffroi
  {
    id: 'hotel-de-ville',
    nom: 'Hôtel de ville',
    lat: 43.34299,
    lon: 3.21357,
    mode: 'dessin',
    echelle: 1.15,
  },
  // bâtiment OSM « Les Halles », 2 757 m² (l'ancien point était l'arrêt de bus, 30 m à côté)
  {
    id: 'halles',
    nom: 'Les Halles',
    lat: 43.34349,
    lon: 3.21181,
    mode: 'dessin',
    echelle: 1.6,
    pivote: true,
  },
  // surface piétonne OSM « Allées Paul-Riquet », 597 × 61 m : garnie de platanes (terrains.ts)
  {
    id: 'allees-paul-riquet',
    nom: 'Allées Paul-Riquet',
    lat: 43.34218,
    lon: 3.21722,
    mode: 'lieu',
  },
  // pont OSM « Pont Vieux », 239 × 11 m : dessiné en arches de pierre (ponts.ts)
  { id: 'pont-vieux', nom: 'Pont-Vieux', lat: 43.33919, lon: 3.20775, mode: 'lieu' },
  // bâtiment OSM « Gare de Béziers », 127 × 13 m
  { id: 'gare', nom: 'Gare', lat: 43.33629, lon: 3.2189, mode: 'dessin', echelle: 1.35 },
  // cimetière OSM, 48 088 m² : tombes, chapelles et cyprès (terrains.ts)
  { id: 'cimetiere-vieux', nom: 'Cimetière Vieux', lat: 43.35047, lon: 3.21374, mode: 'lieu' },
  // bâtiment OSM « Polygone Béziers », 19 629 m²
  { id: 'polygone', nom: 'Polygone', lat: 43.33559, lon: 3.22549, mode: 'dessin', echelle: 2.4 },
  // stade OSM « Arènes de Béziers », 106 m de diamètre
  {
    id: 'arenes',
    nom: 'Arènes',
    lat: 43.34339,
    lon: 3.22876,
    mode: 'dessin',
    echelle: 2.15,
    rond: true,
  },
  // milieu des huit bassins OSM (escalier orienté à 18° de l'axe du dessin tourné)
  {
    id: 'ecluses-fonseranes',
    nom: 'Écluses de Fonseranes',
    lat: 43.33069,
    lon: 3.1999,
    mode: 'dessin',
    echelle: 1.6,
    pivote: true,
  },
];

export const position = (r: Repere) => iso(r.lon, r.lat);

/** Contour convexe (repère iso) de ce que le dessin couvre au sol, agrandi de « marge » mètres. */
export function emprise(r: Repere, empriseM: [number, number], marge = 0): number[][] {
  const [x, y] = position(r);
  const k = r.echelle ?? 1;
  let [w, d] = empriseM;
  if (r.pivote) [w, d] = [d, w];
  const hx = (w * k) / 2 + marge;
  const hy = (d * k) / 2 + marge;
  if (r.rond) {
    return Array.from({ length: 32 }, (_, i) => {
      const a = (i / 32) * Math.PI * 2;
      return [x + hx * Math.cos(a), y + hy * Math.sin(a)];
    });
  }
  return [
    [x - hx, y - hy],
    [x + hx, y - hy],
    [x + hx, y + hy],
    [x - hx, y + hy],
  ];
}

export function dansPolygone(P: number[][], x: number, y: number) {
  let r = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const [xi, yi] = P[i]!;
    const [xj, yj] = P[j]!;
    if (yi! > y !== yj! > y && x < ((xj! - xi!) * (y - yi!)) / (yj! - yi!) + xi!) r = !r;
  }
  return r;
}

export function aire(P: number[][]) {
  let a = 0;
  for (let i = 0; i < P.length; i++) {
    const [ax, ay] = P[i]!;
    const [bx, by] = P[(i + 1) % P.length]!;
    a += ax! * by! - bx! * ay!;
  }
  return Math.abs(a) / 2;
}

/** Découpe d'un polygone par un contour convexe antihoraire (Sutherland-Hodgman). */
export function decouper(P: number[][], C: number[][]) {
  let sortie = P;
  for (let i = 0; i < C.length && sortie.length; i++) {
    const [ax, ay] = C[i]!;
    const [bx, by] = C[(i + 1) % C.length]!;
    const cote = (p: number[]) => (bx! - ax!) * (p[1]! - ay!) - (by! - ay!) * (p[0]! - ax!);
    const entree = sortie;
    sortie = [];
    for (let j = 0; j < entree.length; j++) {
      const p = entree[j]!;
      const q = entree[(j + 1) % entree.length]!;
      const cp = cote(p);
      const cq = cote(q);
      if (cp >= 0) sortie.push(p);
      if (cp >= 0 !== cq >= 0) {
        const t = cp / (cp - cq);
        sortie.push([p[0]! + (q[0]! - p[0]!) * t, p[1]! + (q[1]! - p[1]!) * t]);
      }
    }
  }
  return sortie;
}

export function polygoneDe(c: Couche, e: number) {
  const P: number[][] = [];
  for (let i = c.debut[e]!; i < c.debut[e + 1]!; i++) P.push([c.pts[2 * i]!, c.pts[2 * i + 1]!]);
  return P;
}

export interface Retraits {
  /** 1 = bâtiment OSM retiré (remplacé par un dessin). */
  batiments: Uint8Array;
  /** Contours des bâtiments retirés : sol de place. */
  places: number[][][];
  /** Sols propres à un repère (pelouse des arènes) : passés en sol de place. */
  sols: Set<number>;
  /** Vrai si (x, y) est sous un dessin de repère : on n'y pose ni arbre, ni passant, ni tombe. */
  sous: (x: number, y: number) => boolean;
}

export function retraits(
  bat: Couche,
  parc: Couche,
  empriseDe: (id: string) => [number, number],
): Retraits {
  const dessins = REPERES.filter((r) => r.mode === 'dessin');
  const contours = dessins.map((r) => emprise(r, empriseDe(r.id)));
  const marges = dessins.map((r) => emprise(r, empriseDe(r.id), 1.5));
  const batiments = new Uint8Array(bat.n);
  const places: number[][][] = [];
  for (let b = 0; b < bat.n; b++) {
    const P = polygoneDe(bat, b);
    let cx = 0;
    let cy = 0;
    for (const [x, y] of P) {
      cx += x!;
      cy += y!;
    }
    cx /= P.length;
    cy /= P.length;
    const a = aire(P);
    dessins.forEach((r, i) => {
      if (batiments[b]) return;
      const [x, y] = position(r);
      if (Math.hypot(cx - x, cy - y) > 260) return;
      // le vrai bâtiment (il contient le point du repère), ceux dont le centre est sous le dessin,
      // ceux que le dessin recouvre au moins au tiers
      const C = contours[i]!;
      if (dansPolygone(P, x, y) || dansPolygone(C, cx, cy) || aire(decouper(P, C)) > a / 3) {
        batiments[b] = 1;
        places.push(P);
      }
    });
  }
  const sols = new Set<number>();
  for (let e = 0; e < parc.n; e++) {
    const P = polygoneDe(parc, e);
    dessins.forEach((r, i) => {
      const [x, y] = position(r);
      if (dansPolygone(P, x, y) && aire(P) < 3 * aire(contours[i]!)) sols.add(e);
    });
  }
  return {
    batiments,
    places,
    sols,
    sous: (x, y) => marges.some((C) => dansPolygone(C, x, y)),
  };
}
