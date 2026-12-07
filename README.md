# Une chaîne, trois regards

> Une blockchain de messages, lus par une IA, qui génère une œuvre d'art.

Projet de BUT MMI 3, parcours développement web (SAÉ 5D.01), IUT de Béziers, 2026-2027.

**Statut : production (S50).** Le nœud `noeud-b` et l'API de l'application sont dans `src/`.

## Le concept

```mermaid
flowchart LR
    M[Messages] --> B[Blockchain<br/>3 nœuds]
    B --> I[IA<br/>OpenRouter]
    I --> V[Valeurs]
    V --> O[Œuvre générative]
```

Ce schéma présente le principe général. L’IA est hors chaîne dans la spec v1.0 : chaque binôme lit les messages et garde ses propres valeurs.

Trois binômes partagent une seule chaîne, avec un nœud chacun. Chaque binôme en tire sa propre œuvre. Ce dépôt est celui de **notre binôme**. Il accueille aussi la spec commune aux six.

## Lancer le nœud

Il faut Node.js 22 ou plus. Détails et variables : [dossier de binôme, partie 11](docs/dossier-binome/README.md).

```sh
npm install
cp .env.example .env   # Windows : copy .env.example .env, puis remplir NODE_SEED
npm run keygen         # nouvelle graine et clé publique à envoyer aux six
npm test               # vecteurs et cas de la spec
npm run build:web      # construit la page d'écriture (web/), servie ensuite sur PORT_APP
npm run dev            # nœud sur 8080 et API de l'application sur PORT_APP
```

| Dossier | Contenu |
| --- | --- |
| `src/commun/` | Textes canoniques, SHA-256, Ed25519, règles du contenu, bloc zéro et clés des deux chaînes |
| `src/noeud/` | Validation, base SQLite, cinq routes `/api/v1`, choix de chaîne et rattrapage |
| `src/application/` | API de l'application : filtre de la charte, limite par visiteur, suivi d'un message |
| `web/` | Page d'écriture (React et Vite) ; `npm run dev:web` pour la développer |
| `infra/` | `chaine-essai.json`, `chaine-reelle.json` (à remplir), listes du filtre |
| `tests/` | Vitest : vecteurs et cas de la spec |

## Documentation

| Document | Portée | Échéance | État |
|---|---|---|---|
| [Spec commune](docs/spec-commune/README.md) | Les six | 26/11, 12h30 | v1.0 validée |
| [Dossier de binôme](docs/dossier-binome/README.md) | Binôme | 27/11, 17h | Brouillon v0.6 |
| [Charte éditoriale](docs/charte-editoriale/README.md) | Binôme | 27/11, 17h | Brouillon v0.7 |
| [Bible DA](docs/bible-da/README.md) | Binôme | 27/11, 17h | Brouillon v0.1 |
| [Backlog et plan](docs/backlog/README.md) | Binôme | 27/11, 17h | v2 proposée |
| [Test des valeurs](docs/test-valeurs/README.md) | Binôme | | Grille validée |
| [Point d’avancement](docs/suivi/point.md) | Binôme | | 23/11 |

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
