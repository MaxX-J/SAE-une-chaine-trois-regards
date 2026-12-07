// Fabrique de messages et de blocs signés avec les clés de test (spec 10.1), pour les tests.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chargerChaine, construireBlocZero } from '../../src/commun/chaine-config.js';
import { hashBloc, idMessage, messagesHash, compareMessages } from '../../src/commun/empreinte.js';
import { clePriveeDepuisGraine, signer } from '../../src/commun/signature.js';
import type { Bloc, Horloge, Message } from '../../src/commun/types.js';
import { Noeud } from '../../src/noeud/noeud.js';
import type { ClientPairs, Pair } from '../../src/noeud/pairs.js';
import { Stockage } from '../../src/noeud/stockage.js';

export const GRAINES = {
  'noeud-a': '52d11afd6b164b4590697e3a3cddcd4000accbbacd512003c59a57354931561e',
  'noeud-b': 'caf99501213a2a0cdaf85d6cf79da4a9aa24bd2dc289b16b446f75142a6a8765',
  'noeud-c': 'fcd9b53d45c04fd37dbd177397e930a716684de0794e892a8909dc2b6f04f8a4',
} as const;
export type Id = keyof typeof GRAINES;

export const HEURE_SIMULEE = 1796889615000;
export const ESSAI = chargerChaine('essai');
export const ZERO = construireBlocZero(1796083200000);

/** Message de 2.1, recopié de la spec. */
export const MESSAGE_SPEC: Message = {
  version: 1,
  id: 'b3bca9b7e87d09c8e6754051d2ec82ce06a3107ebf2f401e6e8945283e71192e',
  node: 'noeud-a',
  timestamp: 1796889603000,
  content: 'Il pleut sur Béziers ce matin.',
  signature:
    'MDaU5p5ra2cUCfZuZeLzwTu/pAZQEmYH/AGL1c9fv0jQM9GdFIShIfxFq6Kx8ZtVU4+zLMM2++mKECqsdrRhDg==',
};

/** Bloc 1 de 2.2, recopié de la spec. */
export const BLOC1_SPEC: Bloc = {
  version: 1,
  index: 1,
  timestamp: 1796889610000,
  previous_hash: '9af1db54d0c85ea360676841bb029ce5371987373ad199f80ba7d3f5ba652b08',
  producer: 'noeud-a',
  messages: [MESSAGE_SPEC],
  messages_hash: '4960c0f56cd9d1c72f0cd9788cb50d3ddf89623a8bd6fe6fa4d86d2772d85cab',
  hash: '7c8f7209446cda42875929688c6e65510decac8e0119d7cdc7ddf2b5ed5bc6be',
  signature:
    'i8Ahb43JUK56FnatEVe4e4lAEkvmMPOLJzBUhbpvS5YNUk4QlwlJpwweuKtpdC+Mzk/xC4RjE3CYMt4Z+FJsDw==',
};

export const cle = (id: Id) => clePriveeDepuisGraine(GRAINES[id]);

export function message(node: Id, timestamp: number, content: string): Message {
  const id = idMessage({ node, timestamp, content });
  return { version: 1, id, node, timestamp, content, signature: signer(id, cle(node)) };
}

/** Bloc recalculé et signé. `signePar` permet de signer avec une autre clé que celle du producteur. */
export function bloc(
  precedent: Pick<Bloc, 'index' | 'hash'>,
  producer: string,
  timestamp: number,
  messages: Message[],
  o: {
    trier?: boolean;
    messages_hash?: string;
    signePar?: Id;
    previous_hash?: string;
    index?: number;
  } = {},
): Bloc {
  const msgs = o.trier === false ? messages : [...messages].sort(compareMessages);
  const base = {
    version: 1 as const,
    index: o.index ?? precedent.index + 1,
    timestamp,
    previous_hash: o.previous_hash ?? precedent.hash,
    producer,
    messages: msgs,
    messages_hash: o.messages_hash ?? messagesHash(msgs.map((m) => m.id)),
  };
  const hash = hashBloc(base);
  return { ...base, hash, signature: signer(hash, cle(o.signePar ?? (producer as Id))) };
}

export class HorlogeReglable implements Horloge {
  constructor(public t: number = HEURE_SIMULEE) {}
  maintenant() {
    return this.t;
  }
}

/** Client de pairs en mémoire : chaque pair est un autre Noeud de test. */
export function clientMemoire(reseau: Map<string, Noeud>, coupes = new Set<string>()): ClientPairs {
  const n = (p: Pair) => (coupes.has(p.id) ? undefined : reseau.get(p.id));
  const copie = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
  return {
    async statut(p) {
      return n(p)?.statut() ?? null;
    },
    async blocs(p, depuis, limite) {
      const x = n(p);
      return x ? copie(x.blocs(depuis, limite)) : null;
    },
    async file(p) {
      const x = n(p);
      return x ? copie(x.filePourPairs()) : null;
    },
    async envoyerMessage(p, m) {
      n(p)?.recevoirMessage(copie(m));
    },
    async envoyerBloc(p, b) {
      n(p)?.recevoirBloc(copie(b));
    },
  };
}

export function creerNoeud(
  id: Id,
  o: {
    horloge?: Horloge;
    reseau?: Map<string, Noeud>;
    coupes?: Set<string>;
    chemin?: string;
    client?: ClientPairs;
    /** Table de noms des tests ; par défaut aucun nom ne se résout (pas de vrai DNS dans les tests). */
    noms?: Record<string, string[]>;
    /** Pause entre deux essais du rattrapage de démarrage (1 ms par défaut dans les tests). */
    pauseDemarrage?: number;
  } = {},
): Noeud {
  const chemin = o.chemin ?? join(mkdtempSync(join(tmpdir(), 'noeud-')), 'base.sqlite');
  const reseau = o.reseau ?? new Map<string, Noeud>();
  const noeud = new Noeud({
    id,
    clePrivee: cle(id),
    config: ESSAI,
    stockage: new Stockage(chemin, ESSAI.blocZero),
    horloge: o.horloge ?? new HorlogeReglable(),
    pairs: (['noeud-a', 'noeud-b', 'noeud-c'] as const)
      .filter((x) => x !== id)
      .map((x) => ({ id: x, url: `http://${x}:8080/api/v1` })),
    client: o.client ?? clientMemoire(reseau, o.coupes),
    pauseDemarrage: o.pauseDemarrage ?? 1,
    resoudre: async (hote) => o.noms?.[hote] ?? [],
  });
  reseau.set(id, noeud);
  return noeud;
}
