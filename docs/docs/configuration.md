---
sidebar_position: 5
---

# Configuration

## `codoc.yaml`

| Champ | Rôle |
|---|---|
| `atlassian.environments.<clé>.baseUrl` / `.spaceKey` / `.defaultParentPageId` | Environnement(s) Confluence cible(s) |
| `drawio.*` | Réglages des diagrammes générés depuis les blocs ` ```mermaid ` (un seul jeu de valeurs, partagé par tous les environnements) |
| `gitlab.baseUrl` / `gitlab.defaultBranch` | Réécrit les liens vers du code en URLs GitLab dans les pages publiées (optionnel) |
| `jira.serverId` / `jira.server` | Rend les liens de tickets Jira sous forme de macro Confluence native (optionnel) |
| `docs[]` | Liste des documents synchronisés : `path`, `env`, `maintainedIn` (`code`, `confluence`, `both` - défaut), `imagesDir` (dossier des images et pièces jointes tirées), `confluence.title` / `parentPageId` / `titlePrefix`, mots-clés de routage… |
| `mergeTool` | Outil de résolution des conflits de `sync` : `vscode`, `kiro`, `idea`, `none` ou commande avec `$BASE $LOCAL $REMOTE $MERGED` (aussi `CODOC_MERGE_TOOL`). Défaut : l'IDE dont le terminal lance codoc |
| `autoUpdate` | `false` désactive la mise à jour automatique de codoc. Défaut : `true` |

`codoc init` génère un `codoc.yaml` commenté avec tous les champs disponibles.

## Mise à jour automatique

Au lancement de chaque commande interactive, codoc vérifie sur npm si une version plus récente est
disponible et, si oui, l'installe automatiquement (`npm install -g codoc-cli@<version>`) avant de
relancer la commande d'origine avec le binaire à jour. Jamais en CI (`CI` défini) ni en sortie
non-interactive (`isTTY` faux).

Pour désactiver complètement cette vérification, ajoute `autoUpdate: false` dans `codoc.yaml`.

## Identifiants - `.env-codoc`

Ne pas committer (ajouté à `.gitignore` par `init`).

Les identifiants peuvent aussi être enregistrés une fois pour tous les projets dans `~/.env-codoc` (dossier utilisateur). Ordre de priorité : variable déjà exportée → `.env-codoc` du projet → `.env` du projet → `~/.env-codoc`. Une ligne vide (`CLÉ=`) ne masque pas la valeur d'un fichier suivant.

| Variable | Usage |
|---|---|
| `CONFLUENCE_<CLÉ>_USERNAME` | Email de compte Atlassian pour l'environnement `<clé>` |
| `CONFLUENCE_<CLÉ>_API_TOKEN` | Token Atlassian pour l'environnement `<clé>` |

Toujours préfixées par la clé de l'environnement (`atlassian.environments.<clé>` dans `codoc.yaml`) - même s'il n'y en a qu'un seul, ex. `CONFLUENCE_DEFAULT_USERNAME`. Pas de variable générique partagée entre environnements.

Une variable absente est demandée en console (terminal interactif uniquement), puis proposée à la sauvegarde : dans le `.env-codoc` du projet (avec un avertissement s'il n'est pas dans le `.gitignore`), dans `~/.env-codoc` (tous les projets), ou nulle part. Un `baseUrl` ou `spaceKey` absent de `codoc.yaml` est aussi demandé, mais jamais écrit : codoc affiche le bloc à y ajouter.

## `codoc.lock`

Généré par `sync` / `pull`. **À committer**. Trace les IDs Confluence des pages synchronisées, pour des mises à jour idempotentes.
Pour chaque page (et chaque page d'un dossier), il garde aussi l'état du dernier sync, base du merge 3-way de
`maintainedIn: both` : version Confluence, empreinte du `.md`, et empreinte de chaque diagramme draw.io et média
référencé (`drawioHashes`, `mediaHashes`, `mediaVersions`).
