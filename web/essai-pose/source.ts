// D'où viennent les messages : de la chaîne (GET /api/balades) ou inventés pour l'essai.
// Sans nœud qui répond à cette adresse, la page passe toute seule en messages inventés et le dit.
import { EMOTIONS } from '../essai-ville/couleurs';
import type { Famille, MessageOeuvre, Valeurs } from './balades';
import { hasard } from './donnees';
import { lireSansIA } from './lecture';

export interface Source {
  inventes: boolean;
  messages: MessageOeuvre[];
}

/** Les messages de la chaîne, ou null si le nœud ne répond pas. */
export async function lireChaine(): Promise<MessageOeuvre[] | null> {
  try {
    const r = await fetch('/api/balades', { signal: AbortSignal.timeout(4000) });
    if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) return null;
    const corps = (await r.json()) as { messages?: MessageOeuvre[] };
    return Array.isArray(corps.messages) ? corps.messages : null;
  } catch {
    return null;
  }
}

/** Le message attend encore son bloc : il n'est pas dans la chaîne, mais le nœud le connaît. */
export async function enAttenteDUnBloc(id: string): Promise<boolean> {
  try {
    const r = await fetch(`/api/messages/${id}`);
    return r.ok && ((await r.json()) as { etat?: string }).etat === 'en_attente';
  } catch {
    return false;
  }
}

// ---------- messages inventés ----------

type Brut = [
  string,
  Famille,
  Famille | 'aucun',
  (typeof EMOTIONS)[number],
  number,
  number,
  number,
  number,
  number,
];
/** texte, lieu, second lieu, émotion, valence, intensité, énergie, tension, absurdité */
const EXEMPLES: Brut[] = [
  [
    'J’ai réussi mon permis, je crie depuis dix minutes dans la voiture !!!',
    'repere',
    'aucun',
    'joie',
    1,
    1,
    0.75,
    0,
    0,
  ],
  ['Et si les pigeons payaient un loyer ?', 'habitat', 'nature', 'neutre', 0, 0, 0, 0, 1],
  [
    'Ma grand-mère ne reconnaît plus sa cuisine.',
    'habitat',
    'cimetiere',
    'tristesse',
    -1,
    0.75,
    0,
    0.25,
    0,
  ],
  [
    'Encore un parking à la place des arbres, bravo.',
    'nature',
    'repere',
    'colere',
    -0.5,
    0.75,
    0.5,
    0.75,
    0,
  ],
  [
    'Le marché sentait la pêche et le melon ce matin.',
    'commerce',
    'aucun',
    'joie',
    0.5,
    0.5,
    0.25,
    0,
    0,
  ],
  [
    'J’ai cru entendre quelqu’un dans l’escalier toute la nuit.',
    'habitat',
    'aucun',
    'peur',
    -0.5,
    0.75,
    0.25,
    0.75,
    0,
  ],
  [
    'Un taureau faisait la queue à la médiathèque.',
    'savoir',
    'aucun',
    'surprise',
    0.5,
    0.5,
    0.25,
    0,
    1,
  ],
  ['On a dansé jusqu’à la fermeture, j’ai perdu ma voix.', 'fete', 'aucun', 'joie', 1, 1, 1, 0, 0],
  [
    'Je passe devant sa tombe tous les dimanches.',
    'cimetiere',
    'culte',
    'tristesse',
    -0.5,
    0.5,
    0,
    0,
    0,
  ],
  [
    'Trois réunions pour décider de la date de la réunion.',
    'commerce',
    'savoir',
    'degout',
    -0.5,
    0.5,
    0.25,
    0.25,
    0,
  ],
  [
    'Le canal était si calme qu’on entendait les rames.',
    'eau',
    'nature',
    'joie',
    0.5,
    0.25,
    0,
    0,
    0,
  ],
  ['Le prof a applaudi. Il n’applaudit jamais.', 'savoir', 'aucun', 'surprise', 1, 0.75, 0.5, 0, 0],
  ['On nous a menti pendant des mois, c’est fini.', 'repere', 'aucun', 'colere', -1, 1, 0.75, 1, 0],
  ['Les cloches sonnent et tout le quartier ralentit.', 'culte', 'repere', 'neutre', 0, 0, 0, 0, 0],
  [
    'Le musée était vide, j’ai parlé à un tableau.',
    'art',
    'aucun',
    'surprise',
    0.5,
    0.25,
    0.25,
    0,
    0.5,
  ],
  [
    'Les poubelles débordent depuis lundi.',
    'habitat',
    'repere',
    'degout',
    -0.5,
    0.5,
    0.25,
    0.25,
    0,
  ],
  [
    'Premier jour dans cette ville, je me suis perdu et c’était bien.',
    'repere',
    'nature',
    'joie',
    0.5,
    0.5,
    0.5,
    0,
    0,
  ],
  ['L’eau monte et personne ne regarde.', 'eau', 'aucun', 'peur', -1, 0.75, 0.25, 0.75, 0],
  ['Le train de 18 h a du retard.', 'repere', 'aucun', 'neutre', 0, 0, 0, 0, 0],
  [
    'J’ai chanté faux devant deux cents personnes et elles ont chanté avec moi.',
    'fete',
    'art',
    'joie',
    1,
    1,
    0.75,
    0,
    0,
  ],
  ['Un poisson a traversé l’avenue à vélo.', 'eau', 'repere', 'surprise', 0, 0.25, 0.5, 0, 1],
  ['Le banc où l’on s’asseyait a disparu.', 'nature', 'aucun', 'tristesse', -0.5, 0.5, 0, 0, 0],
  [
    'Ils ont crié sur la caissière pour dix centimes.',
    'commerce',
    'aucun',
    'colere',
    -1,
    0.75,
    0.5,
    0.75,
    0,
  ],
  ['J’ai compris les intégrales, enfin.', 'savoir', 'aucun', 'joie', 1, 0.5, 0.5, 0, 0],
  [
    'Dans mon rêve, la cathédrale partait en vacances.',
    'art',
    'culte',
    'surprise',
    0.5,
    0.25,
    0.25,
    0,
    1,
  ],
  [
    'J’attends les résultats et je ne dors plus.',
    'savoir',
    'habitat',
    'peur',
    -0.5,
    1,
    0.5,
    0.5,
    0,
  ],
];

const hex64 = (n: number) => {
  const r = hasard(Math.imul(n + 1, 0x9e3779b1) ^ 501);
  return Array.from({ length: 8 }, () =>
    Math.floor(r() * 2 ** 32)
      .toString(16)
      .padStart(8, '0'),
  ).join('');
};

const valeursDe = ([
  ,
  lieu,
  second,
  emotion,
  valence,
  intensite,
  energie,
  tension,
  absurdite,
]: Brut): Valeurs => ({
  lieu,
  lieu_secondaire: second,
  emotion,
  valence,
  intensite,
  energie,
  tension,
  absurdite,
});

/** Le n-ième message inventé : toujours le même. Un sur 25 est masqué, un sur 25 en échec. */
export function messageInvente(n: number): MessageOeuvre {
  const id = hex64(n);
  const brut = EXEMPLES[Math.floor(hasard(n * 7919 + 3)() * EXEMPLES.length)]!;
  const bloc = 1 + Math.floor(n / 3);
  if (n % 25 === 8) return { id, etat: 'masque', valeurs: null, bloc };
  if (n % 25 === 17) return { id, etat: 'echec', valeurs: null, texte: 'asdf 12345 bof', bloc };
  return { id, etat: 'lu', valeurs: valeursDe(brut), texte: brut[0], bloc };
}

/** Un message écrit dans l'essai : il ne part nulle part. */
export async function messageEcrit(texte: string, n: number): Promise<MessageOeuvre> {
  const octets = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${n}|${texte}`));
  const id = [...new Uint8Array(octets)].map((o) => o.toString(16).padStart(2, '0')).join('');
  return { id, etat: 'attente', valeurs: null, texte };
}

/** Dans l'essai, aucune IA : des mots connus donnent les valeurs (lecture.ts). */
export function lectureEssai(m: MessageOeuvre): MessageOeuvre {
  return { ...m, etat: 'lu', valeurs: lireSansIA(m.texte ?? '') };
}
