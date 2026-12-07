// Production d'un bloc et mesure de l'horloge (spec 4.2 et 6.4) : fonctions sans état, testables seules.
// L'orchestration (quand essayer, quels pairs interroger) est dans la classe Noeud.
import type { KeyObject } from 'node:crypto';
import { DUREE_CRENEAU, ORDRE, creneau } from '../commun/chaine-config.js';
import { compareMessages, hashBloc, messagesHash } from '../commun/empreinte.js';
import { signer } from '../commun/signature.js';
import type { Bloc, Message } from '../commun/types.js';

/** On commence au plus tôt 2 s après le début du créneau (4.2). */
export const DEBUT_PRODUCTION = 2_000;
/** Et on doit avoir signé avant la 15e seconde, pour laisser au bloc le temps d'arriver (4.2). */
export const FIN_SIGNATURE = 15_000;
/** Au-delà de 2 s d'écart avec tous les pairs qui répondent, c'est notre horloge qui est fausse (4.2, condition 8). */
export const ECART_MAX = 2_000;

/** Pourquoi le nœud a produit, ou pas, à une tentative. Sert aux journaux et aux tests. */
export type ResultatProduction =
  | 'produit'
  | 'pas_mon_creneau' // condition 1
  | 'trop_tot' // avant la 2e seconde du créneau
  | 'trop_tard' // après la 15e seconde
  | 'file_vide' // condition 2
  | 'deja_signe' // condition 3 : ce créneau, ou un plus récent, est déjà enregistré
  | 'syncing' // condition 4
  | 'isole' // condition 4 : aucun pair ne répond
  | 'chaine_meilleure' // condition 4 : un pair annonce mieux, on rattrape d'abord
  | 'dernier_bloc_a_moi' // condition 5 (3.2.10)
  | 'tete_plus_recente' // condition 7 (3.2.5) : la tête n'est pas dans un créneau plus ancien
  | 'horloge' // condition 8
  | 'bloc_invalide' // l'auto-vérification a refusé notre propre bloc
  | 'en_cours'; // une tentative tourne déjà

/** Millisecondes écoulées depuis le début du créneau de `t`. */
export const positionDansLeCreneau = (t: number): number => t - creneau(t) * DUREE_CRENEAU;

/** Début du créneau qui suit celui de `t`. */
export const debutCreneauSuivant = (t: number): number => (creneau(t) + 1) * DUREE_CRENEAU;

/**
 * Heure de la prochaine tentative de production : tout de suite si l'on est dans la fenêtre
 * de notre créneau, sinon 2 s après le début de notre prochain créneau.
 */
export function prochaineTentative(maintenant: number, id: string): number {
  const rang = ORDRE.indexOf(id as (typeof ORDRE)[number]);
  if (rang < 0) throw new Error(`Identifiant inconnu : ${id}`);
  let c = creneau(maintenant);
  if (c % 3 === rang && positionDansLeCreneau(maintenant) < FIN_SIGNATURE) {
    return Math.max(maintenant, c * DUREE_CRENEAU + DEBUT_PRODUCTION);
  }
  do c++;
  while (c % 3 !== rang);
  return c * DUREE_CRENEAU + DEBUT_PRODUCTION;
}

/**
 * Construit et signe un bloc posé après `precedent` (2.2) : messages triés par timestamp puis id,
 * messages_hash, hash du texte canonique, signature du hash.
 */
export function construireBloc(
  precedent: Pick<Bloc, 'index' | 'hash'>,
  producer: string,
  timestamp: number,
  messages: readonly Message[],
  clePrivee: KeyObject,
): Bloc {
  const tries = [...messages].sort(compareMessages);
  const base = {
    version: 1 as const,
    index: precedent.index + 1,
    timestamp,
    previous_hash: precedent.hash,
    producer,
    messages: tries,
    messages_hash: messagesHash(tries.map((m) => m.id)),
  };
  const hash = hashBloc(base);
  return { ...base, hash, signature: signer(hash, clePrivee) };
}

/**
 * Écart d'horloge avec un pair, mesuré pendant un GET /status (6.4.3) :
 * son heure moins le milieu de notre aller-retour. Positif : le pair est en avance sur nous.
 */
export function ecartHorloge(heurePair: number, envoi: number, reception: number): number {
  return heurePair - (envoi + reception) / 2;
}
