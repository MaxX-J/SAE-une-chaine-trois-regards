# Essai : la ville en Three.js, caméra fixe

**Prototype du 07/12/2026, pas la version finale.** Il sert à décider si le rendu C passe en volumes Three.js. Rien n'est décidé : C01 (« fond de ville en image ») reste telle quelle tant que MaxX-J et withRen n'ont pas choisi ensemble.

## Lancer l'essai

Sur le Mac M1 comme sur le PC Windows, depuis la racine du dépôt :

```bash
npm install
npm run ville
```

La page `essai-ville.html` s'ouvre dans le navigateur. On s'y déplace en glissant (ou au clavier, flèches), on zoome à la molette, au pincement ou avec les trois boutons de droite ; « Aller à un repère » survole jusqu'à la cathédrale, aux écluses de Fonseranes, etc. « Simuler un message » trace une balade dans les rues ; la carte en bas à gauche l'écrit (émotion, motif, étapes, humeur du quartier).

Pour mesurer, ouvrir **Réglages et mesures** :

1. Cliquer **Mesurer (20 s)** sans toucher à rien. La page joue quatre phases (vue d'ensemble, déplacement, zoom, zoom avec 2 messages par seconde).
2. Cliquer **Copier le rapport** et coller le texte dans le journal ou la PR.
3. Recommencer avec **Toute la commune** (39 000 bâtiments) pour voir la marge.

Options d'adresse : `?jeu=commune`, `?dpr=1` (écran Retina en densité 1), `?calage` (vue de calage), `?mesure` (lance la mesure au chargement), `?ensemble` (ouvre sur toute la ville).

## Ce qui est dans l'essai

| Partie               | Comment                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Caméra               | Orthographique, tournée à 45°, inclinée de 30°, jamais tournée. Les hauteurs sont écrasées de 0,9145 pour retrouver l'échelle verticale 1,12 des SVG. Le repère des SVG est un miroir d'un repère 3D habituel : le groupe « monde » échange x et y (`projection.ts`)                                                                                                                                                                                                                                                                                                                                                                                      |
| Bâtiments ordinaires | 14 160 volumes extrudés depuis les emprises OpenStreetMap, à tous les zooms. Aplats, sans dégradé : chaque face prend la couleur que lui donnerait `iso.py` (même formule de lumière, jour et nuit). Seuls les murs tournés vers la caméra sont construits                                                                                                                                                                                                                                                                                                                                                                                                |
| Toits                | À pans, pente des génériques (0,32), calculés une fois hors ligne par squelette droit (`outils/toits.ts`, fichiers `*-toits.bin`) ; au-delà de 4,2 m du bord, terrasse. Cheminée près du faîtage des maisons. Rangs de tuiles et égout à l'encre au zoom                                                                                                                                                                                                                                                                                                                                                                                                  |
| Ombres portées       | Même direction et même teinte que `iso.py` (décalage 0,26 × hauteur, 16 %), une seule fois par pixel (pochoir), absentes la nuit                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Façades au zoom      | Dessinées par le shader dès qu'un étage fait 5 à 10 px : travées, fenêtres encadrées, volets à lames, appuis, cordons, corniche et génoise, balcons en fer au premier, rez-de-chaussée en vitrine avec store rayé ou en porte. Teintes d'enduit et de volets des 30 génériques (`manifest.json`). Arêtes à l'encre                                                                                                                                                                                                                                                                                                                                        |
| Étages qui poussent  | Un étage de plus = le volume monte de 3 m, toit compris, et la façade se répète. Animé en 0,8 s. Clic sur un bâtiment, ou bouton « +1 étage à 300 bâtiments »                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Repères              | Les 10 SVG de withRen en sprites, ancrés au centre de leur emprise, chargés en premier ; les volumes OSM sous leur emprise sont retirés                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Sols                 | Parcs, bois, broussailles, zones humides, champs, vignes, jardins familiaux, vergers, terrains de sport, pistes, places (`land_use` et `land` d'Overture), les petites surfaces par-dessus les grandes. Au zoom, un motif orienté comme le plus long côté : touffes, rangs de vigne, parcelles, roseaux, sillons, bandes de tonte, dalles ; de loin, sa teinte moyenne. Lignes blanches sur les terrains presque rectangulaires                                                                                                                                                                                                                           |
| Cimetières et bois   | OpenStreetMap ne donne que leur contour : `terrains.ts` les meuble, toujours de la même façon. Cimetières : carrés de tombes (dalle et stèle ou croix) et de chapelles funéraires entre des allées, chemins OSM laissés libres, mur d'enceinte ouvert aux entrées, cyprès le long des allées, lumignons allumés la nuit. Bois, broussailles et vergers : pins parasols, oliviers et cyprès des dessins de withRen                                                                                                                                                                                                                                         |
| Décor                | Platanes (saison selon l'émotion du quartier), lampadaires, arbres des parcs, passants, mobilier, objets incongrus : sprites regroupés par dessin (un appel de dessin par dessin), visibles à partir d'un certain zoom                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Quartiers            | 14 quartiers d'essai autour des repères (le vrai découpage reste à faire). Jour, crépuscule ou nuit selon la moyenne de `valence` des 20 derniers messages (seuils de `ville-vivante.md`, aucun message = jour), émotion dominante sur les toits et le sol, fenêtres allumées selon le nombre de messages. La limite entre deux quartiers est fondue sur 320 m, aux bâtiments comme au sol                                                                                                                                                                                                                                                                |
| Balades              | Une seule chaîne : chaque balade part de la fin de la précédente et passe par les rues (graphe des rues OSM, A*). 1 à 4 étapes selon `energie`, zigzag selon `tension` (dans la largeur de la rue), objet incongru selon `absurdite` (jamais à la cathédrale ni au cimetière). Tracé dessiné par Three.js : couleur et motif de l'émotion (`palette.md`), liseré encre de jour et au crépuscule, couleur de nuit la nuit, halo et épingles pour la plus récente ; caché par un bâtiment ou un arbre, il reste visible à 30 %. Les 24 dernières sont nettes ; toutes colorent les rues traversées (émotion du dernier passage, plus vive à chaque passage) |
| Rendu à la demande   | Rien n'est recalculé quand rien ne bouge (« Au repos » dans les mesures) : utile sur portable et pour une page ouverte longtemps                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Interface            | Identité de la bible : Bricolage Grotesque pour les titres, Atkinson Hyperlegible Next pour le reste, boutons de 48 px, zoom en trois boutons, focus visible, l'émotion toujours écrite à côté de sa couleur. Version téléphone                                                                                                                                                                                                                                                                                                                                                                                                                           |

## Résultats vérifiés (07/12, dans le cloud de Claude, sans carte graphique)

| Mesure                          | Résultat                                                                                                                                                                                     |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Calage caméra / formule des SVG | **0,000 px d'écart** sur six points au sol et en hauteur ; la vue « Vérifier le calage » superpose les maisons R+2 et R+3 de withRen à leurs volumes : murs, angles et corniche tombent pile |
| Première image de la ville      | 1,1 s après l'ouverture, dont 0,7 s pour construire volumes, toits et ombres (C01 demande moins de 2 s)                                                                                      |
| Tout chargé                     | 2,8 s : repères en 1,1 s, puis le décor. La nuit des dessins n'est rastérisée qu'au premier quartier qui s'assombrit                                                                         |
| Volume de la scène              | 332 000 triangles de bâtiments (dessinés deux fois avec les ombres), 39 000 de sol, 68 000 pour 4 564 tombes et chapelles, 40 000 sprites ; 57 appels de dessin au zoom du centre            |
| Poids                           | Emprises et toits 2,5 Mo (secteur), 8,1 Mo (commune) ; SVG 0,65 Mo au départ                                                                                                                 |
| Repères                         | Cathédrale, écluses de Fonseranes, hôtel de ville, Pont-Vieux, allées Paul-Riquet vus en capture, de jour et de nuit                                                                         |

**Pas vérifié : les images par seconde sur une vraie carte graphique.** La machine de Claude dessine sans carte graphique (SwiftShader) : 3 i/s n'y veut rien dire. Il faut la mesure sur le M1 de withRen, sur le PC Windows de MaxX-J, et si possible sur la machine de l'oral.

## Les données

`outils/extraire_overture.py` lit les fichiers publics d'Overture Maps (release 2026-11-18.0) par requêtes partielles et ne garde que les bâtiments venus d'OpenStreetMap : © les contributeurs OpenStreetMap, licence ODbL. Le secteur reprend celui des esquisses, élargi aux écluses de Fonseranes : 14 169 bâtiments (les esquisses en comptaient 11 725 : le cadre exact de ce compte n'a pas été retrouvé). Le nombre d'étages n'est connu que pour 6 % des bâtiments ; pour les autres, il est tiré de façon stable selon la surface et la distance au vieux centre. Les cours intérieures sont bouchées. Les sols viennent de `base/land_use` et `base/land` (bois, broussailles, zones humides) ; les surfaces de plus de 5 km² (parc naturel, péninsule) sont écartées.

```bash
pip install pyarrow shapely requests
python3 web/essai-ville/outils/extraire_overture.py web/public/essai-ville/donnees
```

## Retouches à l'œil, à valider

- **Crépuscule** : « les versions jour et nuit superposées » (`ville-vivante.md`), à 45 % de nuit, avec un voile de #8A5672 à 12 % au lieu des 38 % de `palette.md`. À 38 % sur toute la ville, le mauve écrasait tout.
- **Émotion au sol** : surtout dans les rues, à peine sur le papier, moitié moins la nuit (sinon le sol vire au violet).
- Réglages dans `couleurs.ts` (`CREP_NUIT`, `CREP_VOILE`, `FONDU_QUARTIER`).

## Limites connues

- Les repères sont posés droits dans la grille iso : les vraies écluses de Fonseranes et les allées sont orientées autrement que leur dessin.
- Les sprites de repères sont dans un plan vertical : un volume OSM très proche peut couper le bas du dessin.
- Le décor est tiré au hasard sur les trottoirs ; il peut tomber dans une cour.
- Le tracé s'arrête dans la rue devant le bâtiment visité, pas à sa porte.
- Les tombes sont inventées : rangées selon le plus long côté du cimetière, pas selon le vrai plan des carrés. Le repère du Cimetière Vieux garde son propre dessin au milieu.
- L'essai est en TypeScript sans React : c'est une page de test, pas l'application.

Pour refaire les toits après une nouvelle extraction : `npx tsx web/essai-ville/outils/toits.ts web/public/essai-ville/donnees/secteur.bin` (20 s ; la commune, environ 1 min).

## Proposition de texte pour C01 (à décider à deux)

> **C01 · Fond de ville en 2,5D, en volumes, et premier tracé.** Volumes extrudés depuis les emprises OpenStreetMap, avec toits à pans, caméra orthographique calée sur la projection des SVG, repères en sprites, premier tracé par les rues.
> **Terminée quand :** la ville s'affiche en moins de 2 s, mention OpenStreetMap visible, au moins 30 images par seconde sur les PC de MaxX-J et de withRen.

Phrase possible pour l'oral : « Même vue iso, même DA : on remplace les images pré-dessinées par des volumes calculés, parce que la ville change à chaque message. »
