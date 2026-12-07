// Appels vers les pairs (spec 6.2 à 6.4) : node:http, délais de la spec, pas de nouvelle tentative immédiate.
import { lookup } from 'node:dns/promises';
import { request } from 'node:http';
import { isIP } from 'node:net';
import type { Bloc, Message } from '../commun/types.js';

export const DELAI_REQUETE = 3_000;
export const DELAI_BLOCS = 10_000;
export const PAGE_BLOCS = 20;

export interface Pair {
  id: string;
  /** Base de l'API, par exemple http://noeud-a:8080/api/v1 */
  url: string;
}

export interface StatutPair {
  version: number;
  node: string;
  height: number;
  tip_hash: string;
  genesis_hash: string;
  queue_size: number;
  time: number;
  syncing: boolean;
}

/** Lit PEERS : `noeud-a=http://noeud-a:8080,noeud-c=http://100.64.0.3:8080`. */
export function lirePairs(texte: string | undefined, moi: string): Pair[] {
  if (!texte) return [];
  return texte
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const [id, base] = s.split('=');
      if (!id || !base) throw new Error(`PEERS mal écrit : ${s}`);
      return { id, url: `${base.replace(/\/$/, '')}/api/v1` };
    })
    .filter((p) => p.id !== moi);
}

/** Hôte d'un pair : son nom Tailscale ou son adresse IP. */
export function hotePair(p: Pair): string {
  return new URL(p.url).hostname.replace(/^\[|\]$/g, '');
}

/** Une adresse de boucle locale : réservée au réglage essai (v1.1, 6.1). */
export function estBoucleLocale(hote: string): boolean {
  return hote === 'localhost' || hote === '::1' || /^127\./.test(hote);
}

/** Écrit une adresse IP reçue comme on l'écrit dans la table (sans le préfixe IPv4 dans IPv6). */
export function normaliserAdresse(ip: string): string {
  return ip.replace(/^::ffff:/, '');
}

/** Résout le nom d'un pair en adresses IP. Une adresse IP est gardée telle quelle. */
export type Resolveur = (hote: string) => Promise<string[]>;

export const resoudreDns: Resolveur = async (hote) => {
  if (isIP(hote)) return [hote];
  const res = await lookup(hote, { all: true });
  return res.map((r) => normaliserAdresse(r.address));
};

interface ReponseHttp {
  status: number;
  json(): unknown;
}

/**
 * Une requête HTTP vers un pair, avec le délai de la spec. `adresseLocale` fixe l'adresse d'où part
 * la requête : en mode test, chaque nœud envoie depuis sa propre adresse 127.0.0.x, pour que le
 * receveur le reconnaisse (v1.1, 6.1). Sur Tailscale, on la laisse au système.
 */
function appel(
  url: string,
  methode: 'GET' | 'POST',
  corps: string | undefined,
  delai: number,
  adresseLocale?: string,
): Promise<ReponseHttp> {
  return new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        method: methode,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        signal: AbortSignal.timeout(delai),
        ...(adresseLocale ? { localAddress: adresseLocale } : {}),
      },
      (res) => {
        const morceaux: Buffer[] = [];
        res.on('data', (m: Buffer) => morceaux.push(m));
        res.on('end', () => {
          const texte = Buffer.concat(morceaux).toString('utf8');
          resolve({ status: res.statusCode ?? 0, json: () => JSON.parse(texte) as unknown });
        });
        res.on('error', reject);
      },
    );
    req.on('error', reject);
    req.end(corps);
  });
}

export interface ClientPairs {
  statut(p: Pair): Promise<StatutPair | null>;
  blocs(p: Pair, depuis: number, limite: number): Promise<unknown[] | null>;
  file(p: Pair): Promise<unknown[] | null>;
  envoyerMessage(p: Pair, m: Message): Promise<void>;
  envoyerBloc(p: Pair, b: Bloc): Promise<void>;
}

/** Client HTTP réel. Toute erreur réseau donne null : un pair muet n'arrête rien. */
/**
 * Client HTTP réel. Toute erreur réseau donne null : un pair muet n'arrête rien.
 * `adresseLocale` : voir `appel` (mode test sur un seul PC).
 */
export function creerClientHttp(adresseLocale?: string): ClientPairs {
  const get = (url: string, delai: number) => appel(url, 'GET', undefined, delai, adresseLocale);
  const post = (url: string, corps: unknown) =>
    appel(url, 'POST', JSON.stringify(corps), DELAI_REQUETE, adresseLocale);
  return {
    async statut(p) {
      try {
        const r = await get(`${p.url}/status`, DELAI_REQUETE);
        return r.status === 200 ? (r.json() as StatutPair) : null;
      } catch {
        return null;
      }
    },
    async blocs(p, depuis, limite) {
      try {
        const r = await get(`${p.url}/blocks?from=${depuis}&limit=${limite}`, DELAI_BLOCS);
        if (r.status !== 200) return null;
        const corps = r.json() as { blocks?: unknown };
        return Array.isArray(corps.blocks) ? corps.blocks : null;
      } catch {
        return null;
      }
    },
    async file(p) {
      try {
        const r = await get(`${p.url}/messages/pending`, DELAI_REQUETE);
        if (r.status !== 200) return null;
        const corps = r.json() as { messages?: unknown };
        return Array.isArray(corps.messages) ? corps.messages : null;
      } catch {
        return null;
      }
    },
    async envoyerMessage(p, m) {
      await post(`${p.url}/messages`, m).catch(() => undefined);
    },
    async envoyerBloc(p, b) {
      await post(`${p.url}/blocks`, b).catch(() => undefined);
    },
  };
}

export const clientHttp: ClientPairs = creerClientHttp();
