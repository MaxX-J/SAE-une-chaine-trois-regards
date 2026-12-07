// npm run horloge : réglage des horloges du début de séance (spec v1.1, 10.3, étape 2).
// 1. Écart du poste avec une référence extérieure joignable par le port 443 (en-tête Date d'une réponse HTTPS).
// 2. Écart avec chaque pair de PEERS (GET /status), mesuré comme au sondage : time − (envoi + réception) / 2.
//
//   npm run horloge                             référence par défaut
//   npm run horloge -- --ref https://exemple.org
//
// L'en-tête Date n'a que la seconde : on fait une vingtaine de requêtes et on croise les intervalles
// possibles, ce qui donne l'écart à quelques dizaines de millisecondes près.
import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { lirePairs } from '../noeud/pairs.js';

const { values: o } = parseArgs({ options: { ref: { type: 'string' } } });
const REFERENCE = o.ref ?? 'https://www.cloudflare.com';
const attendre = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Écart du poste avec la référence : serveur − poste, en ms, avec sa marge. */
async function ecartReference(): Promise<{ ecart: number; marge: number }> {
  let bas = -Infinity;
  let haut = Infinity;
  for (let i = 0; i < 20; i++) {
    const envoi = Date.now();
    const r = await fetch(REFERENCE, { method: 'HEAD', signal: AbortSignal.timeout(5000) });
    const reception = Date.now();
    const date = r.headers.get('date');
    if (!date) throw new Error(`${REFERENCE} ne renvoie pas d'en-tête Date`);
    const seconde = Date.parse(date);
    // L'heure du serveur était dans [seconde, seconde + 1000[ à un instant entre envoi et réception.
    bas = Math.max(bas, seconde - reception);
    haut = Math.min(haut, seconde + 1000 - envoi);
    await attendre(137); // pas un diviseur de 1000 : les échantillons balaient la seconde
  }
  if (bas > haut) throw new Error('mesures incohérentes (réseau trop instable) : réessayez');
  return { ecart: Math.round((bas + haut) / 2), marge: Math.round((haut - bas) / 2) };
}

if (existsSync('.env')) process.loadEnvFile('.env');
console.log(`Référence : ${REFERENCE}`);
try {
  const { ecart, marge } = await ecartReference();
  const sens = ecart > 0 ? 'en retard' : 'en avance';
  console.log(`  Poste ${sens} de ${Math.abs(ecart)} ms (± ${marge} ms) sur la référence.`);
  console.log(
    Math.abs(ecart) > 1000
      ? '  Plus d’1 s : corrigez l’heure du poste à la main avant de lancer le nœud (10.3).'
      : '  Moins d’1 s : rien à corriger.',
  );
} catch (e) {
  console.log(`  Référence injoignable : ${String(e)}`);
}

const pairs = lirePairs(process.env.PEERS, process.env.NODE_ID ?? 'noeud-b');
if (pairs.length > 0) console.log('Pairs (GET /status, comme au sondage de 10 s) :');
for (const p of pairs) {
  try {
    const envoi = Date.now();
    const r = await fetch(`${p.url}/status`, { signal: AbortSignal.timeout(3000) });
    const reception = Date.now();
    const s = (await r.json()) as { time?: number; height?: number };
    if (typeof s.time !== 'number') throw new Error('pas de champ time');
    const ecart = Math.round(s.time - (envoi + reception) / 2);
    const avis =
      Math.abs(ecart) > 2000
        ? '  PLUS DE 2 s : production arrêtée si tous les pairs sont ainsi (4.2)'
        : '';
    console.log(
      `  ${p.id} : ${ecart > 0 ? '+' : ''}${ecart} ms, aller-retour ${reception - envoi} ms, hauteur ${s.height}${avis}`,
    );
  } catch (e) {
    console.log(`  ${p.id} : injoignable (${String(e)})`);
  }
}
