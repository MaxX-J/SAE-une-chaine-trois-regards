// Point d'entrée : un seul processus Node.js (dossier, partie 2) pour le nœud et l'API de l'application.
import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { pino } from 'pino';
import { chargerChaine } from './commun/chaine-config.js';
import { clePriveeDepuisGraine, clePubliqueBase64 } from './commun/signature.js';
import { horlogeSysteme } from './commun/types.js';
import { lireConfig } from './config.js';
import { creerApiApplication } from './application/api.js';
import { Noeud } from './noeud/noeud.js';
import { clientHttp, estBoucleLocale, hotePair, lirePairs } from './noeud/pairs.js';
import { creerApiNoeud } from './noeud/routes.js';
import { Stockage } from './noeud/stockage.js';

if (existsSync('.env')) process.loadEnvFile('.env');
const log = pino({ name: 'noeud-b' });
const cfg = lireConfig();
const chaine = chargerChaine(cfg.CHAINE);
const clePrivee = clePriveeDepuisGraine(cfg.NODE_SEED);

// La clé publique de la graine doit être celle publiée pour notre nœud : sinon nos blocs seraient refusés.
const attendue = chaine.clesPubliques.get(cfg.NODE_ID)!;
if (clePubliqueBase64(clePrivee) !== clePubliqueBase64(attendue)) {
  throw new Error(
    `NODE_SEED ne correspond pas à la clé publique de ${cfg.NODE_ID} dans infra/chaine-${cfg.CHAINE}.json`,
  );
}

// La chaîne réelle ne parle jamais à une adresse de boucle locale (v1.1, 6.1) : la table de test est refusée.
const pairs = lirePairs(cfg.PEERS, cfg.NODE_ID);
if (cfg.CHAINE === 'reelle') {
  const locaux = pairs.filter((p) => estBoucleLocale(hotePair(p)));
  if (locaux.length > 0) {
    throw new Error(
      `CHAINE=reelle : adresse de test refusée pour ${locaux.map((p) => p.id).join(', ')}`,
    );
  }
}

mkdirSync(dirname(cfg.DB_PATH), { recursive: true });
const stockage = new Stockage(cfg.DB_PATH, chaine.blocZero);
const noeud = new Noeud({
  id: cfg.NODE_ID,
  clePrivee,
  config: chaine,
  stockage,
  horloge: horlogeSysteme,
  pairs,
  client: clientHttp,
});

noeud.on('bloc', (b) =>
  log.info({ index: b.index, hash: b.hash, producteur: b.producer }, 'bloc ajouté'),
);
noeud.on('chaine', (depuis) =>
  log.warn({ depuis, hauteur: stockage.hauteur() }, 'chaîne remplacée'),
);

creerApiNoeud(noeud).listen(cfg.PORT_NODE, cfg.HOST_NODE, () =>
  log.info(
    { port: cfg.PORT_NODE, chaine: cfg.CHAINE, hauteur: stockage.hauteur() },
    'API entre nœuds prête',
  ),
);
creerApiApplication(noeud).listen(cfg.PORT_APP, cfg.HOST_APP, () =>
  log.info({ port: cfg.PORT_APP }, "API de l'application prête"),
);

// Au démarrage, le nœud entre en rattrapage (spec 7).
void noeud
  .synchroniser(true)
  .then(() => log.info({ hauteur: stockage.hauteur() }, 'rattrapage terminé'));

const arreter = () => {
  stockage.fermer();
  process.exit(0);
};
process.on('SIGINT', arreter);
process.on('SIGTERM', arreter);
