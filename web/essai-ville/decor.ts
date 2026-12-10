// Placement du décor de l'essai : arbres le long des grands axes et dans les parcs, passants
// et mobilier sur les trottoirs. Tirage pseudo-aléatoire à graine fixe : même ville à chaque chargement.
import type { Ville } from './lire-ville';
import type { Pose } from './sprites';
import { quartierDe, type Quartier } from './quartiers';

export function hasard(graine: number) {
  let a = graine >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DEMI_LARGEUR: Record<number, number> = { 1: 5.5, 2: 4, 3: 3, 4: 1.75, 5: 2.5, 6: 0.8 };

interface Troncon {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  L: number;
  cl: number;
}

function troncons(v: Ville, classes: number[], rayon: number): Troncon[] {
  const out: Troncon[] = [];
  for (let e = 0; e < v.route.n; e++) {
    const cl = v.route.attr[e]!;
    if (!classes.includes(cl)) continue;
    for (let i = v.route.debut[e]!; i < v.route.debut[e + 1]! - 1; i++) {
      const ax = v.route.pts[2 * i]!;
      const ay = v.route.pts[2 * i + 1]!;
      const bx = v.route.pts[2 * i + 2]!;
      const by = v.route.pts[2 * i + 3]!;
      if (Math.hypot(ax, ay) > rayon) continue;
      const L = Math.hypot(bx - ax, by - ay);
      if (L > 1) out.push({ ax, ay, bx, by, L, cl });
    }
  }
  return out;
}

function surTrottoir(t: Troncon, r: () => number, marge: number) {
  const k = r();
  const cote = r() < 0.5 ? -1 : 1;
  const w = (DEMI_LARGEUR[t.cl] ?? 2) + marge;
  const nx = (-(t.by - t.ay) / t.L) * w * cote;
  const ny = ((t.bx - t.ax) / t.L) * w * cote;
  return { x: t.ax + (t.bx - t.ax) * k + nx, y: t.ay + (t.by - t.ay) * k + ny };
}

function tirerPondere(ts: Troncon[], r: () => number) {
  const total = ts.reduce((s, t) => s + t.L, 0);
  return () => {
    let x = r() * total;
    for (const t of ts) if ((x -= t.L) <= 0) return t;
    return ts[ts.length - 1]!;
  };
}

export interface Decor {
  platanes: Pose[];
  lampadaires: Pose[];
  arbresParcs: Pose[][];
  passants: Pose[][];
  mobilier: Pose[][];
}

/** rayon : distance au centre (m) au-delà de laquelle on ne pose plus de décor. */
export function placerDecor(
  v: Ville,
  qs: Quartier[],
  nb: { platanes: number; lampadaires: number; parcs: number; passants: number; mobilier: number },
  types: { parcs: number; passants: number; mobilier: number },
  rayon = 2600,
): Decor {
  const r = hasard(501);
  const pose = (p: { x: number; y: number }): Pose => ({
    ...p,
    quartier: quartierDe(qs, p.x, p.y),
  });
  // Platanes : alignés le long des axes, tous les 11 m environ.
  const axes = troncons(v, [1, 2], rayon);
  const platanes: Pose[] = [];
  for (const t of axes) {
    for (let d = 5; d < t.L; d += 11) {
      for (const cote of [-1, 1]) {
        const w = (DEMI_LARGEUR[t.cl] ?? 4) + 1.2;
        const k = d / t.L;
        platanes.push(
          pose({
            x: t.ax + (t.bx - t.ax) * k + (-(t.by - t.ay) / t.L) * w * cote,
            y: t.ay + (t.by - t.ay) * k + ((t.bx - t.ax) / t.L) * w * cote,
          }),
        );
      }
    }
  }
  // au-delà du plafond, on en retire au hasard (et pas les derniers axes lus)
  while (platanes.length > nb.platanes) platanes.splice(Math.floor(r() * platanes.length), 1);
  // Lampadaires : tous les 30 m environ, en quinconce, le long des rues ordinaires et des axes.
  const lampadaires: Pose[] = [];
  let cote = 1;
  for (const t of troncons(v, [1, 2, 3], rayon * 0.8)) {
    for (let d = 8 + r() * 10; d < t.L; d += 30) {
      const w = (DEMI_LARGEUR[t.cl] ?? 3) + 0.9;
      const k = d / t.L;
      cote = -cote;
      lampadaires.push(
        pose({
          x: t.ax + (t.bx - t.ax) * k + (-(t.by - t.ay) / t.L) * w * cote,
          y: t.ay + (t.by - t.ay) * k + ((t.bx - t.ax) / t.L) * w * cote,
        }),
      );
    }
  }
  while (lampadaires.length > nb.lampadaires)
    lampadaires.splice(Math.floor(r() * lampadaires.length), 1);
  // Arbres des parcs : tirés dans les polygones de parc proches du centre.
  const arbresParcs: Pose[][] = Array.from({ length: types.parcs }, () => []);
  let essais = 0;
  let poses = 0;
  while (poses < nb.parcs && essais < nb.parcs * 40) {
    essais++;
    const e = Math.floor(r() * v.parc.n);
    if (v.parc.attr[e] !== 1) continue;
    const d0 = v.parc.debut[e]!;
    const d1 = v.parc.debut[e + 1]!;
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (let i = d0; i < d1; i++) {
      x0 = Math.min(x0, v.parc.pts[2 * i]!);
      x1 = Math.max(x1, v.parc.pts[2 * i]!);
      y0 = Math.min(y0, v.parc.pts[2 * i + 1]!);
      y1 = Math.max(y1, v.parc.pts[2 * i + 1]!);
    }
    if (Math.hypot((x0 + x1) / 2, (y0 + y1) / 2) > rayon) continue;
    const x = x0 + r() * (x1 - x0);
    const y = y0 + r() * (y1 - y0);
    let dedans = false;
    for (let i = d0, j = d1 - 1; i < d1; j = i++) {
      const xi = v.parc.pts[2 * i]!,
        yi = v.parc.pts[2 * i + 1]!,
        xj = v.parc.pts[2 * j]!,
        yj = v.parc.pts[2 * j + 1]!;
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dedans = !dedans;
    }
    if (!dedans) continue;
    arbresParcs[Math.floor(r() * types.parcs)]!.push(pose({ x, y }));
    poses++;
  }
  const rues = troncons(v, [3, 5, 2], rayon);
  const tirer = tirerPondere(rues, r);
  const passants: Pose[][] = Array.from({ length: types.passants }, () => []);
  for (let i = 0; i < nb.passants; i++)
    passants[Math.floor(r() * types.passants)]!.push(pose(surTrottoir(tirer(), r, -0.6)));
  const mobilier: Pose[][] = Array.from({ length: types.mobilier }, () => []);
  for (let i = 0; i < nb.mobilier; i++)
    mobilier[Math.floor(r() * types.mobilier)]!.push(pose(surTrottoir(tirer(), r, 0.3)));
  return { platanes, lampadaires, arbresParcs, passants, mobilier };
}
