// Génère nos cas partagés (spec 10.2 : cas 11 à 14 et 17 à 19) à partir des exemples de la section 2.
// npx tsx tests/vectors/generer.ts — les fichiers JSON sont écrits à côté, puis rejoués par tests/vecteurs-partages.test.ts.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { idMessage, texteCanoniqueMessage } from '../../src/commun/empreinte.js';
import { BLOC1_SPEC, HEURE_SIMULEE, MESSAGE_SPEC, ZERO, bloc, message } from '../aide/fabrique.js';

const POST_BLOCKS = '/api/v1/blocks';
const POST_MESSAGES = '/api/v1/messages';

interface Etape {
  requete: { methode: 'POST'; route: string; corps: unknown };
  attendu: { http: number; status?: string; error?: string };
}

interface Cas {
  cas: number | string;
  titre: string;
  spec: string;
  heure_simulee: number;
  /** Blocs après le bloc zéro, déjà dans la chaîne du nœud testé. Vide : chaîne de départ. */
  chaine: unknown[];
  etapes?: Etape[];
  calcul?: Record<string, unknown>;
  note?: string;
}

const etape = (route: string, corps: unknown, http: number, code?: string): Etape => ({
  requete: { methode: 'POST', route, corps },
  attendu: code ? { http, error: code } : { http, status: http === 201 ? 'accepted' : 'known' },
});

const cas: Cas[] = [];

cas.push({
  cas: 11,
  titre: 'Bloc 1 avec producer = noeud-b, recalculé et signé par noeud-b',
  spec: '3.2.4',
  heure_simulee: HEURE_SIMULEE,
  chaine: [],
  etapes: [
    etape(
      POST_BLOCKS,
      bloc(ZERO, 'noeud-b', BLOC1_SPEC.timestamp, [MESSAGE_SPEC]),
      422,
      'WRONG_PRODUCER',
    ),
  ],
});

cas.push({
  cas: 12,
  titre: 'Bloc 1 avec messages_hash = 64 zéros, recalculé (puis sans recalcul)',
  spec: '3.2.3 et 3.2.7',
  heure_simulee: HEURE_SIMULEE,
  chaine: [],
  etapes: [
    etape(
      POST_BLOCKS,
      bloc(ZERO, 'noeud-a', BLOC1_SPEC.timestamp, [MESSAGE_SPEC], {
        messages_hash: '0'.repeat(64),
      }),
      422,
      'BAD_MESSAGES',
    ),
    etape(POST_BLOCKS, { ...BLOC1_SPEC, messages_hash: '0'.repeat(64) }, 422, 'BAD_HASH'),
  ],
});

const cinquanteEtUn = Array.from({ length: 51 }, (_, i) =>
  message(
    'noeud-a',
    1796889550000 + i * 1000,
    `Message ${String(i + 1).padStart(2, '0')} du cas 13`,
  ),
);
cas.push({
  cas: 13,
  titre: 'Bloc 1 de 51 messages valides triés, recalculé',
  spec: '3.2.7',
  heure_simulee: HEURE_SIMULEE,
  chaine: [],
  etapes: [
    etape(
      POST_BLOCKS,
      bloc(ZERO, 'noeud-a', BLOC1_SPEC.timestamp, cinquanteEtUn),
      422,
      'BAD_MESSAGES',
    ),
  ],
});

cas.push({
  cas: 14,
  titre: 'Chaîne à la hauteur 1 ; bloc 2 de noeud-b contenant le message du bloc 1',
  spec: '3.2.8',
  heure_simulee: 1796889625000,
  chaine: [BLOC1_SPEC],
  etapes: [
    etape(
      POST_BLOCKS,
      bloc(BLOC1_SPEC, 'noeud-b', 1796889623000, [MESSAGE_SPEC]),
      422,
      'DUPLICATE',
    ),
  ],
});

const quaranteEtUn = Array.from({ length: 41 }, (_, i) =>
  message(
    'noeud-a',
    HEURE_SIMULEE - 41000 + i * 1000,
    `Message ${String(i + 1).padStart(2, '0')} du cas 17`,
  ),
);
cas.push({
  cas: 17,
  titre: '41 messages valides et différents en une minute depuis un même pair',
  spec: '8.2',
  heure_simulee: HEURE_SIMULEE,
  chaine: [],
  note: 'Tous envoyés par le même pair, à l’heure simulée, limites remises à zéro. Le 41e reçoit aussi l’en-tête Retry-After.',
  etapes: quaranteEtUn.map((m, i) =>
    etape(POST_MESSAGES, m, i < 40 ? 201 : 429, i < 40 ? undefined : 'RATE_LIMIT'),
  ),
});

const autre = message('noeud-a', 1796889605000, 'Il fait beau sur les allées Paul-Riquet.');
cas.push({
  cas: 18,
  titre:
    'Après le bloc 1, bloc 2 de noeud-a dans le même créneau, recalculé, avec un autre message',
  spec: '3.2.5',
  heure_simulee: 1796889619000,
  chaine: [BLOC1_SPEC],
  etapes: [
    etape(POST_BLOCKS, bloc(BLOC1_SPEC, 'noeud-a', 1796889619000, [autre]), 422, 'BAD_TIMESTAMP'),
  ],
});

const entree19 = { node: 'noeud-a', timestamp: 1796889604000, content: 'Café à Béziers 🎨' };
const id19 = idMessage(entree19);
if (id19 !== 'cd52fdfe602e662dd141a704350ccdcf605089af37fc7c48f8768fcd4db7bd1d')
  throw new Error('cas 19 faux');
const m19 = message('noeud-a', entree19.timestamp, entree19.content);
cas.push({
  cas: 19,
  titre: 'Calcul de l’id : accents (NFC) et emoji hors du plan de base',
  spec: '2.1',
  heure_simulee: HEURE_SIMULEE,
  chaine: [],
  calcul: {
    entree: entree19,
    content_utf8_hex: Buffer.from(entree19.content, 'utf8').toString('hex'),
    texte_canonique: texteCanoniqueMessage(entree19),
    id: id19,
    signature_noeud_a: m19.signature,
  },
  etapes: [etape(POST_MESSAGES, m19, 201)],
});

const dossier = fileURLToPath(new URL('.', import.meta.url));
for (const c of cas) {
  writeFileSync(
    `${dossier}cas-${String(c.cas).padStart(2, '0')}.json`,
    `${JSON.stringify(c, null, 2)}\n`,
  );
}
console.log(`${cas.length} cas écrits dans ${dossier}`);
