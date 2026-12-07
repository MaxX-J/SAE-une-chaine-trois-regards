// npm run chaine-reelle : prépare l'ouverture de la chaîne réelle (spec v1.1, 2.3.1 et 10.3).
//
//   npm run chaine-reelle -- --noeud-a <clé> --noeud-b <clé> --noeud-c <clé>
//       vérifie les clés publiques réelles (O3) et les écrit dans infra/chaine-reelle.json
//       (clés publiques seulement : rien de secret) ; le bloc zéro réel est calculé dès que les
//       trois sont là. On peut donner les clés une à une, au fil de leur arrivée.
//   npm run chaine-reelle
//       relit infra/chaine-reelle.json et affiche ce qu'il faut comparer avec les deux autres binômes
//
// La clé de noeud-b peut être omise si NODE_SEED_REELLE est dans .env : elle en est déduite.
// Les trois binômes doivent trouver le même genesis_hash ; sinon, une clé est mal copiée.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  ORDRE,
  construireBlocZero,
  empreinteCles,
  chargerChaine,
} from '../commun/chaine-config.js';
import {
  clePriveeDepuisGraine,
  clePubliqueBase64,
  clePubliqueDepuisBase64,
} from '../commun/signature.js';
import type { IdNoeud } from '../commun/types.js';

const FICHIER = fileURLToPath(new URL('../../infra/chaine-reelle.json', import.meta.url));
const { values: o } = parseArgs({
  options: {
    'noeud-a': { type: 'string' },
    'noeud-b': { type: 'string' },
    'noeud-c': { type: 'string' },
  },
});

interface Fichier {
  description: string;
  bloc_zero_timestamp: number;
  bloc_zero_hash: string | null;
  cles_publiques: Record<IdNoeud, string | null>;
}
const actuel = JSON.parse(readFileSync(FICHIER, 'utf8')) as Fichier;

/** Une clé publique Ed25519 en Base64 : 44 caractères, 32 octets, un point valide de la courbe. */
function verifierCle(id: string, cle: string): string {
  const propre = cle.trim();
  if (!/^[A-Za-z0-9+/]{43}=$/.test(propre))
    throw new Error(`${id} : 44 caractères Base64 attendus`);
  try {
    clePubliqueDepuisBase64(propre);
  } catch {
    throw new Error(`${id} : ce n'est pas une clé publique Ed25519`);
  }
  return propre;
}

const donnees = Object.values(o).some(Boolean);
if (donnees) {
  if (existsSync('.env')) process.loadEnvFile('.env');
  const graine = process.env.NODE_SEED_REELLE;
  const deduite = graine ? clePubliqueBase64(clePriveeDepuisGraine(graine)) : undefined;
  // Les clés arrivent une à une : on garde celles qu'on a, le bloc zéro attend les trois.
  const cles = {} as Record<IdNoeud, string | null>;
  for (const id of ORDRE) {
    const donnee = o[id] ?? (id === 'noeud-b' ? deduite : undefined) ?? actuel.cles_publiques[id];
    cles[id] = donnee ? verifierCle(id, donnee) : null;
  }
  if (deduite && cles['noeud-b'] !== deduite) {
    throw new Error('la clé donnée pour noeud-b ne correspond pas à NODE_SEED_REELLE du .env');
  }
  const connues = ORDRE.map((id) => cles[id]).filter((c): c is string => c !== null);
  if (new Set(connues).size !== connues.length) throw new Error('deux nœuds ont la même clé');
  const completes = connues.length === 3 ? (cles as Record<IdNoeud, string>) : null;
  const hash = completes
    ? construireBlocZero(actuel.bloc_zero_timestamp, empreinteCles(completes)).hash
    : null;
  writeFileSync(
    FICHIER,
    `${JSON.stringify({ ...actuel, bloc_zero_hash: hash, cles_publiques: cles }, null, 2)}
`,
  );
  console.log('infra/chaine-reelle.json écrit.');
}

// Relecture par le chargeur du nœud : ce qui s'affiche est ce que le nœud utilisera.
const f = JSON.parse(readFileSync(FICHIER, 'utf8')) as Fichier;
const manquent = ORDRE.filter((id) => !f.cles_publiques[id]);
if (manquent.length > 0) {
  for (const id of ORDRE) console.log(`  ${id}  ${f.cles_publiques[id] ?? '(manquante)'}`);
  console.log(`Clés manquantes : ${manquent.join(', ')}. Le bloc zéro réel attend les trois.`);
  console.log('Usage : npm run chaine-reelle -- --noeud-a <clé> --noeud-c <clé> [--noeud-b <clé>]');
  process.exit(1);
}
const chaine = chargerChaine('reelle');
console.log('\nÀ comparer caractère par caractère avec les deux autres binômes (10.3) :');
for (const id of ORDRE) console.log(`  ${id}  ${f.cles_publiques[id]}`);
console.log(`  empreinte des clés  ${chaine.blocZero.previous_hash}`);
console.log(
  `  bloc zéro réel      ${chaine.blocZero.hash}  (timestamp ${chaine.blocZero.timestamp})`,
);
console.log('\nPuis CHAINE=reelle dans .env et redémarrer le nœud.');
