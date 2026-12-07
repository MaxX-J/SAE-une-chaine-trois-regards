// Règles du champ `content` (spec 2.1). Jamais de trim() : sa liste d'espaces dépend du langage.

export const LONGUEUR_MAX = 280;

/** Caractère interdit partout : contrôles, séparateurs de ligne, BOM, demi-codets isolés. */
function estInterdit(cp: number): boolean {
  return (
    cp <= 0x1f ||
    (cp >= 0x7f && cp <= 0x9f) ||
    cp === 0x2028 ||
    cp === 0x2029 ||
    cp === 0xfeff ||
    (cp >= 0xd800 && cp <= 0xdfff)
  );
}

/** Espace interdite au début et à la fin. */
function estEspaceDeBord(cp: number): boolean {
  return (
    cp === 0x20 ||
    cp === 0xa0 ||
    cp === 0x1680 ||
    (cp >= 0x2000 && cp <= 0x200a) ||
    cp === 0x202f ||
    cp === 0x205f ||
    cp === 0x3000
  );
}

/** Points de code Unicode d'un texte (un emoji = 1, un demi-codet isolé = 1). */
export function pointsDeCode(texte: string): number[] {
  const cps: number[] = [];
  for (const car of texte) cps.push(car.codePointAt(0)!);
  return cps;
}

/** Renvoie null si le contenu respecte la spec, sinon la raison du refus. */
export function problemeContenu(content: string): string | null {
  const cps = pointsDeCode(content);
  if (cps.length < 1) return 'contenu vide';
  if (cps.length > LONGUEUR_MAX) return `plus de ${LONGUEUR_MAX} points de code`;
  if (cps.some(estInterdit)) return 'caractere interdit';
  if (estEspaceDeBord(cps[0]!) || estEspaceDeBord(cps[cps.length - 1]!))
    return 'espace au debut ou a la fin';
  // Pas de test NFC ici (v1.1, M1, cas 31) : le résultat dépend de la version d'Unicode du langage.
  // Le nœud d'origine met le texte en NFC avant de signer (Noeud.creerMessage) ; les autres ne vérifient pas.
  return null;
}
