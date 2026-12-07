// Signatures Ed25519 (RFC 8032) en Base64 standard, sur les 64 caractères ASCII de l'id ou du hash.
import { createPrivateKey, createPublicKey, sign, verify, type KeyObject } from 'node:crypto';

// Préfixes DER : ils transforment 32 octets bruts en clé lisible par node:crypto (spec 10.1).
const PREFIXE_PKCS8 = Buffer.from('302e020100300506032b657004220420', 'hex');
const PREFIXE_SPKI = Buffer.from('302a300506032b6570032100', 'hex');

export function clePriveeDepuisGraine(graineHex: string): KeyObject {
  const graine = Buffer.from(graineHex, 'hex');
  if (graine.length !== 32)
    throw new Error('La graine doit faire 32 octets (64 caractères hexadécimaux)');
  return createPrivateKey({
    key: Buffer.concat([PREFIXE_PKCS8, graine]),
    format: 'der',
    type: 'pkcs8',
  });
}

export function clePubliqueDepuisBase64(base64: string): KeyObject {
  const brute = Buffer.from(base64, 'base64');
  if (brute.length !== 32) throw new Error('Une clé publique Ed25519 fait 32 octets');
  return createPublicKey({
    key: Buffer.concat([PREFIXE_SPKI, brute]),
    format: 'der',
    type: 'spki',
  });
}

/** Clé publique brute (32 octets) en Base64, pour la publier aux six. */
export function clePubliqueBase64(cle: KeyObject): string {
  const publique = cle.type === 'public' ? cle : createPublicKey(cle);
  const spki = publique.export({ format: 'der', type: 'spki' });
  return spki.subarray(PREFIXE_SPKI.length).toString('base64');
}

export function signer(empreinteHex: string, clePrivee: KeyObject): string {
  return sign(null, Buffer.from(empreinteHex, 'ascii'), clePrivee).toString('base64');
}

export function verifier(
  empreinteHex: string,
  signatureBase64: string,
  clePublique: KeyObject,
): boolean {
  const sig = Buffer.from(signatureBase64, 'base64');
  if (sig.length !== 64) return false;
  try {
    return verify(null, Buffer.from(empreinteHex, 'ascii'), clePublique, sig);
  } catch {
    return false;
  }
}
