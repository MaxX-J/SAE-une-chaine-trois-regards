// npm run keygen : crée une graine Ed25519 et affiche la clé publique à envoyer aux six (O3).
// La graine va dans .env (NODE_SEED), jamais dans Git ni dans une demande à l'IA.
import { randomBytes } from 'node:crypto';
import { clePriveeDepuisGraine, clePubliqueBase64 } from '../commun/signature.js';

const graine = randomBytes(32).toString('hex');
console.log(`NODE_SEED=${graine}`);
console.log(`Clé publique (Base64) : ${clePubliqueBase64(clePriveeDepuisGraine(graine))}`);
console.log('Copiez la première ligne dans .env. Ne publiez que la clé publique.');
