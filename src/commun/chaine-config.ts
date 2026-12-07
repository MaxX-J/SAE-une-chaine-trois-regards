// Les deux chaînes (spec v1.1) : le réglage `essai` ou `reelle` choisit ensemble le bloc zéro et les clés.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { KeyObject } from 'node:crypto';
import { hashBloc, messagesHash } from './empreinte.js';
import { clePubliqueDepuisBase64 } from './signature.js';
import type { Bloc, IdNoeud } from './types.js';

export type NomChaine = 'essai' | 'reelle';

/** Ordre de production (spec 3.2.4) : le producteur d'un créneau est ORDRE[créneau mod 3]. */
export const ORDRE: readonly IdNoeud[] = ['noeud-a', 'noeud-b', 'noeud-c'];
export const DUREE_CRENEAU = 20_000;

export const creneau = (timestamp: number): number => Math.floor(timestamp / DUREE_CRENEAU);
export const producteurDu = (timestamp: number): IdNoeud => ORDRE[creneau(timestamp) % 3]!;

export interface ConfigChaine {
  nom: NomChaine;
  blocZero: Bloc;
  clesPubliques: ReadonlyMap<string, KeyObject>;
}

export function construireBlocZero(timestamp: number): Bloc {
  const base = {
    version: 1 as const,
    index: 0,
    timestamp,
    previous_hash: '0'.repeat(64),
    producer: 'genesis',
    messages: [],
    messages_hash: messagesHash([]),
  };
  return { ...base, hash: hashBloc(base), signature: '' };
}

interface FichierChaine {
  bloc_zero_timestamp: number | null;
  bloc_zero_hash: string | null;
  cles_publiques: Record<string, string | null>;
}

export function chargerChaine(nom: NomChaine): ConfigChaine {
  const chemin = fileURLToPath(new URL(`../../infra/chaine-${nom}.json`, import.meta.url));
  const f = JSON.parse(readFileSync(chemin, 'utf8')) as FichierChaine;
  if (f.bloc_zero_timestamp === null || f.bloc_zero_hash === null) {
    throw new Error(`infra/chaine-${nom}.json : bloc zéro à compléter`);
  }
  const blocZero = construireBlocZero(f.bloc_zero_timestamp);
  if (blocZero.hash !== f.bloc_zero_hash) {
    throw new Error(`Bloc zéro recalculé ${blocZero.hash}, attendu ${f.bloc_zero_hash}`);
  }
  const cles = new Map<string, KeyObject>();
  for (const id of ORDRE) {
    const b64 = f.cles_publiques[id];
    if (!b64) throw new Error(`infra/chaine-${nom}.json : clé publique de ${id} à compléter`);
    cles.set(id, clePubliqueDepuisBase64(b64));
  }
  return { nom, blocZero, clesPubliques: cles };
}
