// Les ponts, dessinés depuis leur vrai tracé (surfaces « bridge » d'OpenStreetMap) au lieu d'une
// rue posée à plat sur l'eau. Le Pont-Vieux est en pierre, à arches en plein cintre ; les autres
// ont un tablier sur piles. Le tablier monte depuis les rives (la carte est plate) jusqu'à sa
// hauteur au-dessus de l'eau. Les rues, les balades et le décor posés sur un pont suivent sa hauteur
// (altitude()), la chaussée à plat sous le pont n'est plus dessinée (sol.ts).
import * as THREE from 'three';
import type { Couche } from './lire-ville';
import { Volumes, placerQuartier, maillerVolumes } from './terrains';
import type { Quartier } from './quartiers';
import { hex } from './couleurs';
import { eclairage } from './batiments';

const PIERRE = '#D9C7A3';
const PIERRE_SOMBRE = '#BFAD8A';
const BETON = '#D2CCC0';
const CHAUSSEE = '#BDB6AA';
const GARDE_CORPS = '#5A5560';

interface Pont {
  /** point de départ, axe u (long), normale w, longueur, largeur */
  ox: number;
  oy: number;
  u: [number, number];
  w: [number, number];
  L: number;
  W: number;
  H: number;
  pierre: boolean;
}

function rectangle(P: number[][]) {
  let best: { u: [number, number]; s0: number; s1: number; t0: number; t1: number } | null = null;
  let aire = Infinity;
  for (let i = 0; i < P.length; i++) {
    const [ax, ay] = P[i]!;
    const [bx, by] = P[(i + 1) % P.length]!;
    const L = Math.hypot(bx! - ax!, by! - ay!);
    if (L < 1) continue;
    const u: [number, number] = [(bx! - ax!) / L, (by! - ay!) / L];
    let s0 = Infinity,
      s1 = -Infinity,
      t0 = Infinity,
      t1 = -Infinity;
    for (const [x, y] of P) {
      const s = x! * u[0] + y! * u[1];
      const t = -x! * u[1] + y! * u[0];
      s0 = Math.min(s0, s);
      s1 = Math.max(s1, s);
      t0 = Math.min(t0, t);
      t1 = Math.max(t1, t);
    }
    const a = (s1 - s0) * (t1 - t0);
    if (a < aire) {
      aire = a;
      best = { u, s0, s1, t0, t1 };
    }
  }
  if (!best) return null;
  let { u, s0, s1, t0, t1 } = best;
  if (t1 - t0 > s1 - s0) {
    u = [-u[1], u[0]];
    [s0, s1, t0, t1] = [t0, t1, -s1, -s0];
  }
  return { u, s0, s1, t0, t1 };
}

/** Hauteur du tablier à l'abscisse s (0 à L) : rampe douce aux deux rives. */
function profil(p: Pont, s: number) {
  const r = Math.min(p.L * 0.22, 34);
  const k = Math.min(1, Math.max(0, s / r), Math.max(0, (p.L - s) / r));
  return 0.4 + (p.H - 0.4) * (k * k * (3 - 2 * k));
}

export interface Ponts {
  mesh: THREE.Mesh;
  ombres: THREE.Mesh;
  triangles: number;
  /** Hauteur du sol (tablier) au point (x, y), 0 hors des ponts. */
  altitude: (x: number, y: number) => number;
  /** Vrai si (x, y) est sur un pont (la chaussée à plat n'y est pas dessinée). */
  surPont: (x: number, y: number) => boolean;
}

export function construirePonts(
  c: Couche | undefined,
  qs: Quartier[],
  uLum: THREE.IUniform,
): Ponts {
  const V = new Volumes();
  const ponts: Pont[] = [];
  for (let e = 0; c && e < c.n; e++) {
    const P: number[][] = [];
    for (let i = c.debut[e]!; i < c.debut[e + 1]!; i++) P.push([c.pts[2 * i]!, c.pts[2 * i + 1]!]);
    const r = rectangle(P);
    if (!r) continue;
    const { u, s0, s1, t0, t1 } = r;
    const w: [number, number] = [-u[1], u[0]];
    const L = s1 - s0;
    const W = t1 - t0;
    if (L < 12 || W < 3) continue;
    const pierre = c.attr[e] === 2 || c.attr[e] === 3;
    ponts.push({
      ox: u[0] * s0 + w[0] * t0,
      oy: u[1] * s0 + w[1] * t0,
      u,
      w,
      L,
      W,
      H: pierre ? 7.5 : Math.min(7, 3 + L / 40),
      pierre,
    });
  }

  for (const p of ponts) {
    const pt = (s: number, t: number, z: number) => [
      p.ox + p.u[0] * s + p.w[0] * t,
      p.oy + p.u[1] * s + p.w[1] * t,
      z,
    ];
    placerQuartier(V, qs, p.ox + p.u[0] * p.L * 0.5, p.oy + p.u[1] * p.L * 0.5);
    // côté tourné vers la caméra (+x, +y) : t = W (normale +w) ou t = 0 (normale −w)
    const devant = p.w[0] + p.w[1] > 0 ? p.W : 0;
    const derriere = p.W - devant;
    const nDevant: [number, number, number] =
      devant > 0 ? [p.w[0], p.w[1], 0] : [-p.w[0], -p.w[1], 0];
    const pas = 2;
    const n = Math.max(2, Math.ceil(p.L / pas));
    const ss = Array.from({ length: n + 1 }, (_, i) => (i / n) * p.L);
    const ep = p.pierre ? 1.3 : 1.1; // épaisseur du tablier sous la chaussée
    // chaussée et trottoirs
    for (let i = 0; i < n; i++) {
      const a = ss[i]!;
      const b = ss[i + 1]!;
      const za = profil(p, a);
      const zb = profil(p, b);
      V.quad(
        [pt(a, 0.4, za), pt(b, 0.4, zb), pt(b, p.W - 0.4, zb), pt(a, p.W - 0.4, za)],
        CHAUSSEE,
        [0, 0, 1],
      );
      // parapets (pierre) ou garde-corps (métal)
      for (const t of [0.4, p.W - 0.4]) {
        const h = p.pierre ? 1.0 : 1.1;
        const coul = p.pierre ? PIERRE : GARDE_CORPS;
        V.quad([pt(a, t, za), pt(b, t, zb), pt(b, t, zb + h), pt(a, t, za + h)], coul, nDevant);
        if (p.pierre) {
          const e = t < p.W / 2 ? -0.4 : 0.4;
          V.quad(
            [pt(a, t, za + h), pt(b, t, zb + h), pt(b, t + e, zb + h), pt(a, t + e, za + h)],
            PIERRE_SOMBRE,
            [0, 0, 1],
          );
        }
      }
    }
    // flanc avant : bande du tablier, et pour le pont de pierre, le mur percé d'arches jusqu'à l'eau
    if (!p.pierre) {
      for (let i = 0; i < n; i++) {
        const a = ss[i]!;
        const b = ss[i + 1]!;
        const za = profil(p, a);
        const zb = profil(p, b);
        V.quad(
          [
            pt(a, devant, Math.max(0, za - ep)),
            pt(b, devant, Math.max(0, zb - ep)),
            pt(b, devant, zb),
            pt(a, devant, za),
          ],
          BETON,
          nDevant,
        );
      }
      // piles tous les ~28 m, là où le tablier est haut
      const nb = Math.max(1, Math.round(p.L / 28));
      for (let k = 1; k < nb; k++) {
        const s = (k / nb) * p.L;
        const z = profil(p, s) - ep;
        if (z < 1.5) continue;
        for (const t of [p.W * 0.25, p.W * 0.75]) {
          const [x, y] = pt(s, t, 0);
          V.pave(x!, y!, p.u, 0.7, 0.7, 0, z, BETON, BETON);
        }
      }
      continue;
    }
    // Pont de pierre : arches de ~14 m, piles de 3,2 m, en plein cintre, le mur avant percé
    // (triangulé avec les arches comme trous), le mur arrière vu par les arches, l'intrados.
    const travees = Math.max(1, Math.round(p.L / 14.5));
    const portee = p.L / travees;
    const pile = Math.min(3.2, portee * 0.24);
    const contour: THREE.Vector2[] = [];
    contour.push(new THREE.Vector2(0, 0), new THREE.Vector2(p.L, 0));
    for (let i = n; i >= 0; i--) contour.push(new THREE.Vector2(ss[i]!, profil(p, ss[i]!)));
    const trous: THREE.Vector2[][] = [];
    const arches: { a: number; b: number; zr: number; r: number; haut: number }[] = [];
    for (let k = 0; k < travees; k++) {
      const a = k * portee + pile / 2;
      const b = (k + 1) * portee - pile / 2;
      const r = (b - a) / 2;
      const zMin = Math.min(profil(p, a), profil(p, b)) - ep;
      const zr = Math.max(0, Math.min(zMin - r, 3.2)); // naissance de l'arche
      const haut = Math.min(r, zMin - zr - 0.3); // plein cintre, ou surbaissé près des rives
      if (haut < 1.4 || b - a < 2) continue;
      const h: THREE.Vector2[] = [new THREE.Vector2(a, 0.05), new THREE.Vector2(b, 0.05)];
      if (zr > 0.05) h.push(new THREE.Vector2(b, zr));
      for (let j = 1; j < 12; j++) {
        const t = (j / 12) * Math.PI;
        h.push(new THREE.Vector2(a + r + r * Math.cos(t), zr + haut * Math.sin(t)));
      }
      if (zr > 0.05) h.push(new THREE.Vector2(a, zr));
      trous.push(h);
      arches.push({ a, b, zr, r, haut });
    }
    const mur = (t: number, normale: [number, number, number], coul: string) => {
      const tris = THREE.ShapeUtils.triangulateShape(contour, trous);
      const tous = [...contour, ...trous.flat()];
      const base = V.v;
      for (const v of tous) {
        const [x, y, z] = pt(v.x, t, v.y);
        V.pos.push(x!, y!, z!);
        V.coul.push(...hex(coul));
        V.info.push(V.q[0], V.q[1], V.q[2], eclairage(...normale));
        V.v++;
      }
      for (const [i, j, k] of tris) V.index.push(base + i!, base + j!, base + k!);
    };
    mur(derriere, nDevant, PIERRE_SOMBRE);
    mur(devant, nDevant, PIERRE);
    // intrados : la voûte entre les deux murs, vue de dessous par l'arche
    for (const ar of arches) {
      for (let j = 0; j < 12; j++) {
        const t0 = (j / 12) * Math.PI;
        const t1 = ((j + 1) / 12) * Math.PI;
        const s0 = ar.a + ar.r + ar.r * Math.cos(t0);
        const s1 = ar.a + ar.r + ar.r * Math.cos(t1);
        const z0 = ar.zr + ar.haut * Math.sin(t0);
        const z1 = ar.zr + ar.haut * Math.sin(t1);
        V.quad(
          [pt(s0, 0, z0), pt(s1, 0, z1), pt(s1, p.W, z1), pt(s0, p.W, z0)],
          PIERRE_SOMBRE,
          [0, 0, -1],
        );
      }
      // piédroits sous la naissance
      if (ar.zr > 0.05) {
        V.quad(
          [pt(ar.a, 0, 0), pt(ar.a, p.W, 0), pt(ar.a, p.W, ar.zr), pt(ar.a, 0, ar.zr)],
          PIERRE_SOMBRE,
          [p.u[0], p.u[1], 0],
        );
      }
    }
    // avant-becs : un prisme triangulaire en amont et en aval de chaque pile, jusqu'à 3 m
    for (let k = 1; k < travees; k++) {
      const s = k * portee;
      for (const [t, sens] of [
        [p.W, 1],
        [0, -1],
      ] as const) {
        const A = pt(s - pile / 2, t, 0);
        const B = pt(s + pile / 2, t, 0);
        const C = pt(s, t + sens * pile * 0.8, 0);
        const zh = Math.min(3, profil(p, s) - ep - 0.5);
        if (zh <= 0.5) continue;
        for (const [m, q] of [
          [A, C],
          [C, B],
        ] as const) {
          const nx = (q[1]! - m[1]!) * sens;
          const ny = -(q[0]! - m[0]!) * sens;
          V.quad(
            [
              [m[0]!, m[1]!, 0],
              [q[0]!, q[1]!, 0],
              [q[0]!, q[1]!, zh],
              [m[0]!, m[1]!, zh],
            ],
            PIERRE,
            [nx, ny, 0],
          );
        }
        V.quad(
          [
            [A[0]!, A[1]!, zh],
            [C[0]!, C[1]!, zh],
            [B[0]!, B[1]!, zh],
            [B[0]!, B[1]!, zh],
          ],
          PIERRE_SOMBRE,
          [0, 0, 1],
        );
      }
    }
  }

  const { mesh, ombres } = maillerVolumes(V, uLum);
  const dans = (p: Pont, x: number, y: number) => {
    const s = (x - p.ox) * p.u[0] + (y - p.oy) * p.u[1];
    const t = (x - p.ox) * p.w[0] + (y - p.oy) * p.w[1];
    return s >= 0 && s <= p.L && t >= -0.5 && t <= p.W + 0.5 ? s : -1;
  };
  return {
    mesh,
    ombres,
    triangles: V.index.length / 3,
    altitude: (x, y) => {
      for (const p of ponts) {
        const s = dans(p, x, y);
        if (s >= 0) return profil(p, s) + 0.05;
      }
      return 0;
    },
    surPont: (x, y) => ponts.some((p) => dans(p, x, y) >= 0),
  };
}
