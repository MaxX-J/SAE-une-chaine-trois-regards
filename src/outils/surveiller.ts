// npm run noeud : lance le nœud et le relance s'il s'arrête (backlog D01).
// Une panne relance après 2 s, puis 4, 8… jusqu'à 30 s. Trois arrêts de suite moins de 5 s après le
// démarrage veulent dire un réglage faux (.env, clé) : on s'arrête et on l'affiche, sans boucler.
// Le démarrage avec le PC se règle une fois avec infra/demarrage-auto.ps1.
import { spawn, type ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = fileURLToPath(new URL('../../', import.meta.url));
const attendre = (ms: number) => new Promise((r) => setTimeout(r, ms));
const heure = () => new Date().toLocaleTimeString();

let enfant: ChildProcess | null = null;
let fin = false;
const arreter = () => {
  fin = true;
  enfant?.kill();
};
process.on('SIGINT', arreter);
process.on('SIGTERM', arreter);

let pause = 2000;
let echecsRapides = 0;
while (!fin) {
  const debut = Date.now();
  enfant = spawn(
    process.execPath,
    [join(RACINE, 'node_modules/tsx/dist/cli.mjs'), join(RACINE, 'src/index.ts')],
    { cwd: RACINE, stdio: 'inherit' },
  );
  const code = await new Promise<number | null>((r) => enfant!.once('exit', r));
  if (fin) break;
  const duree = Date.now() - debut;
  echecsRapides = duree < 5000 ? echecsRapides + 1 : 0;
  if (echecsRapides >= 3) {
    console.error(`[${heure()}] le nœud s'arrête dès le démarrage (code ${code}) : vérifier .env.`);
    process.exit(1);
  }
  if (duree > 60_000) pause = 2000;
  console.error(`[${heure()}] nœud arrêté (code ${code}), relance dans ${pause / 1000} s`);
  await attendre(pause);
  pause = Math.min(pause * 2, 30_000);
}
