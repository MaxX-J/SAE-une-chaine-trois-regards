// Règles du champ message côté navigateur. Elles reprennent celles du nœud (src/commun/contenu.ts),
// pour que le compteur et les refus affichés soient les mêmes que ceux du serveur.
import { LONGUEUR_MAX, pointsDeCode, problemeContenu } from '../../src/commun/contenu.js';

export { LONGUEUR_MAX };

/** Nombre de points de code : un emoji compte pour 1, pas pour 2 comme avec texte.length. */
export const longueur = (texte: string): number => pointsDeCode(texte).length;

/** Le retour à la ligne est interdit par la spec (2.1) : on le remplace par une espace dès la saisie. */
export const sansRetourALaLigne = (texte: string): string =>
  texte.replace(/\r\n|[\r\n\u2028\u2029]/g, ' ');

/** Ce que le serveur fera : NFC. Les espaces de bord sont retirées ici pour éviter un refus inutile. */
export function preparer(texte: string): string {
  return sansRetourALaLigne(texte)
    .normalize('NFC')
    .replace(/^[\s\u00a0\u3000]+|[\s\u00a0\u3000]+$/gu, '');
}

/** null si le texte peut partir. */
export function erreurLocale(texte: string): string | null {
  const t = preparer(texte);
  if (longueur(t) < 1 || longueur(t) > LONGUEUR_MAX) return 'longueur';
  return problemeContenu(t) ? 'longueur' : null;
}
