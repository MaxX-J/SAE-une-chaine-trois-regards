// Génère nos cas partagés au format commun (spec v1.1, 10.2) : vecteurs 11 à 14, 17 à 19, 28, 29, 31
// et scénarios 16 et 34. npx tsx tests/vectors/generer.ts — les fichiers sont écrits à côté, puis
// rejoués par tests/vecteurs-partages.test.ts. Ed25519 est déterministe : même résultat à chaque fois.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { idMessage, texteCanoniqueMessage } from '../../src/commun/empreinte.js';
import type { Message } from '../../src/commun/types.js';
import { BLOC1_SPEC, HEURE_SIMULEE, MESSAGE_SPEC, ZERO, bloc, message } from '../aide/fabrique.js';

const BLOCKS = '/api/v1/blocks';
const MESSAGES = '/api/v1/messages';
const STATUS = '/api/v1/status';

/** Nom d'une chaîne de tests/vectors/chaines.json du dépôt commun. */
type NomChaine = 'genese' | 'genese+bloc1' | 'chaine-12';

interface Etape {
  requete: { methode: 'GET' | 'POST'; chemin: string; corps?: unknown };
  /** Seuls `statut` et `error` sont contractuels (6.2) ; les autres champs sont lus dans la réponse. */
  attendu: { statut: number; error?: string } & Record<string, unknown>;
}

interface Cas {
  version_spec: '1.1';
  numero: number;
  nom: string;
  section: string;
  type: 'requete' | 'scenario';
  etat_initial: {
    chaine: NomChaine;
    file_d_attente: Message[];
    heure_du_noeud?: number;
  } & Record<string, unknown>;
  etapes: Etape[] | string[];
  attendu?: Record<string, unknown>;
  explication: string;
  [extra: string]: unknown;
}

const post = (chemin: string, corps: unknown, statut: number, error?: string): Etape => ({
  requete: { methode: 'POST', chemin, corps },
  attendu: error ? { statut, error } : { statut },
});

const requete = (
  numero: number,
  nom: string,
  section: string,
  chaine: NomChaine,
  heure: number,
  etapes: Etape[],
  explication: string,
  extra: Record<string, unknown> = {},
): Cas => ({
  version_spec: '1.1',
  numero,
  nom,
  section,
  type: 'requete',
  etat_initial: { chaine, file_d_attente: [], heure_du_noeud: heure },
  etapes,
  ...extra,
  explication,
});

const cas: Cas[] = [];

// ---------- 11 à 14 : blocs ----------

cas.push(
  requete(
    11,
    'Bloc 1 avec producer = noeud-b, recalculé et signé par noeud-b',
    '3.2.4',
    'genese',
    HEURE_SIMULEE,
    [
      post(
        BLOCKS,
        bloc(ZERO, 'noeud-b', BLOC1_SPEC.timestamp, [MESSAGE_SPEC]),
        422,
        'WRONG_PRODUCER',
      ),
    ],
    'Le bloc 1 de 2.2 (créneau 89844480, 89844480 mod 3 = 0 : noeud-a) avec producer = noeud-b, hash recalculé et signé par noeud-b. Les règles 1 à 3 passent ; la règle 4 échoue.',
  ),
);

cas.push(
  requete(
    12,
    'Bloc 1 avec messages_hash = 64 zéros, recalculé ; puis sans recalcul',
    '3.2.3, 3.2.7',
    'genese',
    HEURE_SIMULEE,
    [
      post(
        BLOCKS,
        bloc(ZERO, 'noeud-a', BLOC1_SPEC.timestamp, [MESSAGE_SPEC], {
          messages_hash: '0'.repeat(64),
        }),
        422,
        'BAD_MESSAGES',
      ),
      post(BLOCKS, { ...BLOC1_SPEC, messages_hash: '0'.repeat(64) }, 422, 'BAD_HASH'),
    ],
    'Étape 1 : hash et signature recalculés avec le faux messages_hash, donc les règles 1 à 6 passent et la règle 7 échoue. Étape 2 : le même champ changé sans recalcul, la règle 3 (hash) échoue d’abord.',
  ),
);

const cinquanteEtUn = Array.from({ length: 51 }, (_, i) =>
  message(
    'noeud-a',
    1796889550000 + i * 1000,
    `Message ${String(i + 1).padStart(2, '0')} du cas 13`,
  ),
);
cas.push(
  requete(
    13,
    'Bloc 1 de 51 messages valides triés, recalculé',
    '3.2.7',
    'genese',
    HEURE_SIMULEE,
    [post(BLOCKS, bloc(ZERO, 'noeud-a', BLOC1_SPEC.timestamp, cinquanteEtUn), 422, 'BAD_MESSAGES')],
    '51 messages de noeud-a, un par seconde à partir de 1796889550000, triés, recalculés et signés. Un bloc en porte 50 au plus (règle 7). Le corps fait moins de 64 Ko (pas de 413).',
  ),
);

cas.push(
  requete(
    14,
    'Bloc 2 de noeud-b contenant le message du bloc 1',
    '3.2.8',
    'genese+bloc1',
    1796889625000,
    [post(BLOCKS, bloc(BLOC1_SPEC, 'noeud-b', 1796889623000, [MESSAGE_SPEC]), 422, 'DUPLICATE')],
    'Chaîne à la hauteur 1 (bloc 1 de 2.2). Bloc 2 au créneau 89844481 (noeud-b), 2 s avant l’heure du nœud, recalculé et signé : seules les règles 1 à 7 passent, le message est déjà dans le bloc 1 (règle 8).',
  ),
);

// ---------- 17 à 19 ----------

const quaranteEtUn = Array.from({ length: 41 }, (_, i) =>
  message(
    'noeud-a',
    HEURE_SIMULEE - 41000 + i * 1000,
    `Message ${String(i + 1).padStart(2, '0')} du cas 17`,
  ),
);
cas.push(
  requete(
    17,
    '41 messages valides et différents en une minute depuis un même pair',
    '8.2',
    'genese',
    HEURE_SIMULEE,
    quaranteEtUn.map((m, i) =>
      i < 40 ? post(MESSAGES, m, 201) : post(MESSAGES, m, 429, 'RATE_LIMIT'),
    ),
    'Tous envoyés depuis la même adresse, limites remises à zéro, à moins de 60 s de l’heure du nœud. Le 41e reçoit 429 et l’en-tête Retry-After. Ce cas peut attendre la S2 (10.0).',
  ),
);

const autre = message('noeud-a', 1796889605000, 'Il fait beau sur les allées Paul-Riquet.');
cas.push(
  requete(
    18,
    'Bloc 2 de noeud-a dans le même créneau que le bloc 1, recalculé, avec un autre message',
    '3.2.5',
    'genese+bloc1',
    1796889619000,
    [post(BLOCKS, bloc(BLOC1_SPEC, 'noeud-a', 1796889619000, [autre]), 422, 'BAD_TIMESTAMP')],
    'Bloc 2 daté 1796889619000, créneau 89844480 comme le bloc 1 : noeud-a est bien le producteur du créneau (règle 4), mais le créneau n’est pas après celui du bloc précédent (règle 5).',
  ),
);

const entree19 = { node: 'noeud-a', timestamp: 1796889604000, content: 'Café à Béziers 🎨' };
const id19 = idMessage(entree19);
if (id19 !== 'cd52fdfe602e662dd141a704350ccdcf605089af37fc7c48f8768fcd4db7bd1d')
  throw new Error('cas 19 faux');
const m19 = message('noeud-a', entree19.timestamp, entree19.content);
cas.push(
  requete(
    19,
    'Calcul de l’id : accents (NFC) et emoji hors du plan de base',
    '2.1',
    'genese',
    HEURE_SIMULEE,
    [post(MESSAGES, m19, 201)],
    'Le texte canonique est encodé en UTF-8 avant SHA-256 : é = c3a9, 🎨 = f09f8ea8. Le message signé par noeud-a est accepté.',
    {
      calcul: {
        entree: entree19,
        content_utf8_hex: Buffer.from(entree19.content, 'utf8').toString('hex'),
        texte_canonique: texteCanoniqueMessage(entree19),
        id: id19,
      },
    },
  ),
);

// ---------- 28 et 29 : deux messages à la même milliseconde ----------

const m28 = [
  message('noeud-b', 1796889601000, 'Le marché des allées est déjà plein.'),
  message('noeud-a', 1796889606000, 'Les platanes perdent leurs dernières feuilles.'),
  message('noeud-c', 1796889606000, 'Odeur de châtaignes grillées place de la Madeleine.'),
];
const bloc28 = bloc(ZERO, 'noeud-a', BLOC1_SPEC.timestamp, m28);
const [d1, d2] = [bloc28.messages[1]!, bloc28.messages[2]!];
if (d1.timestamp !== d2.timestamp || !(d1.id < d2.id)) throw new Error('cas 28 : ordre faux');
cas.push(
  requete(
    28,
    'Bloc 1 valide, trois messages dont deux à la même milliseconde, triés par id',
    '2.2 (M5), 3.2.7',
    'genese',
    HEURE_SIMULEE,
    [
      post(BLOCKS, bloc28, 201),
      {
        requete: { methode: 'GET', chemin: STATUS },
        attendu: { statut: 200, height: 1, tip_hash: bloc28.hash },
      },
    ],
    'Deux messages datés 1796889606000 : à timestamp égal, on trie par id comme texte (comparaison des caractères, pas de la langue). Les trois nœuds doivent trouver le même messages_hash et le même hash ; GET /status annonce ce hash en tête.',
    {
      valeurs: {
        ordre_des_id: bloc28.messages.map((m) => m.id),
        messages_hash: bloc28.messages_hash,
        hash: bloc28.hash,
      },
    },
  ),
);

const bloc29 = bloc(ZERO, 'noeud-a', BLOC1_SPEC.timestamp, [bloc28.messages[0]!, d2, d1], {
  trier: false,
});
cas.push(
  requete(
    29,
    'Le bloc du cas 28 avec les deux messages de même milliseconde inversés, recalculé',
    '2.2 (M5), 3.2.7',
    'genese',
    HEURE_SIMULEE,
    [post(BLOCKS, bloc29, 422, 'BAD_MESSAGES')],
    'Mêmes messages que le cas 28, les deux derniers échangés ; messages_hash, hash et signature recalculés sur ce mauvais ordre. Les règles 1 à 6 passent ; le tri strict (timestamp, puis id) de la règle 7 échoue.',
  ),
);

// ---------- 31 : contenu qui n'est pas en NFC ----------

const contenu31 = 'Café en terrasse sur les allées.';
if (contenu31 === contenu31.normalize('NFC')) throw new Error('cas 31 : contenu déjà en NFC');
const m31 = message('noeud-a', 1796889610000, contenu31);
cas.push(
  requete(
    31,
    'Contenu qui n’est pas en NFC (e + U+0301), recalculé et signé',
    '2.1 (M1), 3.1.2',
    'genese',
    HEURE_SIMULEE,
    [post(MESSAGES, m31, 201)],
    'Le nœud d’origine met le texte en NFC avant de signer, mais un nœud qui reçoit ne le vérifie pas (2.1, M1) : le message est accepté tel quel. Son id est calculé sur les octets reçus (65 cc 81), pas sur la forme NFC (c3 a9).',
    {
      mesures: {
        content_utf8_hex: Buffer.from(contenu31, 'utf8').toString('hex'),
        id_recu: m31.id,
        id_si_nfc: idMessage({
          node: 'noeud-a',
          timestamp: 1796889610000,
          content: contenu31.normalize('NFC'),
        }),
      },
    },
  ),
);

// ---------- Scénarios réseau 16 et 34 ----------

const HEURE_APRES_CHAINE_12 = 1796889835000; // 5 s après le bloc 12 de « chaine-12 »
cas.push({
  version_spec: '1.1',
  numero: 16,
  nom: 'Nœud à la hauteur 0, pair à la hauteur 12 : rattrapage',
  section: '7',
  type: 'scenario',
  etat_initial: {
    chaine: 'genese',
    file_d_attente: [],
    heure_du_noeud: HEURE_APRES_CHAINE_12,
    pair: 'un autre nœud en mode test avec « chaine-12 » et la même heure de départ, horloges qui avancent',
  },
  etapes: [
    'Démarrer le pair avec « chaine-12 » (mode test, réglage essai, heure de départ 1796889835000).',
    'Démarrer le nœud testé avec la seule genèse, à la même heure de départ, ce pair dans sa liste.',
    'Attendre sa sortie de SYNCING, puis appeler GET /status sur les deux.',
  ],
  attendu: {
    noeud_teste:
      'height 12, tip_hash 037a69c5165b2274e6dc2f97fcf22a4b3570c15209b29cd3b470269fcbabbdaf, syncing false, en 60 s au plus',
    journal: 'aucun bloc refusé ; les 12 blocs lus par GET /blocks?from=1&limit=20',
  },
  explication:
    'Le rattrapage lit la chaîne du pair par pages de 20 et la vérifie entière (3.3) avant de l’adopter. L’heure de départ est après le dernier bloc de « chaine-12 » (1796889830000) : à l’heure réelle d’avant le 10/12, la borne future de 5 s (3.2.9a) ferait refuser la chaîne.',
});

cas.push({
  version_spec: '1.1',
  numero: 34,
  nom: 'Horloge à 10 s des deux pairs, messages en file, son créneau arrive',
  section: '4.2 (condition 8), 6.4.3',
  type: 'scenario',
  etat_initial: {
    chaine: 'genese',
    file_d_attente: [MESSAGE_SPEC],
    pairs: 'les deux autres nœuds en marche, à l’heure',
  },
  etapes: [
    'Avancer l’horloge du nœud testé de 10 s (réglage du poste, ou heure de départ du mode test).',
    'Attendre un sondage (10 s), puis deux créneaux du nœud testé.',
    'Essayer d’écrire un message depuis son application.',
    'Remettre son horloge à l’heure, attendre un sondage et son créneau suivant.',
  ],
  attendu: {
    pendant_l_ecart:
      'écart d’environ 10 s affiché avec chaque pair ; aucun bloc produit par le nœud testé, hauteur inchangée chez lui, message toujours dans GET /messages/pending ; l’application ne signe aucun message',
    apres_correction:
      'écart de 2 s au plus avec au moins un pair au sondage suivant ; le nœud produit à son créneau suivant (ou reçoit le bloc d’un autre qui contient le message)',
  },
  explication:
    'Condition 8 de 4.2 : à plus de 2 s de tous les pairs qui répondent, le nœud cesse de produire et de signer. L’écart se mesure à chaque sondage : time − (t_envoi + t_réception) / 2. Un seul pair à moins de 2 s suffit pour reprendre.',
});

const dossier = fileURLToPath(new URL('.', import.meta.url));
for (const c of cas) {
  writeFileSync(
    `${dossier}cas-${String(c.numero).padStart(2, '0')}.json`,
    `${JSON.stringify(c, null, 2)}\n`,
  );
}
console.log(`${cas.length} cas écrits dans ${dossier}`);
