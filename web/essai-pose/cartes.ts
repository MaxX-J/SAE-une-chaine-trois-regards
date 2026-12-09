// Cartes au sol, peintes dans des canevas puis lues par les shaders, en coordonnées des données :
// - plan : chaussées (R), eau (V), végétation (B), 4096 px sur 4,4 km (≈ 1 m le pixel) ;
// - lampadaires : la lumière des réverbères (halos au sol, bas des façades), fixe ;
// - traces : la lumière laissée par les balades, qui s'accumule comme sur une pose longue.
import * as THREE from 'three';
import type { Ville } from '../essai-ville/lire-ville';
import { aleatoire, B } from './donnees';

const DEMI: Record<number, number> = { 1: 5, 2: 3.75, 3: 2.75, 4: 1.75, 5: 2.5, 6: 0.8, 7: 1.5 };
/** Sols « verts » (couche parc) : 1 dense (parc, cimetière, bois, jardins, verger), 0,5 ras. */
const VERT: Record<number, number> = {
  1: 1,
  2: 1,
  3: 0.45,
  4: 1,
  5: 0.45,
  6: 0.55,
  10: 0.5,
  11: 0.8,
  12: 0.8,
};
const MINERAL = new Set([7, 8, 9]);

export interface Lampe {
  x: number;
  y: number;
  /** 0 sodium (orange), 1 blanc chaud, 2 blanc des places */
  sorte: number;
  force: number;
}

function canevas(n: number) {
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const ctx = c.getContext('2d', { willReadFrequently: false })!;
  return { c, ctx, k: n / (2 * B) };
}

function texture(c: HTMLCanvasElement, couleur: boolean) {
  const t = new THREE.CanvasTexture(c);
  t.flipY = false;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.colorSpace = couleur ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 4;
  return t;
}

function trace(ctx: CanvasRenderingContext2D, k: number, pts: Float32Array, a: number, b: number) {
  ctx.beginPath();
  for (let i = a; i < b; i++) {
    const X = (pts[2 * i]! + B) * k;
    const Y = (pts[2 * i + 1]! + B) * k;
    if (i === a) ctx.moveTo(X, Y);
    else ctx.lineTo(X, Y);
  }
}

export function peindrePlan(v: Ville) {
  const { c, ctx, k } = canevas(4096);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.globalCompositeOperation = 'lighter';
  // végétation et places
  for (let p = 0; p < v.parc.n; p++) {
    const code = v.parc.attr[p]!;
    trace(ctx, k, v.parc.pts, v.parc.debut[p]!, v.parc.debut[p + 1]!);
    ctx.closePath();
    if (MINERAL.has(code)) ctx.fillStyle = 'rgb(110,0,0)';
    else ctx.fillStyle = `rgb(0,0,${Math.round(255 * (VERT[code] ?? 0.6))})`;
    ctx.fill();
  }
  // eau
  ctx.fillStyle = 'rgb(0,255,0)';
  for (let p = 0; p < v.eau.n; p++) {
    trace(ctx, k, v.eau.pts, v.eau.debut[p]!, v.eau.debut[p + 1]!);
    ctx.closePath();
    ctx.fill();
  }
  // chaussées, des plus petites aux plus grandes ; voies ferrées à part (bleu-vert faible)
  ctx.globalCompositeOperation = 'source-over';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const cl of [6, 7, 5, 4, 3, 2, 1]) {
    ctx.strokeStyle = cl === 7 ? 'rgb(70,0,0)' : cl === 6 ? 'rgb(130,0,0)' : 'rgb(255,0,0)';
    ctx.lineWidth = Math.max(1, 2 * DEMI[cl]! * k);
    for (let e = 0; e < v.route.n; e++) {
      if (v.route.attr[e] !== cl) continue;
      trace(ctx, k, v.route.pts, v.route.debut[e]!, v.route.debut[e + 1]!);
      ctx.stroke();
    }
  }
  // ponts : tablier de chaussée par-dessus l'eau
  if (v.pont) {
    ctx.fillStyle = 'rgb(255,0,0)';
    for (let p = 0; p < v.pont.n; p++) {
      trace(ctx, k, v.pont.pts, v.pont.debut[p]!, v.pont.debut[p + 1]!);
      ctx.closePath();
      ctx.fill();
    }
  }
  const t = texture(c, false);
  t.generateMipmaps = true;
  return t;
}

/** Lampadaires le long des rues (un tous les 24 à 34 m, en quinconce) et sur les places. */
export function poserLampes(v: Ville, centre: [number, number]): Lampe[] {
  const out: Lampe[] = [];
  const dedans = (x: number, y: number) => Math.abs(x) < B - 40 && Math.abs(y) < B - 40;
  for (let e = 0; e < v.route.n; e++) {
    const cl = v.route.attr[e]!;
    if (cl > 5) continue;
    const pas = cl <= 2 ? 26 : cl === 5 ? 22 : 31;
    let reste = pas * aleatoire(e * 7 + 1);
    let cote = aleatoire(e) < 0.5 ? 1 : -1;
    for (let i = v.route.debut[e]!; i < v.route.debut[e + 1]! - 1; i++) {
      const ax = v.route.pts[2 * i]!;
      const ay = v.route.pts[2 * i + 1]!;
      const bx = v.route.pts[2 * i + 2]!;
      const by = v.route.pts[2 * i + 3]!;
      const L = Math.hypot(bx - ax, by - ay);
      if (L < 0.01) continue;
      const nx = -(by - ay) / L;
      const ny = (bx - ax) / L;
      let d = reste;
      while (d < L) {
        const x = ax + ((bx - ax) * d) / L + nx * cote * (DEMI[cl]! + 0.8);
        const y = ay + ((by - ay) * d) / L + ny * cote * (DEMI[cl]! + 0.8);
        if (dedans(x, y)) {
          const h = aleatoire(out.length * 13 + 5);
          const dc = Math.hypot(x - centre[0], y - centre[1]);
          // centre ancien : lanternes blanc chaud ; ailleurs le sodium domine
          const chaud = dc < 900 ? 0.65 : 0.28;
          out.push({
            x,
            y,
            sorte: cl === 5 ? 2 : h < chaud ? 1 : 0,
            force: (cl <= 2 ? 1.15 : cl === 5 ? 0.75 : 0.9) * (0.85 + 0.3 * aleatoire(out.length)),
          });
        }
        cote = -cote;
        d += pas;
      }
      reste = d - L;
    }
  }
  // places et pistes : une grille lâche de lanternes à l'intérieur
  for (let p = 0; p < v.parc.n; p++) {
    if (v.parc.attr[p] !== 9) continue;
    const a = v.parc.debut[p]!;
    const b = v.parc.debut[p + 1]!;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (let i = a; i < b; i++) {
      x0 = Math.min(x0, v.parc.pts[2 * i]!);
      x1 = Math.max(x1, v.parc.pts[2 * i]!);
      y0 = Math.min(y0, v.parc.pts[2 * i + 1]!);
      y1 = Math.max(y1, v.parc.pts[2 * i + 1]!);
    }
    for (let x = x0 + 9; x < x1; x += 18)
      for (let y = y0 + 9; y < y1; y += 18) {
        let dans = false;
        for (let i = a, j = b - 1; i < b; j = i++) {
          const xi = v.parc.pts[2 * i]!;
          const yi = v.parc.pts[2 * i + 1]!;
          const xj = v.parc.pts[2 * j]!;
          const yj = v.parc.pts[2 * j + 1]!;
          if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dans = !dans;
        }
        if (dans && dedans(x, y)) out.push({ x, y, sorte: 2, force: 0.7 });
      }
  }
  return out;
}

export const TEINTE_LAMPE = ['#FF9440', '#FFC98C', '#FFE1B8'];

export function peindreLampes(lampes: Lampe[], halos: [number, number][] = []) {
  const { c, ctx, k } = canevas(2048);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, c.width, c.height);
  // une tache par teinte, posée en addition
  const taches = TEINTE_LAMPE.map((teinte) => {
    const s = document.createElement('canvas');
    s.width = s.height = 64;
    const g = s.getContext('2d')!;
    const rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    rg.addColorStop(0, teinte);
    rg.addColorStop(0.25, teinte + 'aa');
    rg.addColorStop(0.6, teinte + '33');
    rg.addColorStop(1, teinte + '00');
    g.fillStyle = rg;
    g.fillRect(0, 0, 64, 64);
    return s;
  });
  ctx.globalCompositeOperation = 'lighter';
  const R = 15 * k; // rayon du halo : 15 m
  for (const l of lampes) {
    ctx.globalAlpha = 0.34 * l.force;
    ctx.drawImage(taches[l.sorte]!, (l.x + B) * k - R, (l.y + B) * k - R, 2 * R, 2 * R);
  }
  // une grande flaque chaude au pied des repères
  const RR = 55 * k;
  for (const [x, y] of halos) {
    ctx.globalAlpha = 0.5;
    ctx.drawImage(taches[1]!, (x + B) * k - RR, (y + B) * k - RR, 2 * RR, 2 * RR);
  }
  ctx.globalAlpha = 1;
  const t = texture(c, true);
  return t;
}

/** Lumière des balades : un canevas net où l'on ajoute les tronçons parcourus, flouté à l'envoi. */
export class LumiereTraces {
  readonly texture: THREE.CanvasTexture;
  private nette = canevas(1024);
  private flou = canevas(1024);
  private sale = false;

  constructor() {
    for (const c of [this.nette, this.flou]) {
      c.ctx.fillStyle = '#000';
      c.ctx.fillRect(0, 0, 1024, 1024);
    }
    this.nette.ctx.globalCompositeOperation = 'lighter';
    this.nette.ctx.lineCap = 'round';
    this.nette.ctx.lineJoin = 'round';
    this.texture = texture(this.flou.c, true);
    this.texture.generateMipmaps = true;
    this.texture.minFilter = THREE.LinearMipmapLinearFilter;
  }

  /** Ajoute un tronçon (coordonnées des données) d'une couleur, d'une force 0-1. */
  ajouter(pts: [number, number][], couleur: string, force: number) {
    if (pts.length < 2) return;
    const { ctx, k } = this.nette;
    ctx.strokeStyle = couleur;
    ctx.globalAlpha = 0.11 * force;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    pts.forEach(([x, y], i) => {
      const X = (x + B) * k;
      const Y = (y + B) * k;
      if (i === 0) ctx.moveTo(X, Y);
      else ctx.lineTo(X, Y);
    });
    ctx.stroke();
    ctx.globalAlpha = 1;
    this.sale = true;
  }

  /** Recopie floutée vers la texture (au plus quelques fois par seconde). */
  envoyer() {
    if (!this.sale) return;
    this.sale = false;
    const { ctx } = this.flou;
    ctx.filter = 'none';
    ctx.globalCompositeOperation = 'copy';
    ctx.filter = 'blur(3px)';
    ctx.drawImage(this.nette.c, 0, 0);
    ctx.filter = 'none';
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.6;
    ctx.drawImage(this.nette.c, 0, 0);
    ctx.globalAlpha = 1;
    this.texture.needsUpdate = true;
  }
}
