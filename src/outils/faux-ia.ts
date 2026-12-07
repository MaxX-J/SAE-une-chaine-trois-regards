// npm run ia:faux : faux serveur OpenRouter sur 127.0.0.1:4010, pour essayer le worker IA sans quota.
// Il répond à chaque lot avec des valeurs valides, tirées du texte : un même texte donne toujours les
// mêmes valeurs. Avec IA_URL=http://127.0.0.1:4010/, le worker tourne aussi sur la chaîne d'essai
// (ou : npm run essai:local -- --ia http://127.0.0.1:4010/).
//
//   npm run ia:faux                    réponses correctes
//   npm run ia:faux -- --port 4011     autre port
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { parseArgs } from 'node:util';
import { EMOTIONS, LIEUX } from '../ia/prompt.js';

const { values: o } = parseArgs({ options: { port: { type: 'string', default: '4010' } } });
const CRANS = [0, 0.25, 0.5, 0.75, 1] as const;
const VALENCES = [-1, -0.5, 0, 0.5, 1] as const;
const choisir = <T>(liste: readonly T[], octet: number): T => liste[octet % liste.length]!;

function valeurs(texte: string) {
  const h = createHash('sha256').update(texte).digest();
  return {
    lieu: choisir(LIEUX, h[0]!),
    lieu_secondaire: 'aucun',
    emotion: choisir(EMOTIONS, h[1]!),
    valence: choisir(VALENCES, h[2]!),
    intensite: choisir(CRANS, h[3]!),
    energie: choisir(CRANS, h[4]!),
    tension: choisir(CRANS, h[5]!),
    absurdite: choisir(CRANS, h[6]!),
  };
}

createServer((req, res) => {
  let brut = '';
  req.on('data', (d: Buffer) => (brut += d.toString('utf8')));
  req.on('end', () => {
    try {
      const corps = JSON.parse(brut) as { model: string; messages: { content: string }[] };
      const lot = (
        JSON.parse(corps.messages[1]!.content) as { messages: { n: number; message: string }[] }
      ).messages;
      const resultats = lot.map((m) => ({ n: m.n, ...valeurs(m.message) }));
      console.log(
        `[${new Date().toLocaleTimeString()}] lot de ${lot.length} message(s), modèle demandé : ${corps.model}`,
      );
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          model: 'faux/serveur-local',
          choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ resultats }) } }],
        }),
      );
    } catch {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 400, message: 'requête illisible' } }));
    }
  });
}).listen(Number(o.port), '127.0.0.1', () =>
  console.log(`Faux serveur IA : http://127.0.0.1:${o.port}/ (Ctrl+C pour arrêter)`),
);
