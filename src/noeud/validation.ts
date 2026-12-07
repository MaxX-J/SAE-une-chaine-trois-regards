// Validité des messages, des blocs et des chaînes (spec 3.1 à 3.3, borne future de la v1.1).
// Chaque fonction vérifie dans l'ordre de la spec et s'arrête à la première erreur.
import { z } from 'zod';
import { problemeContenu } from '../commun/contenu.js';
import { compareMessages, hashBloc, idMessage, messagesHash } from '../commun/empreinte.js';
import { verifier } from '../commun/signature.js';
import { creneau, producteurDu, type ConfigChaine } from '../commun/chaine-config.js';
import { OK, refus, type Bloc, type Message, type Verdict } from '../commun/types.js';

/** Fenêtre de 60 s à la première réception d'un message (3.1.7). */
export const FENETRE_MESSAGE = 60_000;
/** Un bloc nouveau : 5 s au plus dans le futur, 30 s au plus dans le passé (3.2.9). */
export const BLOC_FUTUR_MAX = 5_000;
export const BLOC_PASSE_MAX = 30_000;
export const MESSAGES_PAR_BLOC = 50;

const hex64 = z.string().regex(/^[0-9a-f]{64}$/);
// 64 octets en Base64 standard = 86 caractères puis "==".
const signature88 = z.string().regex(/^[A-Za-z0-9+/]{86}==$/);
const horodatage = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

// strict() refuse les champs inconnus ; null et les champs absents échouent aussi.
export const schemaMessage = z.strictObject({
  version: z.literal(1),
  id: hex64,
  node: z.string(),
  timestamp: horodatage,
  content: z.string(),
  signature: signature88,
});

const objet = z.custom<Record<string, unknown>>(
  (v) => typeof v === 'object' && v !== null && !Array.isArray(v),
);

export const schemaBloc = z.strictObject({
  version: z.literal(1),
  index: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  timestamp: horodatage,
  previous_hash: hex64,
  producer: z.string(),
  messages: z.array(objet),
  messages_hash: hex64,
  hash: hex64,
  signature: signature88,
});

function premiereErreurZod(e: z.ZodError): string {
  const i = e.issues[0];
  return i ? `${i.path.join('.') || 'objet'} : ${i.message}` : 'format invalide';
}

/**
 * Règles 1 à 5 de 3.1 : format, limites, nœud connu, id, signature.
 * Les règles 6 (déjà connu) et 7 (fenêtre de 60 s) dépendent du contexte : voir la route.
 */
export function verifierMessage(brut: unknown, config: ConfigChaine): Verdict {
  const f = schemaMessage.safeParse(brut);
  if (!f.success) return refus('MESSAGE_FORMAT', premiereErreurZod(f.error));
  const m = f.data;
  const pb = problemeContenu(m.content);
  if (pb) return refus('MESSAGE_LIMITS', pb);
  const cle = config.clesPubliques.get(m.node);
  if (!cle) return refus('UNKNOWN_NODE', `noeud inconnu : ${m.node}`);
  if (idMessage(m) !== m.id) return refus('BAD_ID', 'empreinte differente');
  if (!verifier(m.id, m.signature, cle)) return refus('BAD_SIGNATURE', 'signature invalide');
  return OK;
}

/** Règle 3.1.7 : seulement à la première réception par POST /messages ou à la création. */
export function dansLaFenetre(m: Message, maintenant: number): boolean {
  return Math.abs(m.timestamp - maintenant) < FENETRE_MESSAGE;
}

export interface ContexteBloc {
  config: ConfigChaine;
  /** Vrai si l'id est déjà dans un bloc plus ancien de la chaîne sur laquelle on s'enchaîne. */
  dejaDansLaChaine: (id: string) => boolean;
  /**
   * `reception` : bloc nouveau reçu par POST /blocks, règle 3.2.9 complète.
   * `chaine` : chaîne téléchargée ou relue, seule la borne future de 5 s (v1.1) s'applique.
   */
  mode: 'reception' | 'chaine';
  maintenant: number;
}

/** Règles 1 à 10 de 3.2, dans l'ordre, pour un bloc posé après `precedent`. */
export function verifierBloc(brut: unknown, precedent: Bloc, ctx: ContexteBloc): Verdict {
  // 1. Format
  const f = schemaBloc.safeParse(brut);
  if (!f.success) return refus('BLOCK_FORMAT', premiereErreurZod(f.error));
  const b = f.data as unknown as Bloc;

  // 2. Lien
  if (b.index !== precedent.index + 1 || b.previous_hash !== precedent.hash) {
    return refus('BAD_LINK', `ne suit pas le bloc ${precedent.index}`);
  }
  // 3. Empreinte
  if (hashBloc(b) !== b.hash) return refus('BAD_HASH', 'hash recalcule different');
  // 4. Producteur du créneau
  if (producteurDu(b.timestamp) !== b.producer) {
    return refus(
      'WRONG_PRODUCER',
      `le creneau ${creneau(b.timestamp)} est a ${producteurDu(b.timestamp)}`,
    );
  }
  // 5. Un seul bloc par créneau
  if (creneau(b.timestamp) <= creneau(precedent.timestamp)) {
    return refus('BAD_TIMESTAMP', 'creneau pas plus recent que le bloc precedent');
  }
  // 6. Signature du producteur
  const cle = ctx.config.clesPubliques.get(b.producer);
  if (!cle || !verifier(b.hash, b.signature, cle))
    return refus('BAD_SIGNATURE', 'signature du bloc invalide');

  // 7. Nombre, tri et empreinte des messages. Le tri se lit sur les champs bruts, avant le test 8.
  if (b.messages.length < 1 || b.messages.length > MESSAGES_PAR_BLOC) {
    return refus('BAD_MESSAGES', `${b.messages.length} messages`);
  }
  const brutsTries = b.messages.every((m, i) => {
    if (i === 0) return true;
    const a = b.messages[i - 1] as Partial<Message>;
    const c = m as Partial<Message>;
    if (typeof a.timestamp !== 'number' || typeof c.timestamp !== 'number') return true; // le test 8 refusera
    if (typeof a.id !== 'string' || typeof c.id !== 'string') return true;
    // Strict (v1.1, M5) : le même message deux fois n'est pas trié strictement, donc BAD_MESSAGES.
    return compareMessages(a as Message, c as Message) < 0;
  });
  if (!brutsTries) return refus('BAD_MESSAGES', 'messages mal tries ou en double');
  const ids = b.messages.map((m) => (m as Partial<Message>).id);
  if (
    ids.some((id) => typeof id !== 'string') ||
    messagesHash(ids as string[]) !== b.messages_hash
  ) {
    return refus('BAD_MESSAGES', 'messages_hash different');
  }

  // 8. Chaque message, puis les doublons
  const vus = new Set<string>();
  for (const m of b.messages) {
    const v = verifierMessage(m, ctx.config);
    if (!v.ok) return v;
    const id = (m as unknown as Message).id;
    if (vus.has(id) || ctx.dejaDansLaChaine(id))
      return refus('DUPLICATE', `message ${id} deja present`);
    vus.add(id);
  }

  // 9. Fenêtre d'horloge
  if (b.timestamp > ctx.maintenant + BLOC_FUTUR_MAX)
    return refus('BAD_TIMESTAMP', 'bloc dans le futur');
  if (ctx.mode === 'reception' && b.timestamp < ctx.maintenant - BLOC_PASSE_MAX) {
    return refus('BAD_TIMESTAMP', 'bloc trop ancien');
  }

  // 10. Jamais deux blocs de suite du même producteur
  if (b.producer === precedent.producer)
    return refus('SAME_PRODUCER', 'meme producteur que le bloc precedent');
  return OK;
}

/** Une chaîne téléchargée (3.3) : bloc zéro exact, chaque bloc valide, index sans trou, id uniques. */
export function verifierChaine(
  blocs: readonly unknown[],
  ctx: Omit<ContexteBloc, 'dejaDansLaChaine' | 'mode'>,
): Verdict {
  if (!estBlocZero(blocs[0], ctx.config.blocZero)) return refus('BAD_LINK', 'bloc zero different');
  const ids = new Set<string>();
  for (let i = 1; i < blocs.length; i++) {
    const v = verifierBloc(blocs[i], blocs[i - 1] as Bloc, {
      ...ctx,
      mode: 'chaine',
      dejaDansLaChaine: (id) => ids.has(id),
    });
    if (!v.ok) return v;
    for (const m of (blocs[i] as Bloc).messages) ids.add(m.id);
  }
  return OK;
}

/** Compare champ par champ : l'ordre des clés d'un JSON reçu ne compte pas. */
export function estBlocZero(brut: unknown, zero: Bloc): boolean {
  if (typeof brut !== 'object' || brut === null || Array.isArray(brut)) return false;
  const o = brut as Record<string, unknown>;
  const cles = Object.keys(zero) as (keyof Bloc)[];
  if (Object.keys(o).length !== cles.length) return false;
  return cles.every((k) =>
    k === 'messages' ? Array.isArray(o.messages) && o.messages.length === 0 : o[k] === zero[k],
  );
}
