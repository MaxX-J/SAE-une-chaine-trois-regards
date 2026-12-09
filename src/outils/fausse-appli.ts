// npm run appli:fausse : fausse API de l'application sur 127.0.0.1:3999, pour essayer les pages
// sans le vrai nœud. Un message accepté par le vrai nœud est signé pour toujours et partagé avec
// les autres binômes : ici, rien n'est signé ni envoyé, tout reste en mémoire et s'efface à l'arrêt.
//
// C'est la vraie API (src/application/api.ts) : mêmes refus de la charte, même limite de 5 messages
// par 10 s. Seul le nœud est faux. Un message passe « dans un bloc » après 6 s, « confirmé » après 16 s.
//
//   npm run appli:fausse                    puis, ailleurs : PORT_APP=3999 npm run dev:web
//   npm run appli:fausse -- --panne         le nœud refuse tout (503, « indisponible »)
//   npm run appli:fausse -- --port 3998
//
// Liste de mots de la charte : « motinterdit » seulement, pour voir le refus. Aide 3114 : la vraie
// liste (infra/filtre-aide.txt).
import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import { creerApiApplication } from '../application/api.js';
import { creerFiltre } from '../application/filtre.js';
import type { Noeud } from '../noeud/noeud.js';

const { values: o } = parseArgs({
  options: {
    port: { type: 'string', default: '3999' },
    panne: { type: 'boolean', default: false },
  },
});

const DANS_UN_BLOC = 6_000;
const CONFIRME = 16_000;
/** Un faux bloc par message, numéroté dans l'ordre d'écriture : id → heure d'écriture et index. */
const messages = new Map<string, { t: number; index: number }>();
const heureDuBloc = (index: number) => [...messages.values()].find((m) => m.index === index)?.t;

/** Faux nœud : seulement ce que lit l'API de l'application. Aucune clé, aucun pair. */
const fauxNoeud = {
  horloge: { maintenant: () => Date.now() },
  creerMessage(texte: string) {
    if (o.panne) return { ok: false as const, raison: 'file pleine' };
    const timestamp = Date.now();
    const id = createHash('sha256').update(`faux|${timestamp}|${texte}`).digest('hex');
    messages.set(id, { t: timestamp, index: messages.size + 1 });
    console.log(`message ${id.slice(0, 12)}… (${[...texte].length} caractères), rien n'est signé`);
    return { ok: true as const, message: { id, timestamp } };
  },
  stockage: {
    positionMessage(id: string) {
      const m = messages.get(id);
      if (!m) return null;
      return Date.now() - m.t < DANS_UN_BLOC
        ? { block_index: null, position: null }
        : { block_index: m.index, position: 0 };
    },
    hauteur: () => messages.size,
  },
  estConfirme: (index: number) => Date.now() - (heureDuBloc(index) ?? Date.now()) >= CONFIRME,
  statut: () => ({ node: 'faux', height: messages.size, syncing: false }),
  etatHorloge: () => ({ bonne: true, ecarts: {} }),
};

const api = creerApiApplication(fauxNoeud as unknown as Noeud, {
  filtre: creerFiltre(['motinterdit']),
});
const port = Number(o.port);
const serveur = api.listen(port, '127.0.0.1', () => {
  console.log(`Fausse API de l'application sur http://127.0.0.1:${port}/api`);
  console.log(o.panne ? 'Mode panne : tout envoi répond 503.' : 'Rien ne part vers un vrai nœud.');
});

process.on('SIGINT', () => serveur.close(() => process.exit(0)));
