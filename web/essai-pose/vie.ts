// La vie dans les rues (docs/bible-da/ville-vivante.md) : arbres, passants et mobilier.
// Les places sont tirées une fois, toujours les mêmes ; ce qu'on y voit suit l'humeur du quartier
// (règles dans vivante.ts). Dessins : assets de withRen (docs/bible-da/assets/batiments).
import * as THREE from 'three';
import type { Ville } from '../essai-ville/lire-ville';
import { directionPrincipale, SOL_CODE } from '../essai-ville/terrains';
import { quartierDe, type Quartier } from '../essai-ville/quartiers';
import type { Emotion, EtatQuartier } from './balades';
import { DEMI } from './cartes';
import { B, hasard } from './donnees';
import { EMOTION, EMOTIONS } from './palette';
import { Planche, type Place } from './planche';
import { altitude } from './relief';
import {
  allure,
  CHEVEUX,
  meuble,
  MEUBLES,
  passant,
  PEAUX,
  POSES,
  saisonDe,
  SAISONS,
  type Pose,
  type Tirage,
} from './vivante';

const DOSSIER = '../../docs/bible-da/assets/batiments/';
const SVG = import.meta.glob<string>(
  [
    '../../docs/bible-da/assets/batiments/vie/{personnages,mobilier}/*-{jour,nuit}.svg',
    '../../docs/bible-da/assets/batiments/vegetation/*-{jour,nuit}.svg',
  ],
  { query: '?raw', import: 'default' },
);
const MOMENTS = ['jour', 'nuit'] as const;
const lire = (nom: string) =>
  Promise.all(MOMENTS.map((m) => SVG[`${DOSSIER}${nom}-${m}.svg`]!())) as Promise<[string, string]>;

// ---------- les images ----------

/** Arbres : les quatre saisons du platane, puis ceux qui gardent leurs feuilles. */
const PERSISTANTS = ['olivier', 'pin-parasol', 'cypres', 'palmier'] as const;
type Espece = 'platane' | (typeof PERSISTANTS)[number];

/** Vus de loin, les troncs fins et les petites fleurs disparaissent : on les grossit. */
const grossir = (svg: string) =>
  svg
    .replace(/stroke-width="([\d.]+)"/g, (_, l) => `stroke-width="${Number(l) * 1.9}"`)
    .replace(/r="1\.1" fill="#f2b9c7"/g, 'r="4.6" fill="#f2b9c7"');

/** Quatre allures de passant : peau, cheveux, bas, et un haut de tous les jours. */
const ALLURES = PEAUX.map((peau, i) => ({
  peau,
  cheveux: CHEVEUX[(i + 1) % 4]!,
  bas: ['#3b4252', '#5a4a3a', '#2f3a4f', '#4a4550'][i]!,
  haut: ['#5b6b7a', '#c9b79a', '#3f4a5a', '#7a6a5a'][i]!,
}));
const HABITS: (Emotion | null)[] = [...EMOTIONS, null];
/** Toutes les poses pour tous les habits : la case se calcule, sans table à tenir. */
const caseDe = (pose: Pose, habit: Emotion | null, look: number) =>
  (HABITS.indexOf(habit) * POSES.length + POSES.indexOf(pose)) * ALLURES.length + look;

function habiller(svg: string, habit: Emotion | null, look: (typeof ALLURES)[number]) {
  const haut = habit ? EMOTION[habit] : look.haut;
  return svg.replace(
    /style="[^"]*"/,
    `style="--haut:${haut};--bas:${look.bas};--peau:${look.peau};--cheveux:${look.cheveux};--objet:${haut}"`,
  );
}

// ---------- les places ----------

const RAYON = 1750;

/** Carte grossière (2 m) de ce qui est interdit : bâtiments et eau (rouge), cimetières (vert). */
function interdits(v: Ville) {
  const N = 2048;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  const k = N / (2 * B);
  ctx.globalCompositeOperation = 'lighter';
  const peindre = (l: Ville['bat'], couleur: string, garder = (_: number) => true) => {
    ctx.fillStyle = couleur;
    for (let e = 0; e < l.n; e++) {
      if (!garder(l.attr[e]!)) continue;
      ctx.beginPath();
      for (let i = l.debut[e]!; i < l.debut[e + 1]!; i++)
        ctx.lineTo((l.pts[2 * i]! + B) * k, (l.pts[2 * i + 1]! + B) * k);
      ctx.fill();
    }
  };
  peindre(v.bat, '#f00');
  peindre(v.eau, '#f00');
  peindre(v.parc, '#0f0', (code) => code === SOL_CODE.cimetiere);
  const d = ctx.getImageData(0, 0, N, N).data;
  const lu = (x: number, y: number, canal: number) => {
    const i = Math.floor((x + B) * k);
    const j = Math.floor((y + B) * k);
    return i < 0 || j < 0 || i >= N || j >= N || d[4 * (j * N + i) + canal]! > 100;
  };
  return {
    bloque: (x: number, y: number) => lu(x, y, 0),
    cimetiere: (x: number, y: number) => lu(x, y, 1),
  };
}

type Terrain = ReturnType<typeof interdits>;
type Arbre = Place & { espece: Espece };
type Passant = Place & { tirage: Tirage; look: number };
type Coin = Place & { rang: number; choix: number };

/** Parcourt les tronçons de rue des classes voulues, dans le rayon dessiné. */
function* troncons(v: Ville, centre: [number, number], classes: number[], rayon: number) {
  for (let e = 0; e < v.route.n; e++) {
    const cl = v.route.attr[e]!;
    if (!classes.includes(cl)) continue;
    for (let i = v.route.debut[e]!; i < v.route.debut[e + 1]! - 1; i++) {
      const [ax, ay, bx, by] = v.route.pts.subarray(2 * i, 2 * i + 4) as unknown as number[];
      const L = Math.hypot(bx! - ax!, by! - ay!);
      if (L < 1 || Math.hypot(ax! - centre[0], ay! - centre[1]) > rayon) continue;
      yield { ax: ax!, ay: ay!, ux: (bx! - ax!) / L, uy: (by! - ay!) / L, L, demi: DEMI[cl] ?? 2 };
    }
  }
}

function dansPolygone(pts: Float32Array, d0: number, d1: number, x: number, y: number) {
  let dedans = false;
  for (let i = d0, j = d1 - 1; i < d1; j = i++) {
    const [xi, yi, xj, yj] = [pts[2 * i]!, pts[2 * i + 1]!, pts[2 * j]!, pts[2 * j + 1]!];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dedans = !dedans;
  }
  return dedans;
}

/** Ce qu'on plante sur chaque sol : écart entre les arbres (m), part gardée, espèces. */
const PLANTATIONS: Partial<Record<number, [number, number, [Espece, number][]]>> = {
  [SOL_CODE.parc]: [
    12,
    0.6,
    [
      ['platane', 0.72],
      ['pin-parasol', 0.12],
      ['palmier', 0.08],
      ['olivier', 0.08],
    ],
  ],
  [SOL_CODE.bois]: [
    15,
    0.8,
    [
      ['pin-parasol', 0.45],
      ['platane', 0.3],
      ['olivier', 0.15],
      ['cypres', 0.1],
    ],
  ],
  [SOL_CODE.friche]: [
    34,
    0.45,
    [
      ['olivier', 0.6],
      ['pin-parasol', 0.4],
    ],
  ],
  [SOL_CODE.verger]: [12, 0.9, [['olivier', 1]]],
  [SOL_CODE.cimetiere]: [24, 0.5, [['cypres', 1]]],
};

function placerArbres(
  v: Ville,
  centre: [number, number],
  allees: [number, number],
  libre: (x: number, y: number) => boolean,
): { x: number; y: number; espece: Espece; taille: number }[] {
  const r = hasard(501);
  const out: { x: number; y: number; espece: Espece; taille: number }[] = [];
  const planter = (x: number, y: number, espece: Espece) => {
    if (Math.hypot(x - centre[0], y - centre[1]) < RAYON && libre(x, y))
      out.push({ x, y, espece, taille: 0.75 + 0.35 * r() });
  };
  // platanes des deux côtés des grands axes
  for (const t of troncons(v, centre, [1, 2], RAYON))
    for (let d = 6; d < t.L; d += 12)
      for (const cote of [-1, 1]) {
        const w = (t.demi + 1.6) * cote;
        planter(t.ax + t.ux * d - t.uy * w, t.ay + t.uy * d + t.ux * w, 'platane');
      }
  for (let e = 0; e < v.parc.n; e++) {
    const code = v.parc.attr[e]!;
    const [d0, d1] = [v.parc.debut[e]!, v.parc.debut[e + 1]!];
    const dedans = (x: number, y: number) => dansPolygone(v.parc.pts, d0, d1, x, y);
    const estAllees = code === SOL_CODE.place && dedans(...allees);
    const p = PLANTATIONS[code];
    if (!p && !estAllees) continue;
    // une grille dans le sens du plus long côté : en rangs aux Allées, en désordre ailleurs
    const u = directionPrincipale(v.parc.pts, d0, d1);
    const [ox, oy] = [v.parc.pts[2 * d0]!, v.parc.pts[2 * d0 + 1]!];
    let [s0, s1, t0, t1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let i = d0; i < d1; i++) {
      const [x, y] = [v.parc.pts[2 * i]! - ox, v.parc.pts[2 * i + 1]! - oy];
      const [s, t] = [x * u[0] + y * u[1], -x * u[1] + y * u[0]];
      [s0, s1, t0, t1] = [Math.min(s0, s), Math.max(s1, s), Math.min(t0, t), Math.max(t1, t)];
    }
    const [pas, part, especes] = p ?? [9, 1, [['platane', 1]] as [Espece, number][]];
    const jeu = estAllees ? 0 : 0.8 * pas;
    for (let s = s0 + pas / 2; s < s1; s += pas)
      for (let t = t0 + 3.5; t < t1; t += estAllees ? 7 : pas) {
        // aux Allées, le milieu reste libre pour la promenade
        if (estAllees && Math.min(t - t0, t1 - t) > 11) continue;
        const [a, b] = [s + (r() - 0.5) * jeu, t + (r() - 0.5) * jeu];
        const [x, y] = [ox + a * u[0] - b * u[1], oy + a * u[1] + b * u[0]];
        if (r() > part || !dedans(x, y)) continue;
        let h = r();
        planter(x, y, especes.find(([, k]) => (h -= k) <= 0)?.[0] ?? especes[0]![0]);
      }
  }
  return out;
}

/** Des places au hasard sur les trottoirs : plus serrées dans le centre. */
function placerTrottoirs(
  v: Ville,
  centre: [number, number],
  terrain: Terrain,
  graine: number,
  nombre: number,
  /** Écart au bord de la chaussée (m) et longueur de la promenade (0 : sur place). */
  marge: number,
  promenade: number,
) {
  const r = hasard(graine);
  const ts = [...troncons(v, centre, [1, 2, 3, 5], 1500)].filter((t) => t.L > 0.5 * promenade);
  const poids = ts.map(
    (t) => t.L * Math.exp(-((Math.hypot(t.ax - centre[0], t.ay - centre[1]) / 650) ** 2)),
  );
  // sommes cumulées : on tire un tronçon selon son poids
  let total = 0;
  const cumul = poids.map((p) => (total += p));
  const tirer = () => {
    const x = r() * total;
    let [lo, hi] = [0, cumul.length - 1];
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (cumul[m]! < x) lo = m + 1;
      else hi = m;
    }
    return ts[lo]!;
  };
  const out: { a: [number, number]; b: [number, number] }[] = [];
  for (let essais = 0; out.length < nombre && essais < nombre * 6; essais++) {
    const t = tirer();
    const w = (t.demi + marge) * (r() < 0.5 ? -1 : 1);
    const l = Math.min(t.L, promenade);
    const d = r() * (t.L - l);
    const point = (s: number): [number, number] => [
      t.ax + t.ux * s - t.uy * w,
      t.ay + t.uy * s + t.ux * w,
    ];
    const [a, b] = [point(d), point(d + l)];
    if ([a, b].some(([x, y]) => terrain.bloque(x, y) || terrain.cimetiere(x, y))) continue;
    out.push({ a, b });
  }
  return out;
}

/** Des places au hasard sur les places et dans les parcs : les grands en ont plus, sans excès. */
function placerPlaces(
  v: Ville,
  centre: [number, number],
  terrain: Terrain,
  graine: number,
  /** Un pour combien de m², et combien au plus par lieu. */
  surface: number,
  plafond: number,
  promenade: number,
) {
  const r = hasard(graine);
  const out: { a: [number, number]; b: [number, number] }[] = [];
  for (let e = 0; e < v.parc.n; e++) {
    const code = v.parc.attr[e]!;
    if (code !== SOL_CODE.place && code !== SOL_CODE.parc) continue;
    const [d0, d1] = [v.parc.debut[e]!, v.parc.debut[e + 1]!];
    const P = v.parc.pts;
    if (Math.hypot(P[2 * d0]! - centre[0], P[2 * d0 + 1]! - centre[1]) > 1300) continue;
    let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let i = d0; i < d1; i++) {
      [x0, x1] = [Math.min(x0, P[2 * i]!), Math.max(x1, P[2 * i]!)];
      [y0, y1] = [Math.min(y0, P[2 * i + 1]!), Math.max(y1, P[2 * i + 1]!)];
    }
    const bon = (x: number, y: number) =>
      dansPolygone(P, d0, d1, x, y) && !terrain.bloque(x, y) && !terrain.cimetiere(x, y);
    // tirés dans le rectangle qui entoure le lieu : ceux qui tombent dehors ne comptent pas
    const essais = Math.min(4 * plafond, ((x1 - x0) * (y1 - y0)) / surface);
    for (let i = 0, n = 0; i < essais && n < plafond; i++) {
      const [x, y, t] = [x0 + r() * (x1 - x0), y0 + r() * (y1 - y0), r() * 2 * Math.PI];
      const b: [number, number] = [x + Math.cos(t) * promenade, y + Math.sin(t) * promenade];
      if (!bon(x, y) || !bon(...b)) continue;
      out.push({ a: [x, y], b });
      n++;
    }
  }
  return out;
}

// ---------- la vie ----------

export class Vie {
  readonly groupe = new THREE.Group();
  private arbres: Planche | null = null;
  private passants: Planche | null = null;
  private mobilier: Planche | null = null;
  private etats: readonly EtatQuartier[] = [];

  /** Après la ville, sans la faire attendre. */
  async charger(
    v: Ville,
    quartiers: Quartier[],
    centre: [number, number],
    allees: [number, number],
    commun: { uPx: THREE.IUniform; uLampes: THREE.IUniform },
  ) {
    const terrain = interdits(v);
    const place = (x: number, y: number): [number, number, number] => [x, y, altitude(x, y)];
    const q = (x: number, y: number) => quartierDe(quartiers, x, y);

    const arbres: Arbre[] = placerArbres(v, centre, allees, (x, y) => !terrain.bloque(x, y)).map(
      ({ x, y, espece, taille }) => ({ a: place(x, y), quartier: q(x, y), taille, espece }),
    );
    const r = hasard(907);
    const gens: Passant[] = [
      ...placerTrottoirs(v, centre, terrain, 11, 7500, -0.7, 45),
      ...placerPlaces(v, centre, terrain, 13, 90, 160, 22),
    ].map(({ a, b }) => ({
      a: place(...a),
      b: place(...b),
      quartier: q(...a),
      taille: 0.92 + 0.16 * r(),
      phase: r(),
      look: Math.floor(r() * ALLURES.length),
      tirage: { rang: r(), habit: r(), pose: r() },
    }));
    const coins: Coin[] = [
      ...placerTrottoirs(v, centre, terrain, 23, 1500, 0.5, 0),
      ...placerPlaces(v, centre, terrain, 29, 420, 40, 0),
    ].map(({ a }) => ({
      a: place(...a),
      quartier: q(...a),
      taille: 1,
      rang: r(),
      choix: r(),
    }));

    const [jA, nA] = enColonnes(
      await Promise.all([
        ...SAISONS.map((s) => lire(`vie/mobilier/platane-${s}`)),
        ...PERSISTANTS.map((p) => lire(`vegetation/${p}`)),
      ]),
    );
    this.arbres = await Planche.creer(
      arbres,
      jA.map(grossir),
      nA.map(grossir),
      {
        colonnes: 4,
        cadre: { x: -53, y: -138, l: 136, h: 157 },
        nettete: 1.6,
        echelle: 1,
        mini: 0,
        agrandi: 1,
        loin: 2600,
        eclat: 0.9,
      },
      commun,
    );
    this.ajouter(this.arbres);

    // une seule image : de nuit, les habits gardent la teinte exacte de l'émotion, en plus sombre
    const poses = await Promise.all(
      POSES.map((p) => SVG[`${DOSSIER}vie/personnages/personne-${p}-jour.svg`]!()),
    );
    this.passants = await Planche.creer(
      gens,
      HABITS.flatMap((h) => poses.flatMap((p) => ALLURES.map((look) => habiller(p, h, look)))),
      null,
      {
        colonnes: 20,
        cadre: { x: -10, y: -33, l: 21, h: 38 },
        nettete: 2.4,
        echelle: 1.9,
        mini: 24,
        agrandi: 1.6,
        loin: 900,
        eclat: 0.85,
      },
      commun,
    );
    this.ajouter(this.passants);

    const [jM, nM] = enColonnes(await Promise.all(MEUBLES.map((m) => lire(`vie/mobilier/${m}`))));
    this.mobilier = await Planche.creer(
      coins,
      jM,
      nM,
      {
        colonnes: 4,
        cadre: { x: -33, y: -42, l: 66, h: 63 },
        nettete: 2.4,
        echelle: 1.5,
        mini: 0,
        agrandi: 1,
        loin: 900,
        eclat: 1.3,
      },
      commun,
    );
    this.ajouter(this.mobilier);
  }

  private ajouter(p: Planche) {
    this.groupe.add(p.mesh);
    this.montrer(this.etats);
  }

  /** L'humeur des quartiers a changé. */
  montrer(etats: readonly EtatQuartier[]) {
    this.etats = etats;
    if (!etats.length) return;
    this.arbres?.montrer((p) => {
      const { espece, quartier } = p as Arbre;
      return {
        case:
          espece === 'platane'
            ? SAISONS.indexOf(saisonDe(etats[quartier]!))
            : SAISONS.length + PERSISTANTS.indexOf(espece),
      };
    });
    this.passants?.montrer((p) => {
      const { tirage, look, quartier } = p as Passant;
      const vu = passant(etats[quartier]!, tirage);
      return vu && { case: caseDe(vu.pose, vu.habit, look), bouge: vu.bouge };
    });
    this.mobilier?.montrer((p) => {
      const { rang, choix, quartier } = p as Coin;
      const m = meuble(etats[quartier]!, rang, choix);
      return m && { case: MEUBLES.indexOf(m) };
    });
  }

  /** « reduit » : le visiteur demande moins de mouvement, les passants restent sur place. */
  animer(dt: number, reduit: boolean) {
    for (const p of [this.arbres, this.passants, this.mobilier]) p?.animer(dt, reduit);
    if (reduit || !this.passants) return;
    this.etats.forEach((q, i) => (this.passants!.pas[i]! += dt * allure(q)));
  }
}

/** [[jour, nuit], …] en [tous les jours, toutes les nuits]. */
const enColonnes = (l: [string, string][]): [string[], string[]] => [
  l.map(([j]) => j),
  l.map(([, n]) => n),
];
