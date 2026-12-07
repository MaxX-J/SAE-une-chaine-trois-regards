// Point d'entrée : un seul processus Node.js (dossier, partie 2) pour le nœud et l'API de l'application.
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pino } from 'pino';
import { chargerChaine } from './commun/chaine-config.js';
import { clePriveeDepuisGraine, clePubliqueBase64 } from './commun/signature.js';
import { horlogeSysteme } from './commun/types.js';
import { lireConfig } from './config.js';
import { creerWorker, raisonSansIA } from './ia/lancement.js';
import { creerApiApplication } from './application/api.js';
import { estModeTest, lireEtatDeTest } from './noeud/mode-test.js';
import { Noeud } from './noeud/noeud.js';
import { creerClientHttp, estBoucleLocale, hotePair, lirePairs } from './noeud/pairs.js';
import { creerApiNoeud } from './noeud/routes.js';
import { Stockage } from './noeud/stockage.js';

if (existsSync('.env')) process.loadEnvFile('.env');
const log = pino({ name: 'noeud-b' });
const cfg = lireConfig();
const chaine = chargerChaine(cfg.CHAINE);
// Chaîne réelle : la vraie clé (NODE_SEED_REELLE) ; chaîne d'essai : la clé de test (NODE_SEED).
const graine = cfg.CHAINE === 'reelle' ? (cfg.NODE_SEED_REELLE ?? cfg.NODE_SEED) : cfg.NODE_SEED;
const clePrivee = clePriveeDepuisGraine(graine);

// La clé publique de la graine doit être celle publiée pour notre nœud : sinon nos blocs seraient refusés.
const attendue = chaine.clesPubliques.get(cfg.NODE_ID)!;
if (clePubliqueBase64(clePrivee) !== clePubliqueBase64(attendue)) {
  throw new Error(
    `${cfg.CHAINE === 'reelle' ? 'NODE_SEED_REELLE' : 'NODE_SEED'} ne correspond pas à la clé publique de ${cfg.NODE_ID} dans infra/chaine-${cfg.CHAINE}.json`,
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

// Mode test (spec 10.2) : horloge injectée, chaîne et file chargées dans une base neuve et jetable,
// pour ne jamais toucher à la base de la chaîne d'essai.
const test = estModeTest(cfg) ? lireEtatDeTest(cfg, chaine) : null;
const chemin = test ? join(mkdtempSync(join(tmpdir(), 'noeud-test-')), 'base.sqlite') : cfg.DB_PATH;
mkdirSync(dirname(chemin), { recursive: true });
const stockage = new Stockage(chemin, chaine.blocZero);
const horloge = test?.horloge ?? horlogeSysteme;
if (test) {
  for (const b of test.blocs) stockage.ajouterBloc(b, horloge.maintenant());
  for (const m of test.file) stockage.ajouterEnFile(m, horloge.maintenant());
  log.warn({ base: chemin }, `MODE TEST : ${test.resume}`);
}
const noeud = new Noeud({
  id: cfg.NODE_ID,
  clePrivee,
  config: chaine,
  stockage,
  horloge,
  pairs,
  // Mode test sur un seul PC : on envoie depuis notre propre adresse 127.0.0.x (v1.1, 6.1).
  client: creerClientHttp(estBoucleLocale(cfg.HOST_NODE) ? cfg.HOST_NODE : undefined),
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
// Worker IA (I01) : dans le même processus, sans jamais bloquer le nœud (dossier, parties 2 et 5).
const sansIA = raisonSansIA(cfg, test !== null);
const worker = sansIA
  ? null
  : creerWorker(cfg, stockage.db, horloge, (niveau, texte, detail) =>
      log[niveau](detail ?? {}, texte),
    );
if (worker) {
  log.info({ url: cfg.IA_URL ?? 'OpenRouter' }, 'worker IA lancé');
  worker.demarrer();
} else {
  log.info({ raison: sansIA }, 'worker IA arrêté');
}
const etatIA = () =>
  worker ? { actif: true, ...worker.etat() } : { actif: false, raison: sansIA };

creerApiApplication(noeud, { etatIA }).listen(cfg.PORT_APP, cfg.HOST_APP, () =>
  log.info({ port: cfg.PORT_APP }, "API de l'application prête"),
);

// Production (N05) : on écrit chaque bloc produit, et chaque tentative empêchée pour une raison
// qui mérite l'attention (pas les tentatives ordinaires : file vide, pas notre créneau).
const ORDINAIRES = new Set(['produit', 'file_vide', 'pas_mon_creneau', 'trop_tot', 'en_cours']);
noeud.on('production', (r) => {
  if (!ORDINAIRES.has(r)) log.warn({ raison: r, hauteur: stockage.hauteur() }, 'pas de bloc');
});
// Condition 8 de 4.2 : l'écart d'horloge est montré au binôme dans la console (6.4.3).
noeud.on('horloge', (bonne) => {
  const etat = noeud.etatHorloge();
  if (bonne) log.info(etat, 'horloge de nouveau d’accord avec un pair : production reprise');
  else
    log.error(etat, 'horloge à plus de 2 s de tous les pairs : production et signature arrêtées');
});

// Au démarrage, le nœud entre en rattrapage (spec 7), puis lance le sondage et la production.
void noeud.synchroniser(true).then(() => {
  log.info({ hauteur: stockage.hauteur() }, 'rattrapage terminé');
  noeud.demarrer();
});

const arreter = () => {
  worker?.arreter();
  noeud.arreter();
  stockage.fermer();
  process.exit(0);
};
process.on('SIGINT', arreter);
process.on('SIGTERM', arreter);
