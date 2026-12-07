# Essai : la ville en Three.js, caméra fixe

**Prototype du 07/12/2026, pas la version finale.** Il sert à décider si le rendu C passe en volumes Three.js. Rien n'est décidé : C01 (« fond de ville en image ») reste telle quelle tant que MaxX-J et withRen n'ont pas choisi ensemble.

## Lancer l'essai

Sur le Mac M1 comme sur le PC Windows, depuis la racine du dépôt :

```bash
npm install
npm run ville
```

La page `essai-ville.html` s'ouvre dans le navigateur. Ensuite :

1. Cliquer **Mesurer (20 s)** sans toucher à rien. La page joue quatre phases (vue d'ensemble, déplacement, zoom, zoom avec 2 messages par seconde).
2. Cliquer **Copier le rapport** et coller le texte dans le journal ou la PR.
3. Recommencer avec **Toute la commune** (39 000 bâtiments) pour voir la marge.

Options d'adresse : `?jeu=commune`, `?dpr=1` (écran Retina en densité 1), `?calage` (vue de calage), `?mesure` (lance la mesure au chargement).

## Ce qui est dans l'essai

| Partie | Comment |
| --- | --- |
| Caméra | Orthographique, tournée à 45°, inclinée de 30°, jamais tournée. Les hauteurs sont écrasées de 0,9145 pour retrouver l'échelle verticale 1,12 des SVG. Le repère des SVG est un miroir d'un repère 3D habituel : le groupe « monde » échange x et y (`projection.ts`) |
| Bâtiments ordinaires | 14 161 volumes extrudés depuis les emprises OpenStreetMap, à tous les zooms. Aplats, sans dégradé : chaque face prend la couleur que lui donnerait `iso.py` (même formule de lumière, jour et nuit) |
| Façades au zoom | Dessinées par le shader sur les murs : travées, fenêtres, volets, rez-de-chaussée, corniche, avec les teintes d'enduit et de volets des 30 génériques (`manifest.json`). Elles apparaissent entre les zooms 0,28 et 0,6 |
| Étages qui poussent | Un étage de plus = le volume monte de 3 m et la façade se répète. Animé en 0,8 s. Clic sur un bâtiment, ou bouton « +1 étage à 300 bâtiments » |
| Repères | Les 10 SVG de withRen en sprites, ancrés au centre de leur emprise ; les volumes OSM sous leur emprise sont retirés |
| Décor | Platanes (saison selon l'émotion du quartier), arbres des parcs, passants, mobilier, objets incongrus : sprites SVG regroupés par dessin (un appel de dessin par dessin) |
| Quartiers | 14 quartiers d'essai autour des repères (le vrai découpage reste à faire). Jour, crépuscule ou nuit selon la moyenne de `valence` des 20 derniers messages (seuils de `ville-vivante.md`), émotion dominante sur les toits et le sol, fenêtres allumées selon le nombre de messages |
| Balades | Couche SVG posée sur le canevas, recalculée à chaque image par la formule des SVG. Les tracés sont en lignes droites : le passage par les rues n'est pas dans l'essai |

## Résultats vérifiés (07/12, dans le cloud de Claude)

| Mesure | Résultat |
| --- | --- |
| Calage caméra / formule des SVG | **0,000 px d'écart** sur six points au sol et en hauteur ; la vue « Vérifier le calage » superpose les maisons R+2 et R+3 de withRen à leurs volumes : murs, angles et corniche tombent pile |
| Première image de la ville (volumes) | 0,27 s après l'ouverture (C01 demande moins de 2 s) |
| Tout chargé (avec les 117 SVG rastérisés) | 3,7 s, dont 3 s de rastérisation des SVG sur un processeur sans carte graphique |
| Volume de la scène | 135 000 triangles de bâtiments, 24 000 de sol, 32 000 sprites ; 12 appels de dessin de loin, 53 au zoom |
| Poids | Emprises 0,9 Mo (secteur), 3,4 Mo (commune) ; SVG 1,5 Mo |

**Pas vérifié : les images par seconde sur une vraie carte graphique.** La machine de Claude dessine sans carte graphique (SwiftShader) : 6 i/s n'y veut rien dire. Il faut la mesure sur le M1 de withRen, sur le PC Windows de MaxX-J, et si possible sur la machine de l'oral.

## Les données

`outils/extraire_overture.py` lit les fichiers publics d'Overture Maps (release 2026-11-18.0) par requêtes partielles et ne garde que les bâtiments venus d'OpenStreetMap : © les contributeurs OpenStreetMap, licence ODbL. Le secteur reprend celui des esquisses, élargi aux écluses de Fonseranes : 14 169 bâtiments (les esquisses en comptaient 11 725 : le cadre exact de ce compte n'a pas été retrouvé). Le nombre d'étages n'est connu que pour 6 % des bâtiments ; pour les autres, il est tiré de façon stable selon la surface et la distance au vieux centre. Les cours intérieures sont bouchées.

```bash
pip install pyarrow shapely requests
python3 web/essai-ville/outils/extraire_overture.py web/public/essai-ville/donnees
```

## Limites connues

- Toits plats : les toits à pans des génériques ne sont pas modélisés.
- Les sprites de repères sont posés dans un plan vertical : un volume OSM très proche peut couper le bas du dessin.
- Le décor est tiré au hasard sur les trottoirs ; il peut tomber dans une cour.
- L'essai est en TypeScript sans React : c'est une page de test, pas l'application.

## Proposition de texte pour C01 (à décider à deux)

> **C01 · Fond de ville en 2,5D, en volumes, et premier tracé.** Volumes extrudés depuis les emprises OpenStreetMap, caméra orthographique calée sur la projection des SVG, repères en sprites, premier tracé en SVG par-dessus.
> **Terminée quand :** la ville s'affiche en moins de 2 s, mention OpenStreetMap visible, au moins 30 images par seconde sur les PC de MaxX-J et de withRen.

Phrase possible pour l'oral : « Même vue iso, même DA : on remplace les images pré-dessinées par des volumes calculés, parce que la ville change à chaque message. »
