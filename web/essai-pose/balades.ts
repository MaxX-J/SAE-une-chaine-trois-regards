// Du message à la balade, puis de la balade à la ville (bible DA, partie 6 ; dossier, partie 6).
// Aucun dessin ici, seulement les règles : ce fichier se teste sans navigateur (tests/balades.test.ts).
// Même chaîne, même carte : mêmes balades. Le seul hasard vient de l'id du message.
export type Emotion = 'joie' | 'tristesse' | 'colere' | 'peur' | 'surprise' | 'degout' | 'neutre';

export type Famille =
  | 'culte'
  | 'cimetiere'
  | 'nature'
  | 'art'
  | 'commerce'
  | 'savoir'
  | 'fete'
  | 'repere'
  | 'habitat'
  | 'eau';

/** Les huit valeurs de la charte (partie 2). */
export interface Valeurs {
  lieu: Famille;
  lieu_secondaire: Famille | 'aucun';
  emotion: Emotion;
  valence: number;
  intensite: number;
  energie: number;
  tension: number;
  absurdite: number;
}

/**
 * lu : l'IA a répondu. attente : pas encore lu (trait fin gris, sans effet sur la ville).
 * echec : l'IA n'a pas su répondre (trait neutre, sans effet). masque : ni tracé, ni effet, ni texte.
 */
export type EtatMessage = 'lu' | 'attente' | 'echec' | 'masque';

export interface MessageOeuvre {
  id: string;
  etat: EtatMessage;
  valeurs: Valeurs | null;
  texte?: string;
  /** Bloc de la chaîne, quand il est connu. */
  bloc?: number;
  confirme?: boolean;
}

/** Valeurs par défaut de la charte : en attente, échec de l'IA. */
export const PAR_DEFAUT: Valeurs = {
  lieu: 'repere',
  lieu_secondaire: 'aucun',
  emotion: 'neutre',
  valence: 0,
  intensite: 0,
  energie: 0,
  tension: 0,
  absurdite: 0,
};

export interface Lieu {
  nom: string;
  famille: Famille;
  x: number;
  y: number;
  /** Bâtiment visité (indice dans la couche), ou -1 : cimetières, nature et eau ne grandissent pas. */
  batiment: number;
  /** Lieu de mémoire : jamais d'objet incongru, comme au culte et au cimetière. */
  memoire?: boolean;
}

/** Ce qu'il faut des rues. Le vrai réseau est dans essai-ville/itineraire.ts. */
export interface Rues {
  xs: number[];
  ys: number[];
  chemin(ax: number, ay: number, bx: number, by: number): number[];
  /** Demi-largeur (m) de la rue entre deux sommets voisins. */
  demi(a: number, b: number): number;
}

export interface Carte {
  rues: Rues;
  /** Lieux nommés, par famille (tous dans la zone dessinée). */
  lieux: Record<Famille, Lieu[]>;
  /** Un logement à côté de ce point, ou null. Son nom est un quartier, jamais une adresse. */
  logement(x: number, y: number): Lieu | null;
  depart: Lieu;
}

export interface Etape extends Lieu {
  /** Le point de la rue où la balade s'arrête. */
  px: number;
  py: number;
}

export interface Balade {
  ordre: number;
  message: MessageOeuvre;
  valeurs: Valeurs;
  depart: Lieu;
  etapes: Etape[];
  /** Sommets du réseau, du départ à la dernière étape. */
  noeuds: number[];
  distance: number;
  titre: string;
  /** Étapes près desquelles un objet incongru apparaît, et lequel. */
  objets: { etape: number; objet: Objet }[];
}

export const OBJETS = ['piano', 'baignoire', 'taureau', 'poisson-volant'] as const;
export type Objet = (typeof OBJETS)[number];

/** Distances de la bible (partie 6). */
export const ETAPE_MAX = 600;
export const TRAJET_MAX = 2500;
const ETAPE_MIN = 60;

/** energie 0 à 1 -> 2 à 6 étapes. */
export const nombreEtapes = (energie: number) => 2 + Math.round(energie * 4);

/** Hasard reproductible tiré de l'id (mulberry32). « sel » sépare les usages. */
export function hasardDe(id: string, sel = 0): () => number {
  let a = (parseInt(id.slice(0, 8), 16) ^ Math.imul(sel + 1, 0x9e3779b9)) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function melanger<T>(l: readonly T[], alea: () => number): T[] {
  const out = [...l];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(alea() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

const ecart = (a: { x: number; y: number }, x: number, y: number) => Math.hypot(a.x - x, a.y - y);

/** Une balade : elle part de « depart » (la dernière étape de la précédente). */
export function calculerBalade(
  message: MessageOeuvre,
  ordre: number,
  depart: Lieu & { px?: number; py?: number },
  carte: Carte,
): Balade {
  const valeurs = message.valeurs ?? PAR_DEFAUT;
  const alea = hasardDe(message.id);
  const { rues } = carte;
  const voulues = nombreEtapes(valeurs.energie);
  const etapes: Etape[] = [];
  const noeuds: number[] = [];
  const passes = new Set<string>([cle(depart)]);
  let x = depart.px ?? depart.x;
  let y = depart.py ?? depart.y;
  let distance = 0;

  /** Va jusqu'au lieu si l'étape et le trajet entier restent dans les limites. */
  const aller = (lieu: Lieu | null, reserve: number, etapeMax = ETAPE_MAX): boolean => {
    if (!lieu || passes.has(cle(lieu))) return false;
    const vol = ecart(lieu, x, y);
    if (vol > etapeMax || vol < ETAPE_MIN) return false;
    const chemin = rues.chemin(x, y, lieu.x, lieu.y);
    if (chemin.length < 2) return false;
    let d = 0;
    for (let i = 1; i < chemin.length; i++)
      d += Math.hypot(
        rues.xs[chemin[i]!]! - rues.xs[chemin[i - 1]!]!,
        rues.ys[chemin[i]!]! - rues.ys[chemin[i - 1]!]!,
      );
    if (d < 1 || distance + d > TRAJET_MAX - reserve) return false;
    noeuds.push(...(noeuds.length ? chemin.slice(1) : chemin));
    distance += d;
    const bout = chemin[chemin.length - 1]!;
    x = rues.xs[bout]!;
    y = rues.ys[bout]!;
    passes.add(cle(lieu));
    etapes.push({ ...lieu, px: x, py: y });
    return true;
  };

  for (let k = 0; k < voulues; k++) {
    // le second lieu prend une étape sur deux
    const famille =
      k % 2 === 1 && valeurs.lieu_secondaire !== 'aucun' ? valeurs.lieu_secondaire : valeurs.lieu;
    // on garde de quoi faire les étapes obligatoires : une balade en a toujours deux
    const reserve = etapes.length === 0 ? 700 : 0;
    if (!choisir(famille, reserve)) break;
  }
  return {
    ordre,
    message,
    valeurs,
    depart,
    etapes,
    noeuds,
    distance,
    titre: titre(depart, etapes[etapes.length - 1] ?? depart),
    objets: objetsDe(message, valeurs, etapes),
  };

  function choisir(famille: Famille, reserve: number): boolean {
    // 1. un lieu de la famille, dans l'ordre choisi par l'id ; trop loin : le suivant
    if (famille !== 'habitat')
      for (const l of melanger(carte.lieux[famille], alea)) if (aller(l, reserve)) return true;
    // 2. aucun à 600 m (un seul cimetière, deux commerces…) : la première étape va quand même au
    // plus proche, si le trajet entier reste sous 2,5 km. Sans cela, un deuil finissait à la gare
    const but = plusProche(carte.lieux[famille], x, y, passes);
    if (etapes.length === 0 && aller(but, reserve, TRAJET_MAX)) return true;
    // 3. encore trop loin : un repère proche qui s'en rapproche
    if (but) {
      const loin = ecart(but, x, y);
      const relais = carte.lieux.repere.filter((l) => ecart(l, but.x, but.y) < loin - 80);
      for (const l of melanger(relais, alea)) if (aller(l, reserve)) return true;
    }
    // 4. un logement ; c'est aussi la famille « habitat ». Si l'on cherche autre chose, il est sur
    // le chemin de la famille : sans cela, la chaîne restait des heures dans un même faubourg
    const cap = but ? Math.atan2(but.y - y, but.x - x) : null;
    for (let essai = 0; essai < 24; essai++) {
      const versLeBut = cap !== null && essai < 12;
      const a = versLeBut ? cap + (alea() - 0.5) * 1.2 : alea() * Math.PI * 2;
      const r = versLeBut ? 280 + alea() * 270 : 110 + alea() * (essai < 12 ? 320 : 120);
      if (aller(carte.logement(x + Math.cos(a) * r, y + Math.sin(a) * r), reserve)) return true;
    }
    // 5. dernier recours, pour qu'aucun message ne reste sans trajet : le lieu le plus proche
    if (etapes.length < 2) {
      const tous = Object.values(carte.lieux).flat();
      tous.sort((a, b) => ecart(a, x, y) - ecart(b, x, y));
      for (const l of tous) if (aller(l, 0)) return true;
    }
    return false;
  }
}

const cle = (l: Lieu) => `${Math.round(l.x)},${Math.round(l.y)}`;

function plusProche(liste: Lieu[], x: number, y: number, sauf: Set<string>): Lieu | null {
  let best: Lieu | null = null;
  for (const l of liste) {
    if (sauf.has(cle(l))) continue;
    if (!best || ecart(l, x, y) < ecart(best, x, y)) best = l;
  }
  return best;
}

/** absurdite 0,5 et plus : un objet ; 1 : un près de chaque étape, trois au plus (bible, partie 6). */
function objetsDe(m: MessageOeuvre, v: Valeurs, etapes: Etape[]) {
  if (v.absurdite < 0.5 || m.etat !== 'lu') return [];
  const permises = etapes
    .map((e, i) => ({ e, i }))
    .filter(({ e }) => e.famille !== 'culte' && e.famille !== 'cimetiere' && !e.memoire);
  const alea = hasardDe(m.id, 7);
  const nb = v.absurdite >= 1 ? 3 : 1;
  return melanger(permises, alea)
    .slice(0, nb)
    .map(({ i }) => ({ etape: i, objet: OBJETS[Math.floor(alea() * OBJETS.length)]! }));
}

// ---------- titre : « Du Cimetière Vieux au Plateau des Poètes » ----------

const FEMININ =
  /^(Cathédrale|Basilique|Chapelle|Mosquée|Médiathèque|Gare|Clinique|Cité|Sous-Préfecture|Police|Prison|Chambre|Maison|Statue|Halle|CPAM|Rive|Citadelle|Poste|CCI)/;
const PLURIEL = /^(Halles|Allées|Écluses|Arènes|jardins)/;
const ELISION = /^(É|È|Ê|A|E|I|O|U|Hôtel|Hôpital)/;

/** « de » ou « à », avec le bon article. */
export function avecArticle(mot: 'de' | 'à', nom: string): string {
  const n = nom;
  if (PLURIEL.test(n)) return `${mot === 'de' ? 'des' : 'aux'} ${n}`;
  if (ELISION.test(n)) return `${mot} l’${n}`;
  if (FEMININ.test(n)) return `${mot} la ${n}`;
  return `${mot === 'de' ? 'du' : 'au'} ${n}`;
}

export function titre(depart: Lieu, arrivee: Lieu): string {
  if (depart.nom === arrivee.nom) return `Autour ${avecArticle('de', arrivee.nom)}`;
  const de = avecArticle('de', depart.nom);
  return `${de[0]!.toUpperCase()}${de.slice(1)} ${avecArticle('à', arrivee.nom)}`;
}

// ---------- la chaîne ----------

const memeMessage = (a: MessageOeuvre, b: MessageOeuvre) =>
  a.id === b.id && a.etat === b.etat && JSON.stringify(a.valeurs) === JSON.stringify(b.valeurs);

/**
 * Toutes les balades, dans l'ordre de la chaîne. Si la chaîne change (fourche, message enfin lu),
 * les balades sont recalculées depuis le premier message qui diffère ; les autres ne bougent pas.
 */
export class Chaine {
  readonly balades: Balade[] = [];
  constructor(private readonly carte: Carte) {}

  /** Renvoie l'indice de la première balade recalculée (la longueur si rien n'a changé). */
  maj(messages: readonly MessageOeuvre[]): number {
    let commun = 0;
    while (
      commun < messages.length &&
      commun < this.balades.length &&
      memeMessage(messages[commun]!, this.balades[commun]!.message)
    ) {
      // « confirmé » peut changer sans rien redessiner
      this.balades[commun]!.message = messages[commun]!;
      commun++;
    }
    this.balades.length = commun;
    for (let i = commun; i < messages.length; i++) {
      const avant = this.balades[i - 1];
      const depart = avant
        ? (avant.etapes[avant.etapes.length - 1] ?? avant.depart)
        : this.carte.depart;
      // une balade masquée est calculée aussi : la suivante part toujours du même point
      this.balades.push(calculerBalade(messages[i]!, i + 1, depart, this.carte));
    }
    return commun;
  }
}

// ---------- l'état des quartiers et des bâtiments ----------

export interface EtatQuartier {
  /** Messages comptés (20 au plus). */
  messages: number;
  moyenne: number;
  /** 0 jour, 0,5 crépuscule, 1 nuit. */
  nuit: 0 | 0.5 | 1;
  emotion: Emotion | null;
  /** Moyenne des intensités des messages comptés. */
  force: number;
  /** Moyennes de l'énergie (passants) et de la tension (dureté de la lumière). */
  energie: number;
  tension: number;
}

export const DERNIERS = 20;
export const SEUIL = 0.12;
/** Étages gagnés au plus par un bâtiment visité. */
export const PLAFOND = 4;

export function etatQuartier(valeurs: readonly Valeurs[]): EtatQuartier {
  const l = valeurs.slice(-DERNIERS);
  const moyenneDe = (cle: 'valence' | 'intensite' | 'energie' | 'tension') =>
    l.length ? l.reduce((s, v) => s + v[cle], 0) / l.length : 0;
  const moyenne = moyenneDe('valence');
  const [force, energie, tension] = [
    moyenneDe('intensite'),
    moyenneDe('energie'),
    moyenneDe('tension'),
  ];
  if (!l.length) return { messages: 0, moyenne, nuit: 0, emotion: null, force, energie, tension };
  const compte = new Map<Emotion, { n: number; dernier: number }>();
  l.forEach((v, i) => {
    const c = compte.get(v.emotion) ?? { n: 0, dernier: 0 };
    compte.set(v.emotion, { n: c.n + 1, dernier: i });
  });
  // la plus fréquente ; à égalité, la plus récente
  const [emotion] = [...compte].sort((a, b) => b[1].n - a[1].n || b[1].dernier - a[1].dernier)[0]!;
  return {
    messages: l.length,
    moyenne,
    nuit: moyenne >= SEUIL ? 0 : moyenne <= -SEUIL ? 1 : 0.5,
    emotion,
    force,
    energie,
    tension,
  };
}

/** Un message compte dans la ville s'il a été lu par l'IA et n'est pas masqué. */
export const compte = (b: Balade) => b.message.etat === 'lu';

/** Chaque quartier regarde ses 20 derniers messages : ceux qui s'y arrêtent. */
export function etatDesQuartiers(
  balades: readonly Balade[],
  nb: number,
  quartierDe: (x: number, y: number) => number,
): EtatQuartier[] {
  const listes: Valeurs[][] = Array.from({ length: nb }, () => []);
  for (const b of balades) {
    if (!compte(b)) continue;
    for (const q of new Set(b.etapes.map((e) => quartierDe(e.px, e.py))))
      listes[q]!.push(b.valeurs);
  }
  return listes.map(etatQuartier);
}

/** Une étape sur un bâtiment est une visite : un étage de plus, jusqu'au plafond. */
export function etagesGagnes(balades: readonly Balade[]): Map<number, number> {
  const out = new Map<number, number>();
  for (const b of balades) {
    if (!compte(b)) continue;
    for (const e of b.etapes)
      if (e.batiment >= 0) out.set(e.batiment, Math.min(PLAFOND, (out.get(e.batiment) ?? 0) + 1));
  }
  return out;
}

// ---------- la forme du tracé : la tension ----------

export interface Point {
  x: number;
  y: number;
  /** Demi-largeur (m) de la rue ici : le trait n'en sort pas. */
  demi: number;
}

/** Part de la demi-rue prise par le zigzag, puis par le trait lui-même (traces.ts). */
export const PART_ZIGZAG = 0.4;
export const PART_TRAIT = 0.55;

/**
 * Tension 0 : souple, les angles sont arrondis. Au-dessus, le tracé se casse : plus serré et plus
 * large, mais toujours dans la rue. Les écarts viennent de l'id : toujours les mêmes.
 */
export function tracer(
  noeuds: readonly number[],
  rues: Rues,
  tension: number,
  id: string,
): Point[] {
  const pts: Point[] = noeuds.map((s, i) => {
    const a = i > 0 ? rues.demi(noeuds[i - 1]!, s) : Infinity;
    const b = i < noeuds.length - 1 ? rues.demi(s, noeuds[i + 1]!) : Infinity;
    const d = Math.min(a, b);
    return { x: rues.xs[s]!, y: rues.ys[s]!, demi: Number.isFinite(d) ? d : 2 };
  });
  if (pts.length < 2) return pts;
  if (tension < 0.12) return arrondir(pts);
  const alea = hasardDe(id, 3);
  const pas = 13 - 8 * tension;
  const out: Point[] = [pts[0]!];
  let signe = 1;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    if (L < 0.01) continue;
    const demi = rues.demi(noeuds[i]!, noeuds[i + 1]!);
    const nx = -(b.y - a.y) / L;
    const ny = (b.x - a.x) / L;
    // à tension 1, le pas devient irrégulier
    for (let d = pas; d < L - pas * 0.5; d += pas * (1 - 0.45 * tension * alea())) {
      const e = PART_ZIGZAG * demi * Math.sqrt(tension) * signe * (0.65 + 0.35 * alea());
      out.push({
        x: a.x + ((b.x - a.x) * d) / L + nx * e,
        y: a.y + ((b.y - a.y) * d) / L + ny * e,
        demi,
      });
      signe = -signe;
    }
    out.push(b);
  }
  return out;
}

/** Coupe chaque angle à 30 % de la demi-rue près : la courbe reste dans le carrefour. */
function arrondir(pts: Point[]): Point[] {
  const out: Point[] = [pts[0]!];
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i]!;
    const a = pts[i - 1]!;
    const b = pts[i + 1]!;
    const la = Math.hypot(a.x - p.x, a.y - p.y);
    const lb = Math.hypot(b.x - p.x, b.y - p.y);
    const r = Math.min(la * 0.5, lb * 0.5, p.demi * 1.2);
    if (r < 0.3) {
      out.push(p);
      continue;
    }
    const u = { x: p.x + ((a.x - p.x) * r) / la, y: p.y + ((a.y - p.y) * r) / la };
    const v = { x: p.x + ((b.x - p.x) * r) / lb, y: p.y + ((b.y - p.y) * r) / lb };
    // courbe de Bézier du second degré, en quatre morceaux
    for (let k = 0; k <= 4; k++) {
      const t = k / 4;
      const q = (c: 'x' | 'y') => (1 - t) ** 2 * u[c] + 2 * t * (1 - t) * p[c] + t * t * v[c];
      out.push({ x: q('x'), y: q('y'), demi: p.demi });
    }
  }
  out.push(pts[pts.length - 1]!);
  return out;
}
