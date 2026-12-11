// Les rues autour des maisons : vers où se penche un immeuble, et quels murs se font face de part et
// d'autre d'une rue (pour y tendre une guirlande).
import type { Ville } from '../essai-ville/lire-ville';
import type { Bati, Mur } from './bati';
import { DEMI } from './cartes';

/** Un point sur l'axe d'une rue, sa direction et sa demi-largeur. */
export interface PointDeRue {
  x: number;
  y: number;
  ux: number;
  uy: number;
  demi: number;
}

/** Deux murs qui se font face : les points d'accroche, la maison de chacun. */
export interface FaceAFace {
  a: [number, number];
  b: [number, number];
  ba: number;
  bb: number;
}

const CASE = 40;
const cle = (i: number, j: number) => (i + 4096) * 8192 + (j + 4096);
const ranger = (m: Map<number, number[]>, k: number, v: number) => {
  const l = m.get(k);
  if (l) l.push(v);
  else m.set(k, [v]);
};

export class Voirie {
  /** ax, ay, bx, by, demi-largeur */
  private seg: number[] = [];
  private rues = new Map<number, number[]>();
  private maisons = new Map<number, number[]>();
  private murs = new Map<number, Mur[]>();

  constructor(
    v: Ville,
    private readonly bati: Bati,
  ) {
    for (let e = 0; e < v.route.n; e++) {
      const cl = v.route.attr[e]!;
      if (cl > 5) continue;
      for (let i = v.route.debut[e]!; i < v.route.debut[e + 1]! - 1; i++) {
        const [ax, ay, bx, by] = v.route.pts.subarray(2 * i, 2 * i + 4) as unknown as number[];
        const L = Math.hypot(bx! - ax!, by! - ay!);
        if (L < 0.5) continue;
        const id = this.seg.length / 5;
        this.seg.push(ax!, ay!, bx!, by!, DEMI[cl] ?? 2.5);
        const vues = new Set<number>();
        for (let d = 0; d <= L + CASE / 2; d += CASE / 2) {
          const t = Math.min(1, d / L);
          vues.add(
            cle(
              Math.floor((ax! + (bx! - ax!) * t) / CASE),
              Math.floor((ay! + (by! - ay!) * t) / CASE),
            ),
          );
        }
        for (const k of vues) ranger(this.rues, k, id);
      }
    }
    for (let b = 0; b < bati.cx.length; b++)
      if (!bati.exclu[b])
        ranger(
          this.maisons,
          cle(Math.floor(bati.cx[b]! / CASE), Math.floor(bati.cy[b]! / CASE)),
          b,
        );
  }

  private *autour(m: Map<number, number[]>, x: number, y: number, rayon: number) {
    for (let i = Math.floor((x - rayon) / CASE); i <= Math.floor((x + rayon) / CASE); i++)
      for (let j = Math.floor((y - rayon) / CASE); j <= Math.floor((y + rayon) / CASE); j++)
        yield* m.get(cle(i, j)) ?? [];
  }

  /** Les maisons dont le centre est à moins de « rayon » mètres. */
  maisonsAutour(x: number, y: number, rayon: number): number[] {
    const out: number[] = [];
    for (const b of this.autour(this.maisons, x, y, rayon))
      if (Math.hypot(this.bati.cx[b]! - x, this.bati.cy[b]! - y) <= rayon) out.push(b);
    return out;
  }

  /** Le point de rue le plus proche, ou null. */
  proche(x: number, y: number, rayon = 60): PointDeRue | null {
    let best: PointDeRue | null = null;
    let bd = rayon;
    for (const id of this.autour(this.rues, x, y, rayon)) {
      const [ax, ay, bx, by, demi] = this.seg.slice(5 * id, 5 * id + 5) as [
        number,
        number,
        number,
        number,
        number,
      ];
      const [dx, dy] = [bx - ax, by - ay];
      const L2 = dx * dx + dy * dy;
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / L2));
      const [px, py] = [ax + dx * t, ay + dy * t];
      const d = Math.hypot(px - x, py - y);
      if (d >= bd) continue;
      bd = d;
      const L = Math.sqrt(L2);
      best = { x: px, y: py, ux: dx / L, uy: dy / L, demi };
    }
    return best;
  }

  /** Des points tous les « pas » mètres sur les rues, à moins de « rayon » mètres d'un point. */
  echantillons(x: number, y: number, rayon: number, pas: number): PointDeRue[] {
    const out: PointDeRue[] = [];
    for (const id of new Set(this.autour(this.rues, x, y, rayon))) {
      const [ax, ay, bx, by, demi] = this.seg.slice(5 * id, 5 * id + 5) as [
        number,
        number,
        number,
        number,
        number,
      ];
      const L = Math.hypot(bx - ax, by - ay);
      const [ux, uy] = [(bx - ax) / L, (by - ay) / L];
      for (let d = Math.min(pas, L) / 2; d < L; d += pas) {
        const p = { x: ax + ux * d, y: ay + uy * d, ux, uy, demi };
        if (Math.hypot(p.x - x, p.y - y) <= rayon) out.push(p);
      }
    }
    return out;
  }

  /** Les deux façades de part et d'autre de ce point de rue, si elles se font vraiment face. */
  enFace(p: PointDeRue, portee = 15): FaceAFace | null {
    const murs: [Mur, number][] = [];
    for (const b of this.autour(this.maisons, p.x, p.y, 45)) {
      if (Math.hypot(this.bati.cx[b]! - p.x, this.bati.cy[b]! - p.y) > 45) continue;
      let l = this.murs.get(b);
      if (!l) this.murs.set(b, (l = this.bati.murs(b)));
      for (const m of l) murs.push([m, b]);
    }
    const lancer = (vx: number, vy: number) => {
      let best: { p: [number, number]; b: number } | null = null;
      let bt = portee;
      for (const [m, b] of murs) {
        // la façade regarde la rue
        if (m.n[0] * vx + m.n[1] * vy > -0.55) continue;
        const [ex, ey] = [m.b[0] - m.a[0], m.b[1] - m.a[1]];
        const det = vx * ey - vy * ex;
        if (Math.abs(det) < 1e-6) continue;
        const [wx, wy] = [m.a[0] - p.x, m.a[1] - p.y];
        const t = (wx * ey - wy * ex) / det;
        const s = (wx * vy - wy * vx) / det;
        if (t <= 0.5 || t >= bt || s < 0 || s > 1) continue;
        bt = t;
        best = { p: [p.x + vx * t, p.y + vy * t], b };
      }
      return best;
    };
    const a = lancer(-p.uy, p.ux);
    const b = lancer(p.uy, -p.ux);
    return a && b && a.b !== b.b ? { a: a.p, b: b.p, ba: a.b, bb: b.b } : null;
  }
}
