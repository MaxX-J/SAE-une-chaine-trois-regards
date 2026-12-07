// Quand le worker IA tourne (dossier, partie 5) : sur la chaîne réelle, avec la clé d'OpenRouter.
// Jamais sur la chaîne d'essai, sauf contre un faux serveur local (IA_URL en 127.x) : aucun message
// d'essai ne part chez OpenRouter, et l'on peut tout essayer sans toucher au quota.
import type Database from 'better-sqlite3';
import type { Horloge } from '../commun/types.js';
import type { Config } from '../config.js';
import { estBoucleLocale } from '../noeud/pairs.js';
import { creerClientOpenRouter, URL_OPENROUTER } from './openrouter.js';
import { WorkerIA, type OptionsWorker } from './worker.js';

type Reglages = Pick<
  Config,
  'CHAINE' | 'OPENROUTER_API_KEY' | 'IA_URL' | 'IA_RESERVE' | 'IA_QUOTA_JOUR'
>;

const fauxServeur = (url: string | undefined) =>
  url !== undefined && estBoucleLocale(new URL(url).hostname.replace(/^\[|\]$/g, ''));

/** null si le worker doit tourner, sinon la raison de ne pas le lancer. */
export function raisonSansIA(cfg: Reglages, modeTest: boolean): string | null {
  if (modeTest) return 'mode test';
  if (fauxServeur(cfg.IA_URL)) return null;
  if (cfg.CHAINE !== 'reelle') return "chaîne d'essai : l'IA ne lit que la chaîne réelle";
  if (!cfg.OPENROUTER_API_KEY) return 'OPENROUTER_API_KEY manque dans .env';
  return null;
}

export function creerWorker(
  cfg: Reglages,
  db: Database.Database,
  horloge: Horloge,
  journal: OptionsWorker['journal'],
): WorkerIA {
  return new WorkerIA({
    db,
    horloge,
    journal,
    quotaJour: cfg.IA_QUOTA_JOUR,
    reserve: cfg.IA_RESERVE,
    client: creerClientOpenRouter({
      cle: cfg.OPENROUTER_API_KEY ?? 'faux-serveur',
      url: cfg.IA_URL ?? URL_OPENROUTER,
      maintenant: () => horloge.maintenant(),
    }),
  });
}
