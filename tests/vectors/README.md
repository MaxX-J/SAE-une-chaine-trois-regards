# Nos cas partagés (binôme 2)

Cas 11 à 14 et 17 à 19 de la spec commune (10.2), à déposer dans `tests/vectors/` du dépôt commun.

Chaque `cas-NN.json` contient :

| Champ | Sens |
| --- | --- |
| `heure_simulee` | Heure du nœud testé, en ms |
| `chaine` | Blocs déjà dans la chaîne du nœud, après le bloc zéro (vide : chaîne de départ) |
| `etapes` | Requêtes envoyées dans l'ordre, avec la réponse attendue (`http` et `error` ou `status`) |
| `calcul` | Cas 19 seulement : entrée, texte canonique et `id` attendus |

Tous les objets sont signés avec les clés de test de la spec (10.1). Le nœud testé est `noeud-b` ; pour les cas 11 à 18, n'importe quel nœud donne la même réponse.

- Générer : `npx tsx tests/vectors/generer.ts` (même résultat à chaque fois : Ed25519 est déterministe).
- Vérifier contre notre nœud : `npm test` (fichier `tests/vecteurs-partages.test.ts`).

Si le dépôt commun fixe un autre format, seul `generer.ts` change.
