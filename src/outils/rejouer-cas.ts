// Rejoue les cas au format commun (spec v1.1, 10.2) contre le vrai processus du nœud, en mode test.
//
//   npm run cas -- <dossier des cas> [numéros…]
//   npm run cas -- ../sae501-chaine-commune/tests/vectors          tous les cas « requete »
//   npm run cas -- tests/vectors 28 29                             seulement les cas 28 et 29
//
// Pour chaque cas, un nœud noeud-b démarre (clés de test, réglage essai) avec la chaîne, la file et
// l'heure du cas, sur 127.0.0.20. Un faux pair sur 127.0.0.21 répond « hauteur 0 » pour que le nœud
// sorte tout de suite de SYNCING ; un cas en SYNCING (36) démarre sans pair. Les requêtes partent du
// poste par HTTP, comme celles d'un autre nœud. Les scénarios réseau sont seulement listés.
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = fileURLToPath(new URL('../../', import.meta.url));
const GRAINE_TEST_B = 'caf99501213a2a0cdaf85d6cf79da4a9aa24bd2dc289b16b446f75142a6a8765'; // spec 10.1, publique
const GENESE_ESSAI = '9af1db54d0c85ea360676841bb029ce5371987373ad199f80ba7d3f5ba652b08';
const NOEUD = { hote: '127.0.0.20', port: 18080, app: 13080 };
const PAIR = { hote: '127.0.0.21', port: 18080 };
const BASE = `http://${NOEUD.hote}:${NOEUD.port}`;

interface Etape {
  requete: { methode: 'GET' | 'POST'; chemin: string; corps?: unknown; corps_brut?: string };
  attendu: { statut: number; error?: string } & Record<string, unknown>;
  heure_du_noeud?: number;
}
interface Cas {
  numero: number;
  nom: string;
  type: string;
  etat_initial: { heure_du_noeud?: number; etat_du_noeud?: string };
  etapes: (Etape | string)[];
}

const attendre = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Faux pair : annonce la genèse d'essai, hauteur 0, file vide. */
function demarrerFauxPair(): Promise<Server> {
  const serveur = createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url?.startsWith('/api/v1/status')) {
      res.end(
        JSON.stringify({
          version: 1,
          node: 'noeud-a',
          height: 0,
          tip_hash: GENESE_ESSAI,
          genesis_hash: GENESE_ESSAI,
          queue_size: 0,
          time: Date.now(),
          syncing: false,
        }),
      );
    } else if (req.method === 'GET') res.end('[]');
    else res.writeHead(201).end('{"status":"accepted"}');
  });
  return new Promise((ok) => serveur.listen(PAIR.port, PAIR.hote, () => ok(serveur)));
}

async function statut(): Promise<{ syncing: boolean } | null> {
  try {
    const r = await fetch(`${BASE}/api/v1/status`, { signal: AbortSignal.timeout(1000) });
    return r.ok ? ((await r.json()) as { syncing: boolean }) : null;
  } catch {
    return null;
  }
}

/** Démarre le nœud sur le cas ; attend qu'il réponde (et qu'il sorte de SYNCING si `pret`). */
async function demarrerNoeud(
  fichier: string,
  heure: number | undefined,
  avecPair: boolean,
): Promise<{ p: ChildProcess; journal: string[] }> {
  const journal: string[] = [];
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot,
    NODE_ID: 'noeud-b',
    NODE_SEED: GRAINE_TEST_B,
    CHAINE: 'essai',
    PEERS: avecPair ? `noeud-a=http://${PAIR.hote}:${PAIR.port}` : '',
    HOST_NODE: NOEUD.hote,
    PORT_NODE: String(NOEUD.port),
    HOST_APP: NOEUD.hote,
    PORT_APP: String(NOEUD.app),
    TEST_CAS: fichier,
    TEST_HORLOGE: 'fixe',
    ...(heure !== undefined ? { TEST_HEURE: String(heure) } : {}),
  };
  // Lancé depuis un dossier vide : le .env du poste (et ses clés) n'est jamais lu.
  const p = spawn(
    process.execPath,
    [join(RACINE, 'node_modules/tsx/dist/cli.mjs'), join(RACINE, 'src/index.ts')],
    { cwd: mkdtempSync(join(tmpdir(), 'cas-')), env },
  );
  p.stdout?.on('data', (d: Buffer) => journal.push(d.toString()));
  p.stderr?.on('data', (d: Buffer) => journal.push(d.toString()));
  for (let i = 0; i < 200; i++) {
    if (p.exitCode !== null) throw new Error(`le nœud s'est arrêté :\n${journal.join('')}`);
    const s = await statut();
    if (s && (!avecPair || !s.syncing)) return { p, journal };
    await attendre(100);
  }
  p.kill();
  throw new Error(`le nœud ne répond pas :\n${journal.join('')}`);
}

async function arreter(p: ChildProcess): Promise<void> {
  if (p.exitCode !== null) return;
  const fin = new Promise((r) => p.once('exit', r));
  p.kill();
  await fin;
}

async function envoyer(e: Etape): Promise<{ statut: number; corps: Record<string, unknown> }> {
  const q = e.requete;
  const r = await fetch(BASE + q.chemin, {
    method: q.methode,
    ...(q.methode === 'POST'
      ? {
          headers: { 'Content-Type': 'application/json' },
          body: q.corps_brut ?? JSON.stringify(q.corps),
        }
      : {}),
  });
  const texte = await r.text();
  let corps: Record<string, unknown> = {};
  try {
    corps = JSON.parse(texte) as Record<string, unknown>;
  } catch {
    /* corps vide ou texte */
  }
  return { statut: r.status, corps };
}

async function rejouer(fichier: string, c: Cas): Promise<string[]> {
  const ecarts: string[] = [];
  const enSynchro = c.etat_initial.etat_du_noeud === 'SYNCING';
  let heure = c.etat_initial.heure_du_noeud;
  let noeud = await demarrerNoeud(fichier, heure, !enSynchro);
  try {
    for (const [i, e] of (c.etapes as Etape[]).entries()) {
      // Une étape à une autre heure (cas 32) : le nœud redémarre sur le même cas à cette heure.
      if (e.heure_du_noeud !== undefined && e.heure_du_noeud !== heure) {
        await arreter(noeud.p);
        heure = e.heure_du_noeud;
        noeud = await demarrerNoeud(fichier, heure, !enSynchro);
      }
      // En SYNCING, une étape qui n'attend plus 503 se joue après la sortie (environ 30 s sans pair).
      if (enSynchro && e.attendu.statut !== 503 && e.requete.methode === 'POST') {
        for (let s = await statut(); s?.syncing; s = await statut()) await attendre(500);
      }
      const r = await envoyer(e);
      const faux = Object.entries(e.attendu).filter(([cle, valeur]) =>
        cle === 'statut' ? r.statut !== valeur : r.corps[cle] !== valeur,
      );
      if (faux.length > 0) {
        ecarts.push(
          `étape ${i + 1} : attendu ${JSON.stringify(e.attendu)}, obtenu ${r.statut} ${JSON.stringify(r.corps)}`,
        );
      }
    }
  } finally {
    await arreter(noeud.p);
  }
  return ecarts;
}

const [dossierArg, ...numeros] = process.argv.slice(2);
if (!dossierArg) {
  console.error('Usage : npm run cas -- <dossier des cas> [numéros…]');
  process.exit(2);
}
const dossier = resolve(dossierArg);
const tous = readdirSync(dossier)
  .filter((f) => /^cas-\d+\.json$/.test(f))
  .map((f) => ({
    fichier: join(dossier, f),
    cas: JSON.parse(readFileSync(join(dossier, f), 'utf8')) as Cas,
  }))
  .filter(({ cas }) => numeros.length === 0 || numeros.includes(String(cas.numero)))
  .sort((a, b) => a.cas.numero - b.cas.numero);

const pair = await demarrerFauxPair();
let echecs = 0;
for (const { fichier, cas } of tous) {
  const rejouable = cas.etapes.every((e) => typeof e === 'object' && 'requete' in e);
  if (!rejouable) {
    console.log(
      `·  cas ${cas.numero} (${cas.type}) : ${cas.nom} — à jouer en direct sur le réseau`,
    );
    continue;
  }
  const debut = Date.now();
  try {
    const ecarts = await rejouer(fichier, cas);
    const duree = `${((Date.now() - debut) / 1000).toFixed(1)} s`;
    if (ecarts.length === 0) console.log(`ok cas ${cas.numero} : ${cas.nom} (${duree})`);
    else {
      echecs++;
      console.log(`ÉCHEC cas ${cas.numero} : ${cas.nom}\n   ${ecarts.join('\n   ')}`);
    }
  } catch (err) {
    echecs++;
    console.log(`ÉCHEC cas ${cas.numero} : ${String(err)}`);
  }
}
pair.close();
console.log(echecs === 0 ? '\nTous les cas rejoués passent.' : `\n${echecs} cas en échec.`);
process.exit(echecs === 0 ? 0 : 1);
