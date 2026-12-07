// Filtre de la charte éditoriale (partie 4), avant la signature : liens, coordonnées, liste de mots.
// Le refus ne cite jamais le mot qui a bloqué.
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export type RaisonFiltre = 'lien' | 'coordonnee' | 'mot' | 'aide';

export const TEXTES_REFUS: Record<RaisonFiltre | 'longueur' | 'limite' | 'indisponible', string> = {
  lien: 'Les liens ne passent pas. Raconte-le avec tes mots.',
  coordonnee: 'On dirait une coordonnée. Retire-la : ton message sera public et permanent.',
  mot: 'Ce message ne peut pas devenir une balade. Reformule-le sans viser personne.',
  aide: 'Si ça ne va pas, tu peux appeler le 3114, gratuit, jour et nuit. En urgence : 15 ou 112.',
  longueur: 'Entre 1 et 280 caractères.',
  limite: 'Doucement : attends quelques secondes avant le prochain message.',
  indisponible: "Ton message n'est pas parti. Il est gardé ici, réessaie dans un instant.",
};

const LIEN =
  /\b(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(?:fr|com|net|org|io|be|eu|info|gg|ly|me|co)\b/i;
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
// Téléphone : 9 chiffres ou plus, avec espaces, points ou tirets entre eux (06 12 34 56 78, +33 6…).
const TELEPHONE = /(?:\+\d{1,3}[\s.-]?)?(?:\d[\s.-]?){8,}\d/;

/** Minuscules sans accents, pour comparer aux listes. */
export function replier(texte: string): string {
  return texte.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

function lireListe(nom: string): string[] {
  const chemin = fileURLToPath(new URL(`../../infra/${nom}`, import.meta.url));
  if (!existsSync(chemin)) return [];
  return readFileSync(chemin, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map(replier);
}

export interface Filtre {
  /** null si le texte passe, sinon la raison. `aide` demande une seconde confirmation, pas un refus. */
  verifier(texte: string): RaisonFiltre | null;
}

export function creerFiltre(
  mots: string[] = lireListe('filtre-mots.txt'),
  motsAide: string[] = lireListe('filtre-aide.txt'),
): Filtre {
  const contient = (texte: string, liste: string[]) => {
    const t = ` ${replier(texte).replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
    return liste.some((m) => t.includes(` ${m} `));
  };
  return {
    verifier(texte) {
      // L'email d'abord : sinon « a@b.fr » serait lu comme un lien.
      if (EMAIL.test(texte) || TELEPHONE.test(texte)) return 'coordonnee';
      if (LIEN.test(texte)) return 'lien';
      if (contient(texte, mots)) return 'mot';
      if (contient(texte, motsAide)) return 'aide';
      return null;
    },
  };
}
