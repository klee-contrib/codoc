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

  En cas de conflit, le sync se met en pause et l'outil de merge s'ouvre (`mergeTool` dans `codoc.yaml` ou
  `CODOC_MERGE_TOOL` : `vscode`, `kiro`, `idea`, `none` ou commande avec `$BASE $LOCAL $REMOTE $MERGED` ; par défaut
  l'IDE dont le terminal lance codoc — Kiro, VS Code ou IntelliJ —, sinon le premier trouvé dans le PATH, sinon
  résolution manuelle des marqueurs). C'est l'éditeur de merge natif de l'IDE qui s'ouvre (local, Confluence, résultat) ; dans
  Kiro / VS Code, l'extension Codoc Klee propose l'aperçu codoc des deux versions. Valider le merge reprend le sync,
  qui publie. Un `.md` qui contient encore des marqueurs n'est jamais publié.
  Hors terminal interactif (CI), une doc en conflit est ignorée.

En fin de `sync` (ainsi que de `publish` et `pull` quand ils mettent à jour `codoc.lock`), les contextes agent déjà générés (fichiers dédiés présents, ou bloc codoc dans `CLAUDE.md` / `copilot-instructions.md`) sont regénérés pour reporter les URL Confluence de `codoc.lock`. Aucune cible n'est créée.

| Flag | Rôle |
|---|---|
| `--env <clé>` | Ne synchronise que cet environnement Confluence. Défaut : tous |
| `--confirm` / `--no-confirm` | Répond automatiquement aux suppressions de pages et adoptions en conflit de titre (accepte/refuse tout). Non fourni : demande à chaque cas |

### `codoc pull [url]`

Importe une page Confluence existante en local (interactif). L'environnement est déduit du domaine de l'URL fournie (comparé au `baseUrl` de chaque environnement configuré) ; si aucun ne correspond, l'unique environnement configuré est utilisé, sinon la page est recherchée dans tous (prompt si trouvée dans plusieurs).

| Flag | Rôle |
|---|---|
| `--as-folder` / `--no-as-folder` | Si la page a des sous-éléments : importe tout le dossier, ou seulement la page. Non fourni : demande le cas échéant |
| `--keep-existing` / `--no-keep-existing` | Si un import précédent est détecté : le remplace (valeurs existantes comme défauts), ou en crée un séparé. Non fourni : demande le cas échéant |
| `--in-config` / `--no-in-config` | Ajoute (ou met à jour) l'entrée `codoc.yaml`. `--no-in-config` : import ponctuel, sans toucher ni à `codoc.yaml` ni à `codoc.lock`. Non fourni : demande en fin de commande |
| `--local-path <chemin>` | Chemin local du fichier `.md` (page unique) ou dossier de destination (import dossier) |
| `--title <titre>` | Titre de la page Confluence (page unique). Défaut : config existante, sinon le titre Confluence |
| `--maintained-in <both\|code\|confluence>` | `both` → modifiable des deux côtés ; `code` → le `.md` local fait foi ; `confluence` → la page fait foi. Défaut : `both` |
| `--images-dir <chemin>` | Dossier local pour les images (`""` pour désactiver). Défaut : `doc/img` |

### `codoc publish <chemin>`

Publie un `.md` local vers Confluence (interactif). La page est en pleine largeur, sauf marqueur `<!-- page-width: fixed -->` sous le H1 (écrit par le pull quand la page Confluence a une autre largeur). L'environnement est déduit du domaine de l'URL passée à `--parent-page` ; sans parent, ou si le domaine ne correspond à aucun environnement configuré, un choix est demandé (silencieux s'il n'y en a qu'un).

| Flag | Rôle |
|---|---|
| `--in-config` / `--no-in-config` | Ajoute (ou met à jour) l'entrée `codoc.yaml`. `--no-in-config` : publication ponctuelle, sans toucher ni à `codoc.yaml` ni à `codoc.lock`. Non fourni : demande en fin de commande |
| `--keep-existing` / `--no-keep-existing` | Si une entrée `codoc.yaml` existe déjà pour ce chemin : la met à jour en place (valeurs existantes comme défauts), ou en crée une séparée. Non fourni : demande le cas échéant |
| `--parent-page <url>` | URL de la page Confluence parente cible (`""` pour aucun parent). Défaut : celle de la config existante, sinon prompt |
| `--title <titre>` | Titre de la page Confluence (fichier unique), utilisé si le .md n'a pas de `# Titre` en tête (sinon c'est ce H1 qui fait le titre) |
| `--prefix <préfixe>` | Préfixe ajouté devant le titre (fichier unique) ou devant celui de chaque page générée (dossier). Défaut : config existante, sinon aucun (prompt, vide accepté) |
| `--maintained-in <both\|code\|confluence>` | Source de vérité enregistrée pour les prochains `sync` : `both`, `code` ou `confluence`. Défaut : `both`. N'affecte pas cette publication (toujours un envoi local → Confluence) |

### `codoc tree`

Affiche l'arborescence des documents déployés.

| Flag | Rôle |
|---|---|
| `--env <clé>` | N'affiche que cet environnement Confluence. Défaut : tous |

### `codoc get-url-from <chemin>`

Affiche l'URL Confluence de la page publiée pour une doc locale (fichier `.md` ou dossier), d'après `codoc.lock` - sans appel réseau. Le chemin est relatif au projet ou absolu (`\`, `/**` et `/` final acceptés). Une URL par ligne, préfixée de l'environnement s'il y en a plusieurs ; code de sortie 1 si la doc n'a jamais été publiée. Utilisé par les outils tiers (ex. comutls) pour retrouver la page d'un fichier local.

| Flag | Rôle |
|---|---|
| `--env <clé>` | Ne renvoie que la page de cet environnement. Défaut : tous |
| `--json` | Sortie JSON : `{sourceFile, pages: [{environment, title, confluenceUrl}]}` |

`pull` et `publish` demandent en fin de commande si le document importé/publié doit être ajouté à `codoc.yaml` (par défaut : oui). Répondre non (ou `--no-in-config`) laisse le fichier local et la page Confluence bien réels, mais ni `codoc.yaml` ni `codoc.lock` ne sont modifiés : usage volontairement "utilitaire", hors suivi - un futur `pull`/`publish` sur le même document ne le reconnaîtra pas via son ID (seul un rapprochement par titre peut s'appliquer), exactement comme pour quelqu'un qui n'utilise jamais la config.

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

`pull` et `publish` n'exigent pas de `codoc.yaml` : sans lui (ou si aucun environnement n'y est
déclaré), ils demandent directement l'URL de base Confluence (déduite de l'URL fournie pour `pull`,
ou de `--parent-page` pour `publish`, sinon demandée). Le `spaceKey` est déduit de cette même URL
si elle est au format Confluence Cloud standard (`/spaces/<clé>/pages|folder/...`) ; sinon demandé -
obligatoire pour `publish`, optionnel pour un `pull` isolé (il ne sert alors qu'à l'URL affichée en
fin de commande). Puis les identifiants (mêmes conventions que `.env-codoc` ci-dessous, avec la même
offre de sauvegarde).

En fin de commande, une sauvegarde des identifiants seule ne suffit pas à les rendre réutilisables :
codoc propose donc aussi d'ajouter l'environnement à `codoc.yaml` (le crée si besoin). Sur refus, il
rappelle précisément quoi ajouter à la main - et saute alors la question habituelle d'ajout du
document à `codoc.yaml` (une entrée `docs:` référençant un environnement absent de la config n'aurait
aucun sens).

### Usage en CI

Chaque commande rassemble au démarrage ce dont elle a besoin (identifiants et `codoc.yaml` de chaque environnement, argument), le reste étant résolu au moment où il dépend des données (config existante, sous-pages, environnement ambigu, confirmations de `sync`). Chaque information est résolue dans cet ordre : **flag CLI** (`--xxx`, cf. tableaux ci-dessus) → **variable d'environnement** ou **valeur déjà présente dans `codoc.yaml`** → **prompt console**.

Le prompt n'a lieu que dans un terminal interactif. Hors TTY (CI), une question qui a une valeur par défaut prend cette valeur (ex. `sync` sans `--confirm` refuse suppressions et adoptions, `publish`/`pull` sans `--in-config` ajoutent la doc à `codoc.yaml`) ; sinon la commande échoue d'emblée en listant toutes les valeurs manquantes et où les renseigner.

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
| `drawio.*` | Réglages des diagrammes générés depuis les blocs ` ```mermaid ` (un seul jeu de valeurs, partagé par tous les environnements) |
| `gitlab.baseUrl` / `gitlab.defaultBranch` | Réécrit les liens vers du code en URLs GitLab dans les pages publiées (optionnel) |
| `jira.serverId` / `jira.server` | Rend les liens de tickets Jira sous forme de macro Confluence native (optionnel) |
| `docs[]` | Liste des documents synchronisés : `path`, `env`, `maintainedIn` (`code`, `confluence`, `both` - défaut), `imagesDir` (dossier des images et pièces jointes tirées), `confluence.title` / `parentPageId` / `titlePrefix`, mots-clés de routage… |
| `mergeTool` | Outil de résolution des conflits de `sync` : `vscode`, `kiro`, `idea`, `none` ou commande avec `$BASE $LOCAL $REMOTE $MERGED` (aussi `CODOC_MERGE_TOOL`). Défaut : l'IDE dont le terminal lance codoc |
| `autoUpdate` | `false` désactive la mise à jour automatique de codoc. Défaut : `true` |

`codoc init` génère un `codoc.yaml` commenté avec tous les champs disponibles.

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
