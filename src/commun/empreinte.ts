// Textes canoniques et empreintes (spec 2.1 et 2.2).
// Les empreintes ne portent jamais sur du JSON, seulement sur ces textes à barres.
import { createHash } from 'node:crypto';
import type { Bloc, Message } from './types.js';

/** SHA-256 d'un texte encodé en UTF-8, en 64 caractères hexadécimaux minuscules. */
export function sha256Hex(texte: string): string {
  return createHash('sha256').update(Buffer.from(texte, 'utf8')).digest('hex');
}

export function texteCanoniqueMessage(m: Pick<Message, 'node' | 'timestamp' | 'content'>): string {
  return `v1|message|${m.node}|${m.timestamp}|${sha256Hex(m.content)}`;
}

export function idMessage(m: Pick<Message, 'node' | 'timestamp' | 'content'>): string {
  return sha256Hex(texteCanoniqueMessage(m));
}

/** Empreinte des `id` des messages, dans l'ordre, reliés par des virgules. */
export function messagesHash(ids: readonly string[]): string {
  return sha256Hex(ids.join(','));
}

export function texteCanoniqueBloc(
  b: Pick<Bloc, 'index' | 'timestamp' | 'previous_hash' | 'producer' | 'messages_hash'>,
): string {
  return `v1|block|${b.index}|${b.timestamp}|${b.previous_hash}|${b.producer}|${b.messages_hash}`;
}

export function hashBloc(
  b: Pick<Bloc, 'index' | 'timestamp' | 'previous_hash' | 'producer' | 'messages_hash'>,
): string {
  return sha256Hex(texteCanoniqueBloc(b));
}

/** Ordre des messages dans un bloc et dans la file : timestamp (nombre), puis id (texte). */
export function compareMessages(a: Message, b: Message): number {
  if (a.timestamp !== b.timestamp) return a.timestamp - b.timestamp;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}
