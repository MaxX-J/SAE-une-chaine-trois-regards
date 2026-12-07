# Nos cas partagés (binôme 2)

Nos cas de la spec commune v1.1 (10.2), **au format commun**, à déposer dans `tests/vectors/` du dépôt commun :

- vecteurs (type `requete`, rejouables seul) : 11 à 14, 17 à 19, 28, 29, 31 ;
- scénarios réseau (type `scenario`, étapes en phrases) : 16 et 34.

| Champ | Sens |
| --- | --- |
| `numero`, `nom`, `section` | Numéro du cas, son entrée, la section de la spec |
| `etat_initial.chaine` | Nom d'une chaîne de `chaines.json` du dépôt commun : `genese` (vide) ou `genese+bloc1` (bloc 1 de 2.2) |
| `etat_initial.heure_du_noeud` | Heure simulée du nœud testé, en ms |
| `etapes[].requete` | `methode`, `chemin`, `corps` envoyés dans l'ordre |
| `etapes[].attendu` | `statut` et `error` (seuls contractuels, 6.2) ; d'autres champs sont lus dans la réponse (cas 28 : `tip_hash`) |
| `calcul`, `valeurs`, `mesures` | Valeurs intermédiaires pour vérifier un calcul (cas 19, 28, 31) |
| `explication` | Pourquoi ce résultat, et quelle règle échoue |

Tous les objets sont signés avec les clés de test de la spec (10.1), sur la chaîne d'essai.

## Commandes

- Générer : `npx tsx tests/vectors/generer.ts` (même résultat à chaque fois : Ed25519 est déterministe).
- Rejouer contre notre nœud : `npm test` (fichier `tests/vecteurs-partages.test.ts`).
- Rejouer aussi les cas des autres binômes : `VECTEURS_COMMUNS=<dépôt commun>/tests/vectors npm test`.
- Contrôle indépendant, en Python sans dépendance : `python tests/vectors/verifier.py` (ou avec le dossier du dépôt commun en argument). Il réécrit les empreintes, les règles 3.1 et 3.2 et Ed25519 (RFC 8032) sans rien reprendre du code TypeScript.
