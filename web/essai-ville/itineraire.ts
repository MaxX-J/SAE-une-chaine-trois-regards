// Les balades passent par les rues : graphe des rues et chemins (Dijkstra avec heuristique, A*).
import { PROPRE } from './propre';
// Les tronçons d'Overture partagent leurs extrémités aux carrefours : on fusionne les sommets
// à 0,5 m près. Les voies ferrées sont exclues.
import type { Ville } from './lire-ville';

export class Reseau {
  xs: number[] = [];
  ys: number[] = [];
  voisins: number[][] = [];
  /** Classe de rue de chaque arête (clé : arete(a, b)). */
  classe = new Map<number, number>();
  private cles = new Map<string, number>();
  private grille = new Map<string, number[]>();
  private static CASE = 40;

  /** Sommets de la plus grande composante connexe : on ne part et n'arrive que là. */
  principal: Uint8Array = new Uint8Array(0);

  constructor(v: Ville) {
    for (let e = 0; e < v.route.n; e++) {
      if (v.route.attr[e] === 7) continue;
      let avant = -1;
      for (let i = v.route.debut[e]!; i < v.route.debut[e + 1]!; i++) {
        const s = this.sommet(v.route.pts[2 * i]!, v.route.pts[2 * i + 1]!);
        if (avant >= 0 && avant !== s && !this.classe.has(this.arete(avant, s))) {
          this.voisins[avant]!.push(s);
          this.voisins[s]!.push(avant);
          this.classe.set(this.arete(avant, s), v.route.attr[e]!);
        }
        avant = s;
      }
    }
    // composantes connexes : quelques chemins isolés (cours, passages) ne rejoignent pas les rues
    const n = this.xs.length;
    const comp = new Int32Array(n).fill(-1);
    let meilleure = 0;
    let taille = 0;
    for (let s = 0, c = 0; s < n; s++, c++) {
      if (comp[s]! >= 0) {
        c--;
        continue;
      }
      const pile = [s];
      comp[s] = c;
      let t = 0;
      while (pile.length) {
        const u = pile.pop()!;
        t++;
        for (const w of this.voisins[u]!)
          if (comp[w]! < 0) {
            comp[w] = c;
            pile.push(w);
          }
      }
      if (t > taille) {
        taille = t;
        meilleure = c;
      }
    }
    this.principal = Uint8Array.from(comp, (c) => (c === meilleure ? 1 : 0));
  }

  arete(a: number, b: number) {
    return a < b ? a * 1e7 + b : b * 1e7 + a;
  }

  private sommet(x: number, y: number) {
    // fusion à 0,75 m près, en regardant aussi les cases voisines (pas d'effet de bord d'arrondi)
    const gx = Math.round(x);
    const gy = Math.round(y);
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++) {
        const j = this.cles.get(`${gx + a},${gy + b}`);
        if (j !== undefined && (this.xs[j]! - x) ** 2 + (this.ys[j]! - y) ** 2 < 0.5625) return j;
      }
    const cle = `${gx},${gy}`;
    let i = this.cles.get(cle);
    if (i === undefined) {
      i = this.xs.length;
      this.cles.set(cle, i);
      this.xs.push(x);
      this.ys.push(y);
      this.voisins.push([]);
      const g = `${Math.floor(x / Reseau.CASE)},${Math.floor(y / Reseau.CASE)}`;
      const l = this.grille.get(g);
      if (l) l.push(i);
      else this.grille.set(g, [i]);
    }
    return i;
  }

  plusProche(x: number, y: number) {
    const gx = Math.floor(x / Reseau.CASE);
    const gy = Math.floor(y / Reseau.CASE);
    let best = -1;
    let bd = Infinity;
    for (let r = 0; r < 30 && (best < 0 || r < 2); r++) {
      for (let i = -r; i <= r; i++) {
        for (const [a, b] of [
          [gx + i, gy - r],
          [gx + i, gy + r],
          [gx - r, gy + i],
          [gx + r, gy + i],
        ]) {
          for (const s of this.grille.get(`${a},${b}`) ?? []) {
            if (!this.principal[s]) continue;
            const d = (this.xs[s]! - x) ** 2 + (this.ys[s]! - y) ** 2;
            if (d < bd) {
              bd = d;
              best = s;
            }
          }
        }
      }
    }
    return best;
  }

  /** Chemin le plus court par les rues entre deux points : la suite des sommets (vide à défaut). */
  chemin(ax: number, ay: number, bx: number, by: number): number[] {
    const a = this.plusProche(ax, ay);
    const b = this.plusProche(bx, by);
    if (a < 0 || b < 0) return [];
    const n = this.xs.length;
    const dist = new Float64Array(n).fill(Infinity);
    const prec = new Int32Array(n).fill(-1);
    const h = (s: number) => Math.hypot(this.xs[s]! - this.xs[b]!, this.ys[s]! - this.ys[b]!);
    const tas: [number, number][] = [];
    const pousser = (f: number, s: number) => {
      tas.push([f, s]);
      let i = tas.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (tas[p]![0] <= tas[i]![0]) break;
        [tas[p], tas[i]] = [tas[i]!, tas[p]!];
        i = p;
      }
    };
    const sortir = () => {
      const top = tas[0]!;
      const fin = tas.pop()!;
      if (tas.length) {
        tas[0] = fin;
        let i = 0;
        for (;;) {
          const l = 2 * i + 1;
          const r = l + 1;
          let m = i;
          if (l < tas.length && tas[l]![0] < tas[m]![0]) m = l;
          if (r < tas.length && tas[r]![0] < tas[m]![0]) m = r;
          if (m === i) break;
          [tas[m], tas[i]] = [tas[i]!, tas[m]!];
          i = m;
        }
      }
      return top;
    };
    dist[a] = 0;
    pousser(h(a), a);
    while (tas.length) {
      const [, s] = sortir();
      if (s === b) break;
      for (const t of this.voisins[s]!) {
        const nd = dist[s]! + Math.hypot(this.xs[t]! - this.xs[s]!, this.ys[t]! - this.ys[s]!);
        if (nd < dist[t]!) {
          dist[t] = nd;
          prec[t] = s;
          pousser(nd + h(t), t);
        }
      }
    }
    if (prec[b]! < 0 && a !== b) return [];
    const out: number[] = [];
    for (let s = b; s >= 0; s = prec[s]!) out.push(s);
    return out.reverse();
  }
}

/**
 * Zigzag de la tension (palette.md) : le tracé reste dans la rue, il se casse plus ou moins.
 * L'amplitude et le pas viennent de la tension, les écarts du hasard du message : toujours les mêmes.
 */
export function zigzag(
  pts: [number, number][],
  tension: number,
  hasard: () => number,
): [number, number][] {
  if (tension < 0.12 || pts.length < 2) return pts;
  // essai propre : zigzag plus doux (pas plus long, amplitude divisée par deux)
  const pas = PROPRE ? 12 - 5 * tension : 9 - 5 * tension;
  const amp = PROPRE ? 0.25 + 0.9 * tension : 0.4 + 1.8 * tension;
  const out: [number, number][] = [pts[0]!];
  let signe = 1;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i]!;
    const [bx, by] = pts[i + 1]!;
    const L = Math.hypot(bx - ax, by - ay);
    if (L < 0.01) continue;
    const nx = -(by - ay) / L;
    const ny = (bx - ax) / L;
    for (let d = pas; d < L - pas * 0.5; d += pas) {
      const k = d / L;
      const a = amp * signe * (0.6 + 0.4 * hasard());
      out.push([ax + (bx - ax) * k + nx * a, ay + (by - ay) * k + ny * a]);
      signe = -signe;
    }
    out.push([bx, by]);
  }
  return out;
}
