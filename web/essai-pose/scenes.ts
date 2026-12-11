// La ville joue l'émotion des messages (idées de MaxX-J, 11/12) : seulement les règles, sans dessin,
// testées dans tests/scenes.test.ts. Le dessin est dans jeu.ts et dans le dossier effets/.
//
// Une SCÈNE = une étape d'une balade. Elle a une émotion, un centre et une portée :
//   intensité faible  -> une maison
//   intensité moyenne -> la rue
//   intensité forte   -> tout le pâté de maisons
// Une scène s'efface avec son chemin (les 20 dernières balades). Le feu dure moins longtemps, mais
// les murs restent noircis, jusqu'à ce qu'une autre émotion passe par là.
//
// L'extension .js est voulue : les tests (nodenext) importent aussi ce fichier.
import {
  compte,
  hasardDe,
  type Balade,
  type Emotion,
  type Etape,
  type Objet,
  type Rues,
} from './balades.js';

/** Nombre de balades nettes derrière la dernière. La bible laisse ce nombre à régler (12 : trop peu). */
export const TRAINEE = 20;

// ---------- l'intensité : la taille de l'effet ----------

export type Portee = 'maison' | 'rue' | 'pate';
export const portee = (intensite: number): Portee =>
  intensite < 0.4 ? 'maison' : intensite < 0.7 ? 'rue' : 'pate';

/** Demi-longueur de rue touchée (m), puis distance au-delà de laquelle une maison n'est plus prise. */
const RUE = 60;
const RAYON = { maison: 14, rue: 24, pate: 75, quartier: 105 };
/** Jamais plus de maisons que cela dans une scène : au-delà, on ne lit plus rien. */
export const MAISONS_MAX = 44;

export interface Scene {
  /** id du message et rang de l'étape : la même scène garde la même clé. */
  cle: string;
  id: string;
  ordre: number;
  etape: number;
  emotion: Emotion;
  portee: Portee;
  /** L'étape, dans la rue. */
  x: number;
  y: number;
  /** La zone : à moins de « r » mètres du segment a-b (a = b : un disque). */
  ax: number;
  ay: number;
  bx: number;
  by: number;
  r: number;
  /** Bâtiment visité, ou -1. */
  batiment: number;
  intensite: number;
  energie: number;
  tension: number;
  /** Maisons arrachées du sol (absurdité). */
  envols: number;
}

/** Colère, dégoût et surprise sont trop vives pour un lieu de recueillement : rien ne s'y joue. */
const VIVES = new Set<Emotion>(['colere', 'degout', 'surprise']);
const deRecueil = (e: Etape) => e.famille === 'culte' || e.famille === 'cimetiere' || !!e.memoire;
/** En dessous, les murs restent droits. */
const TENSION_MIN = 0.2;

/** Les scènes d'une balade : une par étape. Neutre et sans autre valeur : rien ne bouge. */
export function scenesDe(b: Balade, rues: Pick<Rues, 'xs' | 'ys'>): Scene[] {
  if (!compte(b)) return [];
  const v = b.valeurs;
  const out: Scene[] = [];
  let depuis = 0;
  b.etapes.forEach((e, etape) => {
    // où en est le chemin à cette étape : le sommet du réseau où elle s'arrête
    let n = depuis;
    for (let i = depuis; i < b.noeuds.length; i++)
      if (Math.hypot(rues.xs[b.noeuds[i]!]! - e.px, rues.ys[b.noeuds[i]!]! - e.py) < 0.5) {
        n = i;
        break;
      }
    depuis = n;
    const recueil = deRecueil(e);
    const emotion = recueil && VIVES.has(v.emotion) ? 'neutre' : v.emotion;
    const tension = recueil ? 0 : v.tension;
    const objets = b.objets.filter((o) => o.etape === etape).length;
    const envols = objets ? Math.round(2 + 4 * v.absurdite) : 0;
    if (emotion === 'neutre' && tension < TENSION_MIN && !envols) return;
    const p = portee(v.intensite);
    let [ax, ay, bx, by] = [e.px, e.py, e.px, e.py];
    if (p === 'rue') {
      [ax, ay] = longer(b.noeuds, rues, n, -1, RUE);
      [bx, by] = longer(b.noeuds, rues, n, 1, RUE);
      // dernière étape : le chemin s'arrête, la rue continue tout droit
      if (bx === e.px && by === e.py) {
        [bx, by] = [e.px + (e.px - ax) * 0.6, e.py + (e.py - ay) * 0.6];
      }
    }
    out.push({
      cle: `${b.message.id}:${etape}`,
      id: b.message.id,
      ordre: b.ordre,
      etape,
      emotion,
      portee: p,
      x: e.px,
      y: e.py,
      ax,
      ay,
      bx,
      by,
      r: p === 'pate' && v.intensite > 0.9 ? RAYON.quartier : RAYON[p],
      batiment: e.batiment,
      intensite: v.intensite,
      energie: v.energie,
      tension,
      envols,
    });
  });
  return out;
}

/** Le point du chemin à « reste » mètres du sommet n, en avant (1) ou en arrière (-1). */
function longer(
  noeuds: readonly number[],
  rues: Pick<Rues, 'xs' | 'ys'>,
  n: number,
  sens: 1 | -1,
  reste: number,
): [number, number] {
  let x = rues.xs[noeuds[n]!] ?? 0;
  let y = rues.ys[noeuds[n]!] ?? 0;
  for (let i = n + sens; i >= 0 && i < noeuds.length; i += sens) {
    const [x1, y1] = [rues.xs[noeuds[i]!]!, rues.ys[noeuds[i]!]!];
    const L = Math.hypot(x1 - x, y1 - y);
    if (L >= reste) return [x + ((x1 - x) * reste) / L, y + ((y1 - y) * reste) / L];
    reste -= L;
    [x, y] = [x1, y1];
  }
  return [x, y];
}

/** Distance (m) d'un point au segment central de la scène. */
export function ecartScene(s: Scene, x: number, y: number): number {
  const dx = s.bx - s.ax;
  const dy = s.by - s.ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.min(1, Math.max(0, ((x - s.ax) * dx + (y - s.ay) * dy) / l2)) : 0;
  return Math.hypot(x - s.ax - dx * t, y - s.ay - dy * t);
}

// ---------- la durée : l'effet s'efface avec le chemin ----------

const lisse = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** 1 pour les balades récentes, 0 au bout de la traînée. « age » : balades venues après. */
export const vie = (age: number) => 1 - lisse(0.3, 1, age / TRAINEE);
/** Le feu s'éteint plus vite que le reste : ensuite, il ne reste que les murs noircis. */
export const vieDuFeu = (age: number) => 1 - lisse(4, 9, age);

// ---------- ce que joue chaque maison ----------

/** Tout est entre 0 et 1, sauf « rang ». */
export interface Jeu {
  /** peur : étirée, maigre, éteinte */
  peur: number;
  /** dégoût : elle fond, une coulée verte descend du toit */
  fonte: number;
  /** surprise : elle saute à son tour */
  saut: number;
  /** tension : elle ondule et se penche au-dessus de la rue */
  onde: number;
  /** colère : toit en feu, fenêtres rouges */
  feu: number;
  /** après le feu : murs noircis */
  suie: number;
  /** joie : toit fleuri */
  fleurs: number;
  /** absurdité : arrachée du sol, elle flotte */
  envol: number;
  /** secondes d'attente avant son tour (surprise) */
  rang: number;
  /** la dernière scène qui l'a prise */
  scene: string;
}
const REPOS: Omit<Jeu, 'scene'> = {
  peur: 0,
  fonte: 0,
  saut: 0,
  onde: 0,
  feu: 0,
  suie: 0,
  fleurs: 0,
  envol: 0,
  rang: 0,
};

/** Durée d'un tour complet des sauts (s), et part de ce temps où les départs s'enchaînent. */
export const TOUR = 8;
const DEPARTS = 5.5;

/**
 * Le rôle de chaque maison, d'après toutes les scènes dans l'ordre de la chaîne : la dernière scène
 * qui touche une maison l'emporte. « maisons » donne celles d'une scène, de la plus proche à la plus
 * lointaine. « choisie » : la balade que le visiteur regarde, rejouée en entier par-dessus.
 */
export function distribuer(
  scenes: readonly Scene[],
  maisons: (s: Scene) => readonly number[],
  derniere: number,
  choisie: string | null = null,
): Map<number, Jeu> {
  const roles = new Map<number, Jeu>();
  const ordre = [...scenes].sort(
    (a, b) => Number(a.id === choisie) - Number(b.id === choisie) || a.ordre - b.ordre,
  );
  for (const s of ordre) {
    const age = Math.max(0, derniere - s.ordre);
    const v = s.id === choisie ? 1 : vie(age);
    const f = s.id === choisie ? 1 : vieDuFeu(age);
    const l = maisons(s);
    const pas = Math.min(0.32, DEPARTS / Math.max(1, l.length));
    const envolees = v > 0 ? envolDe(s, l) : new Set<number>();
    l.forEach((b, i) => {
      const avant = roles.get(b);
      const jeu: Jeu = { ...(avant ?? REPOS), scene: s.cle };
      if (s.emotion !== 'neutre') {
        // trop ancienne : elle ne laisse plus que la suie, mais elle a lavé celle d'avant
        if (v <= 0 && s.emotion !== 'colere' && !avant) return;
        Object.assign(jeu, REPOS, { envol: avant?.envol ?? 0, suie: 0 });
        if (s.emotion === 'peur') jeu.peur = v;
        if (s.emotion === 'degout') jeu.fonte = v;
        if (s.emotion === 'joie') jeu.fleurs = v;
        if (s.emotion === 'colere') Object.assign(jeu, { feu: f, suie: 1 });
        if (s.emotion === 'surprise') Object.assign(jeu, { saut: v, rang: i * pas });
      }
      if (s.tension >= TENSION_MIN) jeu.onde = s.tension * v;
      if (envolees.has(b)) jeu.envol = v;
      roles.set(b, jeu);
    });
  }
  return roles;
}

/** Les maisons qui s'envolent : tirées au sort avec l'id, toujours les mêmes, jamais la plus proche
 *  (l'objet géant a pris sa place). */
export function envolDe(s: Scene, maisons: readonly number[]): Set<number> {
  const alea = hasardDe(s.id, 11 + s.etape);
  const reste = maisons.slice(1);
  const out = new Set<number>();
  while (out.size < s.envols && reste.length)
    out.add(reste.splice(Math.floor(alea() * reste.length), 1)[0]!);
  return out;
}

// ---------- le lieu : le faisceau ; l'énergie : les lumières du chemin ----------

/** L'étape que le message raconte : la première de la famille « lieu », sinon la dernière. */
export function etapePrincipale(b: Balade): number {
  const i = b.etapes.findIndex((e) => e.famille === b.valeurs.lieu);
  return i >= 0 ? i : b.etapes.length - 1;
}

/** Les lumières qui parcourent le chemin : calme, peu et lentes ; vif, beaucoup et rapides. */
export const ecartLumieres = (energie: number) => 320 * (45 / 320) ** energie;
export const vitesseLumieres = (energie: number) => 14 + 76 * energie;

// ---------- dit en mots, pour la légende et la carte ----------

const JOUE: Record<Emotion, string> = {
  joie: 'Toits fleuris et lampions entre les maisons',
  tristesse: 'Il pleut et l’eau monte dans les rues',
  colere: 'Toits en feu et fumée, puis murs noircis',
  peur: 'Maisons étirées, brouillard, fenêtres éteintes',
  surprise: 'Les maisons sautent l’une après l’autre, avec des confettis',
  degout: 'Les maisons fondent, une coulée verte descend des toits',
  neutre: 'Rien ne bouge',
};
export const joue = (e: Emotion) => JOUE[e];

const OU: Record<Portee, string> = {
  maison: 'une maison',
  rue: 'toute la rue',
  pate: 'tout le pâté de maisons',
};
const GEANT: Record<Objet, string> = {
  piano: 'un piano géant',
  baignoire: 'une baignoire géante',
  taureau: 'un taureau géant',
  'poisson-volant': 'un poisson volant',
};

/** Ce que la ville joue pour une balade : ce que les yeux voient, dit aussi à qui ne voit pas. */
export function enMots({ valeurs: v, etapes, objets }: Balade): string {
  const calme = etapes.every(deRecueil);
  if (calme && (VIVES.has(v.emotion) || v.emotion === 'neutre'))
    return 'Rien ne bouge : c’est un lieu de recueillement.';
  const phrases: string[] = [];
  if (v.emotion !== 'neutre')
    phrases.push(`${JOUE[v.emotion]}. L’effet touche ${OU[portee(v.intensite)]}.`);
  if (v.tension >= TENSION_MIN && !calme) phrases.push('Les murs ondulent et se penchent.');
  const noms = [...new Set(objets.map((o) => GEANT[o.objet]))];
  if (noms.length)
    phrases.push(
      `Des maisons flottent autour d’${noms.join(', d’').replace(/, ([^,]*)$/, ' et $1')}.`,
    );
  return phrases.join(' ') || `${JOUE.neutre}.`;
}
