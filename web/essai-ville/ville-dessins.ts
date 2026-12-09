// Essai « ville en dessins » (09/12, demande de Rahim) : la ville ordinaire n'est plus faite de
// volumes OSM mais des bâtiments génériques SVG de la bible (assets/batiments/generiques), posés
// moins densément. Les lieux importants (lieux.ts) et les repères gardent leur rendu ; chaque
// bâtiment qui abrite un commerce (Overture places, commerces.json) reçoit un immeuble à commerces.
// ?bati=volumes rend la ville en volumes, comme avant.
import donnees from './commerces.json';
import type { Couche } from './lire-ville';
import { aire, dansPolygone, polygoneDe } from './reperes';
import { aleatoire } from './batiments';
import { iso } from './geo';
import { quartierDe, type Quartier } from './quartiers';
import type { Pose } from './sprites';

export const DESSINS = new URLSearchParams(location.search).get('bati') !== 'volumes';

/** Côté de la case (m) : un bâtiment dessiné par case au plus. */
const CASE = 17;
/** Emprise du générique (m), x puis y (generiques.py, FOOT). */
const EMPRISE: Record<string, [number, number]> = {
  'maison-ville-r2': [8, 9],
  'maison-ville-r3': [7, 10],
  'maison-etroite': [4.6, 9],
  'immeuble-commerce': [12, 11],
  'immeuble-bourgeois': [16, 13],
  'maison-angle': [10, 10],
  'maison-faubourg': [7, 8],
  'maison-maitre': [12, 13],
  residence: [24, 12],
  chai: [22, 12],
};

/**
 * Sens du contour : vrai si ses longs murs suivent plutôt l'axe x du repère (moyenne des
 * directions des côtés sur l'angle double, pondérée par leur longueur).
 */
function suitX(P: number[][]) {
  let c = 0;
  for (let i = 0; i < P.length; i++) {
    const [ax, ay] = P[i]!;
    const [bx, by] = P[(i + 1) % P.length]!;
    const dx = bx! - ax!;
    const dy = by! - ay!;
    const L = Math.hypot(dx, dy);
    if (L < 1e-6) continue;
    c += (dx * dx - dy * dy) / L; // L cos 2θ
  }
  return c >= 0;
}

/** Demi-diagonale au sol de chaque générique (manifest.json, emprise_m), pour ne pas les chevaucher. */
const RAYON: Record<string, number> = {
  'maison-ville-r2': 6,
  'maison-ville-r3': 6.1,
  'maison-etroite': 5,
  'immeuble-commerce': 8.1,
  'immeuble-bourgeois': 10.3,
  'maison-angle': 7.1,
  'maison-faubourg': 5.3,
  'maison-maitre': 8.8,
  residence: 13.4,
  chai: 12.5,
};

export interface VilleDessinee {
  /** id du dessin (« immeuble-commerce-b ») vers ses poses. */
  poses: Map<string, Pose[]>;
  places: number;
  commerces: number;
  caches: number;
  /** Vrai si (x, y) tombe sur un bâtiment dessiné : ni arbre ni passant. */
  sous: (x: number, y: number) => boolean;
}

function choisirType(a: number, dCentre: number, commerce: boolean, h: number): string {
  if (commerce) return h < 0.25 ? 'maison-angle' : 'immeuble-commerce';
  const centre = dCentre < 900;
  if (a > 700) return centre ? 'immeuble-bourgeois' : h < 0.3 ? 'chai' : 'residence';
  if (a > 300) return centre ? 'immeuble-bourgeois' : h < 0.5 ? 'maison-maitre' : 'residence';
  if (a > 130) return centre ? 'maison-ville-r3' : h < 0.5 ? 'maison-ville-r2' : 'maison-faubourg';
  return centre ? (h < 0.4 ? 'maison-etroite' : 'maison-ville-r2') : 'maison-faubourg';
}

/**
 * Choisit les bâtiments dessinés et marque tous les bâtiments ordinaires comme retirés des volumes
 * (dans « retires »). Les lieux importants (« garder ») restent en volume.
 */
export function dessinerVille(
  bat: Couche,
  retires: Uint8Array,
  garder: (b: number) => boolean,
  quartiers: Quartier[],
  centre: [number, number],
): VilleDessinee {
  // commerces indexés par case
  const comm = new Map<string, [number, number][]>();
  for (const c of donnees.commerces) {
    const p = iso(c.lon, c.lat);
    const k = `${Math.floor(p[0] / CASE)},${Math.floor(p[1] / CASE)}`;
    (comm.get(k) ?? comm.set(k, []).get(k)!).push(p);
  }
  const cands: { b: number; x: number; y: number; a: number; commerce: boolean; x_: boolean }[] = [];
  for (let b = 0; b < bat.n; b++) {
    if (retires[b] || garder(b)) continue;
    const P = polygoneDe(bat, b);
    let x = 0;
    let y = 0;
    for (const [px, py] of P) {
      x += px!;
      y += py!;
    }
    x /= P.length;
    y /= P.length;
    const a = aire(P);
    const gx = Math.floor(x / CASE);
    const gy = Math.floor(y / CASE);
    let commerce = false;
    for (let i = -1; i <= 1 && !commerce; i++)
      for (let j = -1; j <= 1 && !commerce; j++)
        for (const [cx, cy] of comm.get(`${gx + i},${gy + j}`) ?? [])
          if (dansPolygone(P, cx, cy)) commerce = true;
    retires[b] = 1;
    if (a >= 35 || commerce) cands.push({ b, x, y, a, commerce, x_: suitX(P) });
  }
  // les commerces d'abord, puis les plus grands : un dessin par case, sans chevauchement
  cands.sort((p, q) => Number(q.commerce) - Number(p.commerce) || q.a - p.a);
  const pris = new Map<string, { x: number; y: number; r: number }[]>();
  const poses = new Map<string, Pose[]>();
  const cases = new Set<string>();
  let commerces = 0;
  for (const c of cands) {
    const gx = Math.floor(c.x / CASE);
    const gy = Math.floor(c.y / CASE);
    const k = `${gx},${gy}`;
    if (cases.has(k)) continue;
    const h = aleatoire(c.b + 271);
    const type = choisirType(c.a, Math.hypot(c.x - centre[0], c.y - centre[1]), c.commerce, h);
    const r = RAYON[type]!;
    let libre = true;
    for (let i = -1; i <= 1 && libre; i++)
      for (let j = -1; j <= 1 && libre; j++)
        for (const o of pris.get(`${gx + i},${gy + j}`) ?? [])
          if (Math.hypot(o.x - c.x, o.y - c.y) < (o.r + r) * 0.8) libre = false;
    if (!libre) continue;
    cases.add(k);
    (pris.get(k) ?? pris.set(k, []).get(k)!).push({ x: c.x, y: c.y, r });
    // le générique est tourné (outils/pivoter.py --generiques) si son long côté ne suit pas
    // celui du vrai bâtiment
    const [W, D] = EMPRISE[type]!;
    const pivote = W >= D !== c.x_;
    const id = `${type}-${'abc'[Math.floor(aleatoire(c.b + 911) * 3)]}${pivote ? '-pivote' : ''}`;
    (poses.get(id) ?? poses.set(id, []).get(id)!).push({
      x: c.x,
      y: c.y,
      quartier: quartierDe(quartiers, c.x, c.y),
    });
    if (c.commerce) commerces++;
  }
  let places = 0;
  for (const l of poses.values()) places += l.length;
  const sous = (x: number, y: number) => {
    const gx = Math.floor(x / CASE);
    const gy = Math.floor(y / CASE);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const o of pris.get(`${gx + i},${gy + j}`) ?? [])
          if (Math.hypot(o.x - x, o.y - y) < o.r * 0.85) return true;
    return false;
  };
  return { poses, places, commerces, caches: cands.length - places, sous };
}
