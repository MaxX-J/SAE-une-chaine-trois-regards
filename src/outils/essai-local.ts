// Essai à trois nœuds sur un seul PC (spec v1.1, 6.1) : noeud-a, noeud-b et noeud-c sur 127.0.0.1, .2 et .3,
// avec les clés de test (10.1) et la chaîne d'essai. Chaque nœud envoie depuis sa propre adresse.
//
//   npm run essai:local                                   les trois, à l'heure du poste
//   npm run essai:local -- --seulement noeud-a,noeud-b    deux nœuds
//   npm run essai:local -- --heure 1796889835000 --chaine noeud-a=chaine-12 --chaines <chaines.json>
//                                                         scénario 16 : noeud-a part de « chaine-12 »
//   npm run essai:local -- --decalage noeud-b=10000       scénario 34 : horloge de noeud-b 10 s en avance
//   npm run essai:local -- --ia http://127.0.0.1:4010/    worker IA de noeud-b contre le faux serveur
//                                                         (npm run ia:faux), sans toucher au quota
//
// Applications : http://127.0.0.1:3001, .2:3002, .3:3003. Journaux : data/essai-local/<nœud>.log.
// Un résumé (hauteur, tête, file, écarts d'horloge) s'affiche toutes les 10 s. Ctrl+C arrête tout.
import { spawn, type ChildProcess } from 'node:child_process';
import { createWriteStream, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';

const RACINE = fileURLToPath(new URL('../../', import.meta.url));
const NOEUDS = {
  'noeud-a': {
    ip: '127.0.0.1',
    app: 3001,
    graine: '52d11afd6b164b4590697e3a3cddcd4000accbbacd512003c59a57354931561e',
  },
  'noeud-b': {
    ip: '127.0.0.2',
    app: 3002,
    graine: 'caf99501213a2a0cdaf85d6cf79da4a9aa24bd2dc289b16b446f75142a6a8765',
  },
  'noeud-c': {
    ip: '127.0.0.3',
    app: 3003,
    graine: 'fcd9b53d45c04fd37dbd177397e930a716684de0794e892a8909dc2b6f04f8a4',
  },
} as const; // graines de test publiques (spec 10.1), jamais utilisées sur la chaîne réelle
type Id = keyof typeof NOEUDS;

const { values: o } = parseArgs({
  options: {
    seulement: { type: 'string' },
    heure: { type: 'string' },
    chaine: { type: 'string', multiple: true },
    chaines: { type: 'string' },
    decalage: { type: 'string', multiple: true },
    ia: { type: 'string' },
  },
});

const ids = (o.seulement ? o.seulement.split(',') : Object.keys(NOEUDS)) as Id[];
for (const id of ids) if (!(id in NOEUDS)) throw new Error(`nœud inconnu : ${id}`);
const paires = (liste: string[] = []) =>
  Object.fromEntries(liste.map((x) => x.split('=') as [string, string]));
const chaineDe = paires(o.chaine);
const decalageDe = paires(o.decalage);

const dossier = join(RACINE, 'data/essai-local');
rmSync(dossier, { recursive: true, force: true });
mkdirSync(dossier, { recursive: true });
// Les nœuds tournent depuis un dossier vide : le .env du poste (et ses clés) n'est jamais lu.
const ici = mkdtempSync(join(tmpdir(), 'essai-local-'));
const depart = o.heure ? Number(o.heure) : Date.now();

const procs = new Map<Id, ChildProcess>();
for (const id of ids) {
  const n = NOEUDS[id];
  const decalage = Number(decalageDe[id] ?? 0);
  const enTest = Boolean(o.heure || chaineDe[id]);
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot,
    NODE_ID: id,
    NODE_SEED: n.graine,
    CHAINE: 'essai',
    PEERS: ids
      .filter((x) => x !== id)
      .map((x) => `${x}=http://${NOEUDS[x].ip}:8080`)
      .join(','),
    HOST_NODE: n.ip,
    PORT_NODE: '8080',
    HOST_APP: n.ip,
    PORT_APP: String(n.app),
    DB_PATH: join(dossier, `${id}.sqlite`),
    ...(o.ia && id === 'noeud-b' ? { IA_URL: o.ia } : {}),
    ...(enTest
      ? {
          TEST_HEURE: String(depart + decalage),
          TEST_HORLOGE: 'defile',
          ...(chaineDe[id] ? { TEST_CHAINE: chaineDe[id] } : {}),
          ...(o.chaines ? { TEST_CHAINES_FICHIER: resolve(o.chaines) } : {}),
        }
      : decalage
        ? { TEST_DECALAGE: String(decalage) }
        : {}),
  };
  const p = spawn(
    process.execPath,
    [join(RACINE, 'node_modules/tsx/dist/cli.mjs'), join(RACINE, 'src/index.ts')],
    { cwd: ici, env },
  );
  const sortie = createWriteStream(join(dossier, `${id}.log`));
  p.stdout.pipe(sortie);
  p.stderr.pipe(sortie);
  p.on('exit', (code) =>
    console.log(`${id} arrêté (code ${code}), voir data/essai-local/${id}.log`),
  );
  procs.set(id, p);
}
console.log(
  `Démarrés : ${ids.join(', ')}. Applications : ${ids.map((id) => `http://${NOEUDS[id].ip}:${NOEUDS[id].app}`).join(' ')}`,
);

interface Etat {
  height: number;
  tip_hash: string;
  queue_size: number;
  syncing: boolean;
  horloge?: { bonne: boolean; ecarts: Record<string, number> };
}
async function resume(): Promise<void> {
  const lignes = await Promise.all(
    ids.map(async (id) => {
      try {
        const r = await fetch(`http://${NOEUDS[id].ip}:${NOEUDS[id].app}/api/etat`, {
          signal: AbortSignal.timeout(2000),
        });
        const e = (await r.json()) as Etat;
        const ecarts = Object.entries(e.horloge?.ecarts ?? {})
          .map(([p, v]) => `${p.slice(-1)}:${v} ms`)
          .join(' ');
        return `${id}  hauteur ${e.height}  tête ${e.tip_hash.slice(0, 10)}  file ${e.queue_size}${e.syncing ? '  SYNCING' : ''}  horloge ${e.horloge?.bonne === false ? 'FAUSSE' : 'ok'} (${ecarts})`;
      } catch {
        return `${id}  ne répond pas`;
      }
    }),
  );
  const tetes = new Set(lignes.map((l) => /tête (\w+)/.exec(l)?.[1]));
  console.log(
    `\n${new Date().toLocaleTimeString()}${tetes.size === 1 && ids.length > 1 ? '  même tête partout' : ''}\n  ${lignes.join('\n  ')}`,
  );
}
const minuteur = setInterval(() => void resume(), 10_000);

const arreter = () => {
  clearInterval(minuteur);
  for (const p of procs.values()) p.kill();
  setTimeout(() => process.exit(0), 500);
};
process.on('SIGINT', arreter);
process.on('SIGTERM', arreter);
