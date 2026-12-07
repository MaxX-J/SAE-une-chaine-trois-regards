// Rejoue un cas au format commun (spec v1.1, 10.2) contre notre nœud, sur HTTP, à l'heure simulée.
// Sert à nos cas (tests/vectors/) et à ceux des autres binômes (dossier du dépôt commun).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import type { Bloc, Message } from '../../src/commun/types.js';
import { creerApiNoeud } from '../../src/noeud/routes.js';
import { BLOC1_SPEC, HorlogeReglable, creerNoeud } from './fabrique.js';

export interface EtapeRequete {
  requete: {
    methode: 'GET' | 'POST';
    chemin: string;
    corps?: unknown;
    /** Corps envoyé tel quel (JSON illisible, par exemple). */
    corps_brut?: string;
  };
  attendu: { statut: number; error?: string } & Record<string, unknown>;
  /** Heure du nœud pour cette étape seulement (cas 32). */
  heure_du_noeud?: number;
}

export interface CasCommun {
  version_spec: string;
  numero: number;
  nom: string;
  type: 'requete' | 'recuperation_de_file' | 'scenario';
  etat_initial: {
    chaine: string;
    file_d_attente?: Message[];
    heure_du_noeud?: number;
    etat_du_noeud?: string;
  };
  etapes: EtapeRequete[] | string[];
}

export interface Ecart {
  etape: number;
  attendu: Record<string, unknown>;
  obtenu: { statut: number; corps: unknown };
}

/** Chaînes de départ sans le fichier commun : la genèse, et le bloc 1 de 2.2. */
const CHAINES_DE_BASE: Record<string, Bloc[]> = { genese: [], 'genese+bloc1': [BLOC1_SPEC] };

/** Les cas d'un dossier, et ses chaînes (chaines.json s'il existe, blocs zéro compris). */
export function lireDossier(dossier: string): {
  cas: CasCommun[];
  chaines: Record<string, Bloc[]>;
} {
  const cas = readdirSync(dossier)
    .filter((f) => /^cas-\d+\.json$/.test(f))
    .map((f) => JSON.parse(readFileSync(join(dossier, f), 'utf8')) as CasCommun)
    .sort((a, b) => a.numero - b.numero);
  const chaines = { ...CHAINES_DE_BASE };
  const fichier = join(dossier, 'chaines.json');
  if (existsSync(fichier)) {
    const lu = JSON.parse(readFileSync(fichier, 'utf8')) as { chaines: Record<string, Bloc[]> };
    for (const [nom, blocs] of Object.entries(lu.chaines)) chaines[nom] = blocs.slice(1);
  }
  return { cas, chaines };
}

export const estRejouable = (c: CasCommun): boolean =>
  c.type !== 'scenario' && c.etapes.every((e) => typeof e === 'object' && 'requete' in e);

/**
 * Rejoue les étapes d'un cas sur un nœud neuf (noeud-b, chaîne d'essai, clés de test).
 * Compare `statut`, `error`, puis chaque autre champ de `attendu` avec le champ du même nom dans la réponse.
 * En SYNCING (cas 36), le nœud y reste tant que les étapes attendent 503, puis en sort.
 */
export async function rejouer(c: CasCommun, chaines: Record<string, Bloc[]>): Promise<Ecart[]> {
  const blocs = chaines[c.etat_initial.chaine];
  if (!blocs) throw new Error(`cas ${c.numero} : chaîne « ${c.etat_initial.chaine} » inconnue`);
  const heure = c.etat_initial.heure_du_noeud ?? 1796889615000;
  const enSynchro = c.etat_initial.etat_du_noeud === 'SYNCING';
  const horloge = new HorlogeReglable(heure);
  const noeud = creerNoeud('noeud-b', {
    horloge,
    pauseDemarrage: enSynchro ? 100 : 1,
  });
  for (const b of blocs) noeud.stockage.ajouterBloc(b, 0);
  for (const m of c.etat_initial.file_d_attente ?? []) noeud.stockage.ajouterEnFile(m, heure);
  const synchro = enSynchro ? noeud.synchroniser(true) : null;

  const api = creerApiNoeud(noeud);
  const ecarts: Ecart[] = [];
  for (const [i, e] of (c.etapes as EtapeRequete[]).entries()) {
    if (e.heure_du_noeud !== undefined) horloge.t = e.heure_du_noeud;
    if (synchro && e.attendu.statut !== 503 && e.requete.methode === 'POST') await synchro;
    const q = e.requete;
    const r =
      q.methode === 'GET'
        ? await request(api).get(q.chemin)
        : await request(api)
            .post(q.chemin)
            .set('Content-Type', 'application/json')
            .send(q.corps_brut ?? JSON.stringify(q.corps));
    const corps = r.body as Record<string, unknown>;
    const juste = Object.entries(e.attendu).every(([cle, valeur]) =>
      cle === 'statut'
        ? r.status === valeur
        : cle === 'error'
          ? corps?.error === valeur
          : corps?.[cle] === valeur,
    );
    if (!juste)
      ecarts.push({ etape: i + 1, attendu: e.attendu, obtenu: { statut: r.status, corps } });
  }
  await synchro;
  noeud.stockage.fermer();
  return ecarts;
}
