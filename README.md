# codoc

Synchronisation de documentation Confluence ↔ code : convertit des `.md` locaux en pages Confluence et inversement, dans les deux sens, à partir d'une configuration déclarative.

Outil générique et indépendant : aucune dépendance à un outil ou un environnement particulier.

## Installation

```bash
npm install -g codoc-cli
codoc --version
```

**Prérequis** : Node ≥ 24, dépôt Git valide, permissions r/w.

## Mise à jour automatique

Au lancement de chaque commande interactive, codoc vérifie sur npm si une version plus récente est
disponible et, si oui, l'installe automatiquement (`npm install -g codoc-cli@<version>`) avant de
relancer la commande d'origine avec le binaire à jour. Jamais en CI (`CI` défini) ni en sortie
non-interactive (`isTTY` faux).

Pour désactiver complètement cette vérification, ajoute `autoUpdate: false` dans `codoc.yaml`.

## Commandes

Chaque commande se lance depuis la racine du projet ciblé. Résolution des informations dans l'ordre **flag CLI** → **variable d'environnement ou valeur déjà présente dans `codoc.yaml`** → **prompt console**, ce dernier uniquement dans un terminal interactif (voir [Usage en CI](#usage-en-ci)).

### `codoc init`

Génère la config initiale (`codoc.yaml`, `.env-codoc`, guide de démarrage).

### `codoc agent-context`

Génère le contexte agent IA (basé sur `codoc.yaml`, qui doit déjà exister et être rempli) pour une ou plusieurs cibles.

Le contexte, chargé à chaque échange, reste court : il oriente l'agent vers la doc, le code ou les tickets, et ne donne
que le point d'entrée de chacun. Les index sont dans `.codoc/index/`, hors des dossiers de doc : `doc.md` (une ligne
par doc et par surcharge, avec sujets et URL Confluence) et `jira/` (un index par projet importé). L'agent ne lit un
index que s'il choisit cette source. L'index de la doc est réécrit par `agent-context`, `sync`, `pull` et `publish` ;
une surcharge `keywordOverrides` dont le chemin n'existe pas est ignorée et signalée.

| Cible | Fichier | Écriture |
|---|---|---|
| `copilot` — Copilot instructions (Copilot Chat / agent de code GitHub) | `.github/copilot-instructions.md` | bloc balisé dans un fichier potentiellement partagé |
| `agent` — VSCode agent (fichier dédié VS Code / Copilot) | `.github/agents/codoc-agent.md` | fichier dédié, remplacé intégralement |
| `claude` — Claude (contexte projet pour Claude Code) | `CLAUDE.md` | bloc balisé dans un fichier potentiellement partagé |
| `kiro` — Kiro (steering file pour l'IDE Kiro) | `.kiro/steering/codoc.md` | fichier dédié, remplacé intégralement |

| Flag | Rôle |
|---|---|
| `--target <clé>` | Cible(s) à générer, répétable (`--target a --target b`) et/ou séparées par des virgules (`--target a,b`). Sans ce flag : sélection interactive |

Contrairement aux autres commandes (flag → `codoc.yaml` → prompt, cf. [Usage en CI](#usage-en-ci)), `agent-context` n'a pas de valeur de repli dans `codoc.yaml` : c'est `--target`, ou l'invite interactive - jamais une détection de ce qui existe déjà sur le disque. La génération écrase toujours le fichier existant de la cible choisie. En CI, `--target` est donc requis (sans lui, la commande échoue en le signalant).

### `codoc sync`

Synchronise chaque doc dans les deux sens selon son `maintainedIn` :

- `code` : le `.md` local fait foi, la page Confluence est publiée / mise à jour ;
- `confluence` : la page fait foi, le `.md` local est régénéré ;
- `both` (défaut quand `maintainedIn` est absent) : les modifications locales et Confluence depuis le dernier
  sync (version Confluence et empreinte du `.md` mémorisées dans `codoc.lock`) sont reprises. Si les deux côtés
  ont bougé, merge 3-way (base : la version Confluence du dernier sync) puis publication d'une seule version
  fusionnée. Images, vidéos, pièces jointes et diagrammes draw.io suivent la même règle (empreinte de chaque
  fichier dans `codoc.lock`) : modifiés d'un seul côté, ils sont repris automatiquement ; modifiés des deux côtés,
  le conflit est porté par la page. La version Confluence est écrite à côté du fichier local
  (`img/flux.png` → `img/flux.confluence.png`) et la ligne du `.md` qui l'affiche est entourée de marqueurs
  `<<<<<<< local` / `=======` / `>>>>>>> confluence`. Garder la ligne Confluence remplace le fichier local, garder
  les deux conserve les deux fichiers, garder la ligne locale supprime la copie.

  Le sync analyse d'abord toutes les docs (conversion à blanc, questions posées une seule fois) sans rien modifier ; s'il y a des conflits, l'outil de merge s'ouvre pour toutes les docs en conflit à la fois (fichiers de travail dans `.codoc/merge-conflicts/<doc>/`) (`mergeTool` dans `codoc.yaml` ou
  `CODOC_MERGE_TOOL` : `vscode`, `kiro`, `idea`, `none` ou commande avec `$BASE $LOCAL $REMOTE $MERGED` ; par défaut
  l'IDE dont le terminal lance codoc — Kiro, VS Code ou IntelliJ —, sinon le premier trouvé dans le PATH, sinon
  résolution manuelle des marqueurs). C'est l'éditeur de merge natif de l'IDE qui s'ouvre (local, Confluence, résultat) ; dans
  Kiro / VS Code, l'extension Codoc Klee propose l'aperçu codoc des deux versions. Valider tous les merges reprend le sync (abandonner ne modifie rien),
  qui publie. Un `.md` qui contient encore des marqueurs n'est jamais publié.
  Hors terminal interactif (CI), une doc en conflit est ignorée.

Une fois les docs synchronisées, `sync` importe les tickets Jira déclarés dans `jira.issues` (comme
[`codoc jira pull`](#codoc-jira-pull)). Désactivé par défaut avec `--env` ; un échec de l'import Jira est signalé
sans annuler le sync (code de sortie 1).

En fin de `sync` (ainsi que de `publish` et `pull` quand ils mettent à jour `codoc.lock`), les contextes agent déjà générés (fichiers dédiés présents, ou bloc codoc dans `CLAUDE.md` / `copilot-instructions.md`) sont regénérés pour reporter les URL Confluence de `codoc.lock`. Aucune cible n'est créée.

| Flag | Rôle |
|---|---|
| `--env <clé>` | Ne synchronise que cet environnement Confluence. Défaut : tous |
| `--confirm` / `--no-confirm` | Répond automatiquement aux suppressions de pages et adoptions en conflit de titre (accepte/refuse tout), ainsi qu'aux suppressions de tickets Jira sortis de leur requête. Non fourni : demande à chaque cas |
| `--jira` / `--no-jira` | Importe (ou non) les tickets Jira de `jira.issues` après les docs. Défaut : oui, sauf avec `--env` |

### `codoc jira pull`

Importe les tickets Jira Cloud des lots `jira.issues` de `codoc.yaml` : chaque lot est une requête JQL, chaque
ticket trouvé devient `<path>/<PROJET>/<CLÉ>.md`, ses pièces jointes `<path>/<PROJET>/attachments/<CLÉ>/`. Import
**à sens unique** : Jira fait foi, une modification locale est écrasée au prochain import.

Le `.md` commence par un front matter `jira:` (clé, URL, type, statut, priorité, assigné, rapporteur, parent,
sprints, étiquettes, composants, versions, dates, champs personnalisés de `jira.fields`), puis la description,
les sous-tâches, les liens entre tickets et liens externes, les pièces jointes et les commentaires (convertis
depuis le format ADF de Jira). Les commentaires à visibilité restreinte ne sont pas importés.

Incrémental : seuls les tickets modifiés dans Jira depuis le dernier import (date `updated`, mémorisée dans
`codoc.lock`) sont relus et réécrits. Un ticket sorti de sa requête est supprimé avec ses pièces jointes (après
confirmation).

| Flag | Rôle |
|---|---|
| `-e`, `--entry <id>` | N'importe que ce lot (son `codocId` ou son `path`). Défaut : tous |
| `--full` | Régénère tous les tickets, même inchangés |
| `--dry-run` | Affiche les tickets à écrire et à supprimer, sans rien écrire |
| `-f`, `--confirm` / `--no-confirm` | Supprime (ou garde) sans demander les tickets sortis de leur requête. Non fourni : demande |

Pas d'index des tickets : chaque ticket porte statut, sprints, assigné, parent et versions dans son front matter
`jira:`, qu'un agent cherche par grep. Les contextes agent (`codoc agent-context`) donnent le dossier des tickets et
ces consignes.

Pour alléger la lecture par un agent, les commits
liés sont regroupés en une commande `git log --all --grep=<CLÉ>`, les mentions s'écrivent `@Nom` et les longs blocs de
code des commentaires sont tronqués avec un lien vers Jira.

### `codoc pull [url]`

Importe une page Confluence existante en local (interactif). L'environnement est déduit du domaine de l'URL passée à `--parent-page` ; sans parent, un choix est demandé parmi les environnements configurés (silencieux s'il n'y en a qu'un). Domaine absent de `codoc.yaml` : voir [`pull`/`publish` hors scope de projet](#pullpublish-hors-scope-de-projet).

| Flag (optionnels) | Rôle |
|---|---|
| `--as-folder` / `--no-as-folder` | Si la page a des sous-éléments : importe tout le dossier, ou seulement la page. Non fourni : demande le cas échéant |
| `--keep-existing` / `--no-keep-existing` | Si un import précédent est détecté : le remplace (valeurs existantes comme défauts), ou en crée un séparé. Non fourni : demande le cas échéant |
| `--in-config` / `--no-in-config` | Ajoute (ou met à jour) l'entrée `codoc.yaml`. `--no-in-config` : import ponctuel, sans toucher ni à `codoc.yaml` ni à `codoc.lock`. Non fourni : demande en fin de commande. Ignoré si l'environnement est absent de `codoc.yaml` et non ajouté  |
| `--local-path <chemin>` | Chemin local du fichier `.md` (page unique) ou dossier de destination (import dossier) |
| `--title <titre>` | Titre de la page Confluence (page unique). Défaut : config existante, sinon le titre Confluence |
| `--maintained-in <both\|code\|confluence>` | `both` → modifiable des deux côtés ; `code` → le `.md` local fait foi ; `confluence` → la page fait foi. Défaut : `both` |
| `--images-dir <chemin>` | Dossier local pour les images (`""` pour désactiver). Défaut : `doc/img` |

### `codoc publish <chemin>`

Publie un `.md` local vers Confluence (interactif). L'environnement est déduit du domaine de l'URL passée à `--parent-page` ; sans parent, un choix est demandé parmi les environnements configurés (silencieux s'il n'y en a qu'un). Domaine absent de `codoc.yaml` : voir [`pull`/`publish` hors scope de projet](#pullpublish-hors-scope-de-projet).

| Flag (optionnels) | Rôle |
|---|---|
| `--in-config` / `--no-in-config` | Ajoute (ou met à jour) l'entrée `codoc.yaml`. `--no-in-config` : publication ponctuelle, sans toucher ni à `codoc.yaml` ni à `codoc.lock`. Non fourni : demande en fin de commande. Ignoré si l'environnement est absent de `codoc.yaml` et non ajouté |
| `--keep-existing` / `--no-keep-existing` | Si une entrée `codoc.yaml` existe déjà pour ce chemin : la met à jour en place (valeurs existantes comme défauts), ou en crée une séparée. Non fourni : demande le cas échéant |
| `--parent-page <url>` | URL de la page Confluence parente cible (`""` pour aucun parent). Défaut : celle de la config existante, sinon prompt |
| `--title <titre>` | Titre de la page Confluence (fichier unique), utilisé si le .md n'a pas de `# Titre` en tête (sinon c'est ce H1 qui fait le titre) |
| `--prefix <préfixe>` | Préfixe ajouté devant le titre (fichier unique) ou devant celui de chaque page générée (dossier). Défaut : config existante, sinon aucun (prompt, vide accepté) |
| `--maintained-in <both\|code\|confluence>` | Source de vérité enregistrée pour les prochains `sync` : `both`, `code` ou `confluence`. Défaut : `both`. N'affecte pas cette publication (toujours un envoi local → Confluence) |

### `codoc migrate`

Après une montée de version de codoc qui change le format produit par `pull`, remet les `.md` suivis par `codoc.lock` au format courant : en local, sans appel à Confluence, mise en page publiée inchangée. Un `.md` non modifié depuis le dernier sync le reste, un `.md` modifié le reste aussi : le sync suivant ne signale pas de conflit de pure forme. Fins de ligne conservées ; relancer ne change rien. `sync`, `pull` et `publish` avertissent tant qu'elle n'a pas été lancée. Committez ensuite les `.md` et `codoc.lock`.

### `codoc tree`

Affiche l'arborescence des documents déployés du `codoc.yaml`.

| Flag | Rôle |
|---|---|
| `--env <clé>` | N'affiche que cet environnement Confluence. Défaut : tous |

### `codoc get-url-from <chemin>`

Affiche l'URL Confluence de la page publiée pour une doc locale (fichier `.md` ou dossier), d'après `codoc.lock` - sans appel réseau. Le chemin est relatif au projet ou absolu (`\`, `/**` et `/` final acceptés). Une URL par ligne, préfixée de l'environnement s'il y en a plusieurs ; code de sortie 1 si la doc n'a jamais été publiée. Utilisé par les outils tiers pour retrouver la page d'un fichier local.

| Flag | Rôle |
|---|---|
| `--env <clé>` | Ne renvoie que la page de cet environnement. Défaut : tous |
| `--json` | Sortie JSON : `{sourceFile, pages: [{environment, title, confluenceUrl}]}` |

### `codoc audit-conversion [url]`

Mesure la fidélité de la conversion Confluence ↔ markdown, sans rien modifier : chaque page est tirée en `.md` (comme `pull`) puis reconvertie (comme `publish`) en mémoire, et le Storage Format obtenu est comparé à l'original. Permet de savoir, avant de passer une page née dans Confluence en `maintainedIn: both`, ce qu'un aller-retour lui ferait perdre (macros non gérées, attributs, mentions, texte).

Sans URL : toutes les pages suivies dans `codoc.lock` (avec leur réglage `codoc.yaml`). Avec une URL de page ou de dossier : les pages ciblées, suivies ou non.

Une ligne par page en console (✅ identique, ⚠️ mise en forme modifiée, ❌ texte modifié, avec le % de blocs conservés), puis la synthèse des pertes les plus fréquentes. Le rapport détaillé (markdown) liste par page les fonctionnalités perdues/ajoutées et les blocs modifiés en diff (`[-perdu-]` / `{+ajouté+}`). Les identifiants techniques (`ac:macro-id`, `local-id`…) et les différences d'espacement sans effet visible sont ignorés. Le sommaire (macro `toc`) est compté à part, hors score.

L'audit vérifie aussi la stabilité du markdown : la page republiée est re-tirée en `.md` et comparée au premier pull. Une page « instable » changerait de `.md` à chaque cycle pull → publish → pull (faux conflits en `maintainedIn: both`) ; le rapport montre la première ligne qui diffère.

| Flag | Rôle |
|---|---|
| `--env <clé>` | Environnement Confluence. Défaut : déduit de l'URL, ou tous ceux du lock |
| `-r`, `--recursive` | Avec une URL de page : audite aussi ses sous-pages |
| `--images-dir <dossier>` | Dossier d'images supposé pour les pages hors `codoc.yaml`, comme `pull --images-dir` (`""` : aucun, les draw.io restent des macros). Défaut : `doc/img` |
| `-o`, `--output <fichier>` | Rapport détaillé. Défaut : `codoc-audit.md` |

### `pull`/`publish` hors scope de projet

Quand le domaine de l'URL (page pour `pull`, `--parent-page` pour `publish`) ne correspond à aucun
environnement de `codoc.yaml`, codoc le signale dès le début de la commande, avant toute saisie
d'identifiants :

- **`codoc.yaml` présent** (avec ou sans environnements) : codoc propose d'y ajouter l'environnement.
  Sur oui, il l'ajoute (`spaceKey` déduit de l'URL ou demandé), puis demande ses identifiants avec
  l'offre de sauvegarde habituelle dans `.env-codoc` ; la commande se poursuit normalement. Sur non,
  la commande est ponctuelle.
- **Pas de `codoc.yaml`** dans le dossier courant : rien n'est configuré, la commande est ponctuelle.

Une commande ponctuelle ne modifie ni `codoc.yaml` ni `codoc.lock` (`--in-config` est ignoré). Ses
identifiants : `CONFLUENCE_<CLÉ>_USERNAME` / `_API_TOKEN` propres au domaine (clé déduite du sous-domaine)
s'ils sont définis ; sinon les identifiants par défaut `CONFLUENCE_USERNAME` / `CONFLUENCE_API_KEY`,
après confirmation (sur non : saisie sans sauvegarde ; hors terminal : utilisés d'office) ; sinon saisie,
avec l'offre de sauvegarde habituelle sous ces noms par défaut. Le `spaceKey` est déduit de
l'URL au format Confluence Cloud standard (`/spaces/<clé>/pages|folder/...`), sinon demandé -
obligatoire pour `publish`, optionnel pour `pull` (il ne sert qu'à l'URL affichée en fin de commande).
Sans `--parent-page` ni environnement déclaré, `publish` demande la page parente, puis l'URL de base
Confluence si elle est laissée vide.

### Usage en CI

Chaque commande rassemble au démarrage ce dont elle a besoin (identifiants et `codoc.yaml` de chaque environnement, argument), le reste étant résolu au moment où il dépend des données (config existante, sous-pages, environnement ambigu, confirmations de `sync`). Chaque information est résolue dans cet ordre : **flag CLI** (`--xxx`, cf. tableaux ci-dessus) → **variable d'environnement** ou **valeur déjà présente dans `codoc.yaml`** → **prompt console**.

Le prompt n'a lieu que dans un terminal interactif. Hors CI, une question qui a une valeur par défaut prend cette valeur (ex. `sync` sans `--confirm` refuse suppressions et adoptions, `publish`/`pull` sans `--in-config` ajoutent la doc à `codoc.yaml`, mais n'y ajoutent pas un environnement inconnu : la commande est alors ponctuelle) ; sinon la commande échoue d'emblée en listant toutes les valeurs manquantes et où les renseigner.


## Syntaxe Markdown des composants

Le Markdown standard (titres, listes, tableaux, liens, images, code) est publié tel quel. Les composants
Confluence ont une syntaxe dédiée, écrite par `pull` et relue par `publish` : la référence complète, avec un
exemple prêt à copier pour chacun, est dans [COMPOSANTS.md](COMPOSANTS.md). Principaux éléments :

| Markdown | Confluence |
|---|---|
| `> [info Titre]`, `> [warning]`, `> [expand Titre]`… | Panneau, bloc dépliable |
| `<!-- layout two_equal -->` … `<!-- column -->` … `<!-- /layout -->` | Colonnes |
| `<!-- toc maxLevel=3 -->` … `<!-- /toc -->` | Sommaire (macro `toc`) ; la liste locale des titres n'est pas publiée |
| `<!-- excerpt:nom -->` … `<!-- /excerpt -->` | Extrait réutilisable (macro `excerpt`) |
| Suffixe `{wide 1800}` sur un panneau, un bloc dépliable, un bloc de code ou un séparateur `---` | Largeur du bloc (`default`, `wide`, `full-width`, en px) |
| `<!-- page-width: fixed -->` sous le H1 | Page en largeur fixe (pleine largeur par défaut) |
| `<!-- page-emoji: 🟢 -->` sous le H1 | Emoji du titre de la page (sans marqueur : inchangé) |
| `<table data-widths="226 532">`, `<td data-bg="#f4f5f7">`, `rowspan`/`colspan` | Tableau (largeurs de colonnes, couleurs de cellules, fusions) |
| `![a](img/a.png "Légende")` | Image avec légende |
| `[@Nom](user:…)`, `📅 2026-12-15`, `data-confluence-status`, `:check_mark:` | Mention, date, statut, émoticône |
| ` ```mermaid `, `.drawio` voisin d'un PNG | Diagramme draw.io |

## Extensions d'éditeur

- **VS Code / Kiro** — extension *Codoc Klee* ([vscode-extension/](vscode-extension/README.md)) : éditeur visuel
  (rendu Confluence, modifiable en place), insertion de composants, mise en forme de la sélection, sommaire tenu
  à jour, aperçu Markdown des composants, aide à la saisie de `codoc.yaml`, aperçu local / Confluence d'un conflit
  de `sync`.
- **IntelliJ** — plugin *Codoc Klee* ([intellij-plugin/](intellij-plugin/README.md)) : le même éditeur visuel, dans
  un onglet « Codoc » à côté de l'éditeur texte des `.md`.

Dans les deux, un ticket importé par `codoc jira pull` s'ouvre dans une **vue Jira** en lecture seule (champs,
description, sous-tâches, liens, pièces jointes, commentaires), avec un bouton pour revenir au Markdown.

Les deux paquets (`.vsix`, `.zip`) sont produits par la CI (artefacts du workflow `ci.yml`).

## Graphiques vivants (eazyBI, Jira)

Un bloc de code JSON typé devient, à la publication, la macro Confluence correspondante : le graphique est affiché **en direct** sur la page, pas figé en image.

| Bloc | Macro publiée | Champs requis | Champs optionnels (défaut) |
|---|---|---|---|
| ` ```eazybi-report ` | `jira-report-gadget` (rapport eazyBI) | `accountId`, `reportId` | `selectedPages` (`[]`), `height` (`450`), `showHeader`, `showBorder` (`true`), `enableExport`, `collapsed`, `disableActions` (`false`) |
| ` ```jira-chart ` | `jirachart` (graphique Jira) | `jql`, `serverId` (lien d'application Confluence → Jira du site) | `chartType` (`createdvsresolved`), `periodName` (`monthly`), `daysprevious` (`180`), `isCumulative`, `showUnresolvedTrend` (`true`), `versionLabel` (`all`), `server` (`System Jira`) |

Pour garder un aperçu lisible **hors Confluence** (dépôt Git, éditeur), placer une image locale juste avant le bloc, précédée de son marqueur : `<!-- eazybi-preview -->` ou `<!-- jira-chart-preview -->`. Cette image est retirée à la publication (jamais le graphique et l'image à la fois) ; une image sans marqueur n'est jamais touchée. Un bloc au JSON invalide ou sans ses champs requis est laissé tel quel.

````md
<!-- jira-chart-preview -->
![STA DEP](img/sta-dep.png)

```jira-chart
{"jql": "type = Bug AND project = DEP", "serverId": "ec6d1637-f9d6-3ae4-9d5e-9dce283383ea"}
```
````

## Configuration - `codoc.yaml`

| Champ | Rôle |
|---|---|
| `atlassian.environments.<clé>.baseUrl` / `.spaceKey` / `.defaultParentPageId` | Environnement(s) Confluence cible(s) |
| `gitlab.baseUrl` / `gitlab.defaultBranch` | Réécrit les liens vers du code en URLs GitLab dans les pages publiées (optionnel) |
| `jira.serverId` / `jira.server` | Rend les liens de tickets Jira sous forme de macro Confluence native (optionnel) |
| `jira.baseUrl` | URL Jira Cloud de l'import des tickets. Défaut : celle de l'unique environnement Atlassian |
| `jira.issues[]` | Lots de tickets importés (`codoc jira pull`, `sync`) : `jql`, `path`, `codocId`, `attachments` (défaut `true`), `maxAttachmentSize` (défaut `10MB`), `compressImages` (WebP, défaut `true`), `imageMaxWidth` (défaut `1920`), `imageQuality` (défaut `80`). Fichiers sensibles (`.keystore`, `.pem`, `.env`…) jamais téléchargés |
| `jira.fields` | Champs personnalisés ajoutés au front matter : nom → id Jira (ex. `storyPoints: customfield_10016`) |
| `docs[]` | Liste des documents synchronisés : `path`, `env`, `maintainedIn` (`code`, `confluence`, `both` - défaut), `imagesDir` (dossier des images et pièces jointes tirées), `confluence.title` / `parentPageId` / `titlePrefix`, mots-clés de routage… |
| `autoUpdate` | `false` désactive la mise à jour automatique de codoc. Défaut : `true` |

`codoc init` génère un `codoc.yaml` commenté avec tous les champs disponibles.

## Identifiants - `.env-codoc`

Ne pas committer (ajouté à `.gitignore` par `init`).

Les identifiants peuvent aussi être enregistrés une fois pour tous les projets dans `~/.env-codoc` (dossier utilisateur). Ordre de priorité : variable déjà exportée → `.env-codoc` du projet → `.env` du projet → `~/.env-codoc`. Une ligne vide (`CLÉ=`) ne masque pas la valeur d'un fichier suivant.

| Variable | Usage |
|---|---|
| `CONFLUENCE_<CLÉ>_USERNAME` | Email de compte Atlassian pour l'environnement `<clé>` |
| `CONFLUENCE_<CLÉ>_API_TOKEN` | Token Atlassian pour l'environnement `<clé>` |
| `JIRA_USERNAME` / `JIRA_API_TOKEN` | Identifiants Jira de `codoc jira pull`. Défaut : ceux de l'environnement Confluence du même domaine (un jeton Atlassian Cloud vaut pour les deux). Jamais demandés en console : `jira pull` échoue en les listant |

Les variables Confluence sont toujours préfixées par la clé de l'environnement (`atlassian.environments.<clé>` dans `codoc.yaml`) - même s'il n'y en a qu'un seul, ex. `CONFLUENCE_DEFAULT_USERNAME`. Pas de variable générique partagée entre environnements.

Une variable absente est demandée en console (terminal interactif uniquement), puis proposée à la sauvegarde : dans le `.env-codoc` du projet (avec un avertissement s'il n'est pas dans le `.gitignore`), dans `~/.env-codoc` (tous les projets), ou nulle part. Un `baseUrl` ou `spaceKey` absent de `codoc.yaml` est aussi demandé, mais jamais écrit : codoc affiche le bloc à y ajouter.

## `codoc.lock`

Généré par `sync` / `pull` / `jira pull`. **À committer**. Trace les IDs Confluence des pages synchronisées, pour des mises à jour idempotentes.
Pour chaque page (et chaque page d'un dossier), il garde aussi l'état du dernier sync, base du merge 3-way de
`maintainedIn: both` : version Confluence, empreinte du `.md`, et empreinte de chaque diagramme draw.io et média
référencé (`drawioHashes`, `mediaHashes`, `mediaVersions`).

Pour les tickets Jira importés (`jiraIssues`, par clé) : lot d'origine, fichier, date `updated` Jira, empreinte du
`.md` et pièces jointes téléchargées.

Il retient aussi la version de codoc du format des `.md` suivis (`codocVersion`). Après une montée de version qui
change ce format, `sync`, `pull` et `publish` avertissent et indiquent la commande à lancer, [`codoc migrate`](#codoc-migrate) :
rien n'est migré d'office (une vieille branche peut rester telle quelle). Un codoc plus ancien que celui qui a écrit
le lock refuse de travailler : mettez-le à jour.
