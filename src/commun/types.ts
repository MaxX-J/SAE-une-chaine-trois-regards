// Objets de la spec commune (sections 2.1 et 2.2). Les noms de champs suivent la spec.

export type IdNoeud = 'noeud-a' | 'noeud-b' | 'noeud-c';

export interface Message {
  version: 1;
  id: string;
  node: string;
  timestamp: number;
  content: string;
  signature: string;
}

export interface Bloc {
  version: 1;
  index: number;
  timestamp: number;
  previous_hash: string;
  producer: string;
  messages: Message[];
  messages_hash: string;
  hash: string;
  signature: string;
}

/** Codes d'erreur contractuels (spec 3 et 6.3). */
export type CodeErreur =
  | 'MESSAGE_FORMAT'
  | 'MESSAGE_LIMITS'
  | 'UNKNOWN_NODE'
  | 'BAD_ID'
  | 'BAD_SIGNATURE'
  | 'BAD_TIMESTAMP'
  | 'DUPLICATE'
  | 'BLOCK_FORMAT'
  | 'BAD_LINK'
  | 'BAD_HASH'
  | 'WRONG_PRODUCER'
  | 'BAD_MESSAGES'
  | 'SAME_PRODUCER'
  | 'BAD_QUERY'
  | 'NOT_FOUND'
  | 'TOO_LARGE'
  | 'RATE_LIMIT'
  | 'SYNCING'
  | 'INTERNAL';

/** Résultat d'une vérification : soit ok, soit le premier code d'erreur rencontré. */
export type Verdict = { ok: true } | { ok: false; code: CodeErreur; detail: string };

export const OK: Verdict = { ok: true };
export const refus = (code: CodeErreur, detail: string): Verdict => ({ ok: false, code, detail });

/** Horloge injectée : les tests rejouent une heure simulée sans attendre (dossier, partie 8). */
export interface Horloge {
  maintenant(): number;
}

export const horlogeSysteme: Horloge = { maintenant: () => Date.now() };
