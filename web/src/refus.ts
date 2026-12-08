// Textes de refus de la charte éditoriale (partie 4), recopiés de src/application/filtre.ts
// (TEXTES_REFUS), qui ne peut pas être importé dans le navigateur. Un test vérifie qu'ils restent
// identiques. La page affiche d'abord le texte renvoyé par le serveur ; cette copie sert quand le
// serveur ne répond pas.
import type { Raison } from './api.js';

export const TEXTES_REFUS: Record<Raison, string> = {
  lien: 'Les liens ne passent pas. Raconte-le avec tes mots.',
  coordonnee: 'On dirait une coordonnée. Retire-la : ton message sera public et permanent.',
  mot: 'Ce message ne peut pas devenir une balade. Reformule-le sans viser personne.',
  aide: 'Si ça ne va pas, tu peux appeler le 3114, gratuit, jour et nuit. En urgence : 15 ou 112.',
  longueur: 'Entre 1 et 280 caractères.',
  limite: 'Doucement : attends quelques secondes avant le prochain message.',
  indisponible: "Ton message n'est pas parti. Il est gardé ici, réessaie dans un instant.",
};

/** Refus qui portent sur le texte lui-même : ils s'affichent sous le champ. */
export const REFUS_DU_TEXTE: readonly Raison[] = ['lien', 'coordonnee', 'mot', 'longueur'];
