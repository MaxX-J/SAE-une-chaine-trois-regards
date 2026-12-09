# Une chaîne, trois regards

> Une blockchain de messages, lus par une IA, qui génère une œuvre d'art.

Projet de BUT MMI 3, parcours développement web (SAÉ 5D.01), IUT de Béziers, 2026-2027.

**Statut : production (S50).** Le nœud `noeud-b`, l'API de l'application, la page d'écriture et le worker IA sont codés. Jonction des trois nœuds le 10/12.

## Le concept

```mermaid
flowchart LR
    M[Messages] --> B[Blockchain<br/>3 nœuds]
    B --> I[IA<br/>OpenRouter]
    I --> V[Valeurs]
    V --> O[Œuvre générative]
```

Ce schéma présente le principe général. L’IA est hors chaîne dans la spec commune : chaque binôme lit les messages et garde ses propres valeurs.

Trois binômes partagent une seule chaîne, avec un nœud chacun. Chaque binôme en tire sa propre œuvre. Ce dépôt est celui de **notre binôme**. Il accueille aussi la spec commune aux six.

## Lancer le projet

Il faut Node.js 22 ou plus, et Tailscale pour joindre les deux autres nœuds. Détails : [dossier de binôme, partie 11](docs/dossier-binome/README.md).

**1. Installer et vérifier**

```sh
npm install
npm test               # vecteurs et cas de la spec
npm run build:web      # construit la page d'écriture (web/), servie ensuite par l'application
```

**2. Régler.** Copier `.env.example` en `.env` (Windows : `copy .env.example .env`), puis remplir. `.env` n'est jamais commité.

| Variable | Rôle |
| --- | --- |
| `CHAINE` | `essai` (clés de test de la spec, pour les essais) ou `reelle` (clés réelles, la seule chaîne que lit l'IA) |
| `NODE_SEED` | Graine de test de `noeud-b` (spec, 10.1), pour la chaîne d'essai |
| `NODE_SEED_REELLE` | Vraie graine du nœud, donnée par `npm run keygen`. **Secrète** |
| `OPENROUTER_API_KEY` | Clé OpenRouter du worker IA (chaîne réelle seulement). **Secrète** |
| `PEERS` | Adresses des deux autres nœuds sur Tailscale |

Les autres variables (ports, quota de l'IA) ont une valeur par défaut, expliquée dans `.env.example`.

**3. Lancer**

```sh
npm run noeud          # nœud sur le port 8080, application sur 3000, relancés s'ils s'arrêtent
```

La page d'écriture est alors sur http://127.0.0.1:3000/. Pour développer : `npm run dev` (relance à chaque modification) et `npm run dev:web`.

Sur le PC du nœud (Windows), `infra/demarrage-auto.ps1` lance le nœud à l'ouverture de session ; `-Arreter` l'arrête. Le déroulé de la jonction, commande par commande : [docs/suivi/deroule-10-12.md](docs/suivi/deroule-10-12.md).

**Outils**

| Commande | Usage |
| --- | --- |
| `npm run horloge` | Écart de l'horloge du poste avec une référence et avec chaque pair, au début de chaque séance |
| `npm run cas -- <dossier>` | Rejoue des cas au format commun sur un nœud de test, sans toucher au nœud en marche |
| `npm run chaine-reelle` | Vérifie les trois clés réelles et calcule le bloc zéro réel |
| `npm run essai:local` | Trois nœuds sur un seul PC |
| `npm run ia:faux` | Faux serveur OpenRouter, pour essayer le worker sans quota |
| `npm run keygen` | Nouvelle graine et clé publique |

| Dossier | Contenu |
| --- | --- |
| `src/commun/` | Textes canoniques, SHA-256, Ed25519, règles du contenu, bloc zéro et clés des deux chaînes |
| `src/noeud/` | Validation, base SQLite, cinq routes `/api/v1`, production des blocs, sondage des pairs, choix de chaîne et rattrapage |
| `src/application/` | API de l'application : filtre de la charte, limite par visiteur, suivi d'un message |
| `src/ia/` | Worker IA : lots de 10, prompt `p5`, client OpenRouter, contrôle des valeurs, quota |
| `src/outils/` | Les commandes ci-dessus |
| `web/` | Page d'écriture (React et Vite) |
| `infra/` | Bloc zéro et clés des chaînes d'essai et réelle, listes du filtre, démarrage automatique |
| `tests/` | Vitest : vecteurs et cas de la spec, worker IA contre un faux serveur |

## Documentation

| Document | Portée | Échéance | État |
|---|---|---|---|
| [Spec commune](docs/spec-commune/README.md) | Les six | 26/11, 12h30 | v1.0 ici ; la v1.1 est dans le dépôt commun privé des six |
| [Dossier de binôme](docs/dossier-binome/README.md) | Binôme | 27/11, 17h | 1.0 rendue |
| [Charte éditoriale](docs/charte-editoriale/README.md) | Binôme | 27/11, 17h | 1.0 rendue |
| [Bible DA](docs/bible-da/README.md) | Binôme | 27/11, 17h | 1.0 rendue |
| [Backlog et plan](docs/backlog/README.md) | Binôme | 27/11, 17h | v2.3 rendue |
| [Test des valeurs](docs/test-valeurs/README.md) | Binôme | | Grille validée |
| [Point d’avancement](docs/suivi/point.md) et [journal](docs/suivi/journal/) | Binôme | | Tenus chaque jour |
| [Déroulé de la jonction](docs/suivi/deroule-10-12.md) | Binôme | 10/12 | Prêt |

## Calendrier

| Semaine | Phase | Jalon |
|---|---|---|
| S48, 23 au 27/11 | Conception, sans code | Spec et rendus |
| S50, 7 au 11/12 | Production | 10/12 : jonction des trois nœuds |
| S2, 11 au 15/01 | Finalisation | Soutenance orale |

## Outils imposés

- **Tailscale** : réseau privé entre les nœuds
- **OpenRouter** : modèles d'IA gratuits
- **GitHub** : versionnement

## Équipe

Binôme 2 : Maxens Sevilla ([@MaxX-J](https://github.com/MaxX-J)) et Rahim Tamhaev ([@withRen](https://github.com/withRen))

Règles de travail : [CONTRIBUTING.md](CONTRIBUTING.md).
