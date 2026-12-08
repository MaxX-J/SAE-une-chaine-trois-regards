# Interface commune (`web/src/ui`)

Jetons et composants du design system v1.1 (Figma, page « Symbole, typographie, design system », cadre « Composants maîtres »), pour toutes les pages : écrire, attendre, la carte.

## Les fichiers

| Fichier | Contenu |
| --- | --- |
| `jetons.css` | Couleurs par rôle (`--fond-*`, `--texte-*`, `--bord-*`), espacements, rayons, ombres, styles de texte, en jour et en nuit |
| `base.css` | Polices, focus bleu de 4 px, texte réservé au lecteur d'écran, mouvement coupé si on le demande |
| `composants.css` | Classes des composants, sans React |
| `*.tsx` | Les mêmes composants pour React |

## Jour et nuit

Une seule définition par jeton, avec `light-dark()`. La page suit le réglage du système (`prefers-color-scheme`). On force un thème avec `data-theme="jour"` ou `data-theme="nuit"` sur `<html>`.

Le jour reprend les variables Figma. La nuit est une **proposition** (08/12), prise dans la palette :

| Rôle | Jour | Nuit | Contraste de nuit sur le panneau |
| --- | --- | --- | --- |
| Panneau | papier `#F6F1E6` | encre `#1C2140` | |
| Texte | encre `#1C2140` | papier `#F6F1E6` | 13,9 |
| Texte discret | `#5C5A66` | sable `#BFB5A4` | 7,7 |
| Erreur | `#A5322C` | colère de nuit `#DB847F` | 5,7 |
| Focus | bleu `#2E5BD0` | tristesse de nuit `#7C9FF2` | 6,0 |
| Bouton principal | encre | papier | 13,9 |
| Avertissement | fenêtre claire `#FFE7A8` | la même, encore allumée | 12,9 (encre dessus) |
| Emblème | encre | jaune lumière `#FFE7A8` | 12,9 |

## Les composants

| Composant | Classe | React |
| --- | --- | --- |
| Bouton principal, secondaire, carré de 48 px (zoom) | `.bouton`, `.bouton--secondaire`, `.bouton--icone` | `Bouton` |
| Champ message : libellé, aide, compteur, erreur avec un signe | `.champ` | `ChampMessage` |
| Case à cocher | `.case` | |
| Panneau posé sur la carte | `.panneau` | `Panneau`, `TitrePanneau` |
| Carte d'information : avertissement, aide | `.carte-info--avertissement`, `.carte-info--aide` | `CarteInfo` |
| Message d'état : erreur, attente, succès, info | `.message-etat--…` | `MessageEtat` |
| Statut : un signe et un mot | `.statut` | `Statut` |
| Signature : emblème et nom | `.signature` | `Signature` |

Règles : 48 px de haut au moins pour tout ce qui se clique, jamais moins de 15 px de texte, jamais la couleur seule (un signe ou un mot avec).

## Pour la carte

Une page sans React (l'essai Three.js) peut importer `jetons.css`, `base.css` et `composants.css`, puis utiliser les classes : `.panneau` pour le panneau de balade, `.bouton--icone` pour le zoom, `.statut` pour l'état d'un message.

## Essayer sans le vrai nœud

Dans un terminal, puis dans un second (PowerShell) :

```
npm run appli:fausse
$env:PORT_APP=3999; npm run dev:web
```

`appli:fausse` est la vraie API de l'application devant un faux nœud : rien n'est signé ni envoyé. Sans `PORT_APP=3999`, la page écrit au vrai nœud (port 3000), et un message accepté y reste pour toujours.
