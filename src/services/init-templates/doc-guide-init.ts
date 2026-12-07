export function docguideContent(id: string): string {
  return `> **Page d'exemple** - générée par \`codoc init\`. Supprime l'entrée de \`codoc.yaml\` puis relance \`codoc sync\` pour la retirer.

# Guide codoc - ${id}

## Rôle

\`codoc\` synchronise des \`.md\` locaux avec des pages Confluence, dans les deux sens.

Chaque doc déclarée dans \`codoc.yaml\` a une "source de vérité" mentionnée :

| \`maintainedIn\` | Source de vérité | Action de \`sync\` |
|---|---|---|
| \`code\` | Le \`.md\` local | Publie / met à jour la page Confluence |
| \`confluence\` | La page Confluence | Régénère le \`.md\` local |
| \`both\` (défaut si absent) | Les deux | Reprend les modifs des deux côtés depuis le dernier sync (\`codoc.lock\`) ; si les deux ont bougé, merge 3-way puis publie une seule version fusionnée. Conflits de toutes les docs résolus d'abord (outil de merge choisi au premier conflit, mémorisable dans \`~/.env-codoc\` : \`CODOC_MERGE_TOOL\`), puis docs mises à jour une par une ; abandon d'un merge → sync annulé, rien n'est modifié. Hors terminal interactif, les docs en conflit sont ignorées |

## Commandes

Résolution des informations dans l'ordre **flag CLI** → **variable d'environnement ou valeur déjà présente dans \`codoc.yaml\`** → **prompt console**, uniquement dans un terminal interactif : ailleurs (CI), une question avec valeur par défaut prend cette valeur, sinon la commande échoue d'emblée en listant tout ce qui manque.

### \`codoc init\`

Génère la config initiale (codoc.yaml, .env-codoc, guide).

| Flag | Rôle |
|---|---|
| \`--agent-md\` | Ne génère QUE le guide agent IA (basé sur \`codoc.yaml\` déjà rempli) - rien d'autre |
| \`--agent-target <agent\\|copilot>\` | Avec \`--agent-md\` : destination du guide. Défaut : celle déjà en place, sinon demandé |

### \`codoc sync\`

Synchronise chaque doc dans les deux sens selon son \`maintainedIn\`.

| Flag | Rôle |
|---|---|
| \`--env <clé>\` | Ne synchronise que cet environnement Confluence. Défaut : tous |
| \`--confirm\` / \`--no-confirm\` | Répond automatiquement aux suppressions/adoptions en conflit de titre (accepte/refuse tout). Non fourni : demande à chaque cas |

### \`codoc pull [url]\`

Importe une page Confluence existante en local (interactif). L'environnement est déduit du domaine de l'URL (comparé au \`baseUrl\` de chaque environnement configuré), Domaine absent de \`codoc.yaml\` : ajout de l'environnement proposé en début de commande, sinon import ponctuel.

| Flag | Rôle |
|---|---|
| \`--as-folder\` / \`--no-as-folder\` | Sous-éléments détectés : importe tout le dossier, ou seulement la page. Non fourni : demande le cas échéant |
| \`--keep-existing\` / \`--no-keep-existing\` | Import précédent détecté : le remplace, ou en crée un séparé. Non fourni : demande le cas échéant |
| \`--in-config\` / \`--no-in-config\` | Ajoute/met à jour l'entrée \`codoc.yaml\`. \`--no-in-config\` : import ponctuel, hors suivi (yaml et lock non touchés). Non fourni : demande en fin de commande |
| \`--local-path <chemin>\` | Chemin local du \`.md\` (page unique) ou dossier de destination (import dossier) |
| \`--title <titre>\` | Titre de la page Confluence (page unique). Défaut : config existante, sinon le titre Confluence |
| \`--maintained-in <both\\|code\\|confluence>\` | \`both\` → modifiable des deux côtés ; \`code\` → le \`.md\` fait foi ; \`confluence\` → la page fait foi. Défaut : \`both\` |
| \`--images-dir <chemin>\` | Dossier local pour les images (\`""\` pour désactiver). Défaut : \`doc/img\` |

### \`codoc publish <chemin>\`

Publie un \`.md\` local vers Confluence (interactif). L'environnement est déduit du domaine de l'URL passée à \`--parent-page\`, avec prompt parmi les environnements configurés si absente. Domaine absent de \`codoc.yaml\` : ajout de l'environnement proposé en début de commande, sinon publication ponctuelle.

| Flag | Rôle |
|---|---|
| \`--in-config\` / \`--no-in-config\` | Ajoute/met à jour l'entrée \`codoc.yaml\`. \`--no-in-config\` : publication ponctuelle, hors suivi (yaml et lock non touchés). Non fourni : demande en fin de commande |
| \`--keep-existing\` / \`--no-keep-existing\` | Entrée \`codoc.yaml\` déjà existante pour ce chemin : la remplace, ou en crée une séparée. Non fourni : demande le cas échéant |
| \`--parent-page <url>\` | URL de la page Confluence parente cible (\`""\` pour aucun parent). Défaut : config existante, sinon prompt |
| \`--title <titre>\` | Titre de la page Confluence (fichier unique), utilisé si le .md n'a pas de \`# Titre\` en tête (sinon c'est ce H1 qui fait le titre) |
| \`--maintained-in <both\\|code\\|confluence>\` | Source de vérité pour les prochains \`sync\`. Défaut : \`both\`. N'affecte pas cette publication (toujours code → Confluence) |

### \`codoc tree\`

Affiche l'arborescence des docs déployées.

| Flag | Rôle |
|---|---|
| \`--env <clé>\` | N'affiche que cet environnement Confluence. Défaut : tous |

### \`codoc audit-conversion [url]\`

Simule pull puis publish de chaque page (sans rien modifier) et mesure ce que la conversion ferait perdre (macros, attributs, texte). Sans URL : pages de \`codoc.lock\`. À lancer avant de passer une page née dans Confluence en \`maintainedIn: both\`.

| Flag | Rôle |
|---|---|
| \`--env <clé>\` | Environnement Confluence. Défaut : déduit de l'URL, ou tous ceux du lock |
| \`-r\`, \`--recursive\` | Avec une URL de page : inclut les sous-pages |
| \`--images-dir <dossier>\` | Dossier d'images supposé hors \`codoc.yaml\` (\`""\` : draw.io conservés en macro). Défaut : \`doc/img\` |
| \`-o\`, \`--output <fichier>\` | Rapport détaillé markdown. Défaut : \`codoc-audit.md\` |

\`pull\` et \`publish\` demandent en fin de commande s'il faut ajouter le document à \`codoc.yaml\` (défaut : oui) - répondre non (ou \`--no-in-config\`) permet un import/publication ponctuel, sans toucher ni à \`codoc.yaml\` ni à \`codoc.lock\`, non suivi par les prochains \`sync\`. Sans \`codoc.yaml\`, ou si l'ajout d'un environnement inconnu est refusé, la commande est ponctuelle d'office : rien n'est écrit (ni \`codoc.yaml\`, ni \`codoc.lock\`, ni \`.env-codoc\`).

## Configuration - \`codoc.yaml\`

| Champ | Rôle |
|---|---|
| \`atlassian.environments.<clé>.baseUrl\` | URL Confluence |
| \`atlassian.environments.<clé>.spaceKey\` | Clé de l'espace |
| \`atlassian.environments.<clé>.defaultParentPageId\` | Page parente par défaut |
| \`gitlab.baseUrl\` / \`gitlab.defaultBranch\` | Réécrit les liens vers du code en URLs GitLab dans les pages publiées (optionnel) |
| \`jira.serverId\` / \`jira.server\` | Rend les liens de tickets Jira sous forme de macro Confluence native (optionnel) |
| \`docs[].codocId\` | Lien stable yaml ↔ lock |
| \`docs[].path\` | Chemin du \`.md\` (ou glob \`/**\`) |
| \`docs[].maintainedIn\` | \`both\` (défaut si absent), \`code\` ou \`confluence\` |
| \`docs[].confluence.title\` | Titre de la page si le .md n'a pas de \`# Titre\` en tête (le H1 de tête prime) |

## Identifiants - \`.env-codoc\`

Ne pas committer (ajouté à \`.gitignore\` par \`init\`).

| Variable | Usage |
|---|---|
| \`CONFLUENCE_<CLÉ>_USERNAME\` | Email de compte Atlassian pour l'environnement \`<clé>\` |
| \`CONFLUENCE_<CLÉ>_API_TOKEN\` | Token Atlassian pour l'environnement \`<clé>\` |

Toujours préfixées par la clé de l'environnement (\`atlassian.environments.<clé>\` dans \`codoc.yaml\`) - même s'il n'y en a qu'un seul, ex. \`CONFLUENCE_DEFAULT_USERNAME\`. Pas de variable générique partagée entre environnements.

## Workflow type

\`\`\`
1. codoc init          → génère yaml, env, guide
2. Remplir codoc.yaml + .env-codoc
3. codoc sync           → publie le guide sur Confluence
\`\`\`

## Format Markdown supporté

| Markdown | Rendu Confluence |
|---|---|
| \`# Titre\` | Titre de section |
| \`**gras**\` / \`*italique*\` | Gras / italique |
| \`\`\`code\`\`\` | Code inline |
| Bloc \`\`\`lang | Bloc de code avec coloration |
| Bloc \`\`\`mermaid | Diagramme draw.io (converti + upload en pièce jointe) |
| \`![X.png](img/X.png)\` + \`img/X.drawio\` (écrit par le pull) | Diagramme draw.io (le \`.drawio\` local est republié, pas l'image) |
| \`- [ ] tâche\` | Liste de tâches Confluence |
| \`📅 2024-01-15\` | \`<time datetime="2024-01-15"/>\` |
| \`<span data-confluence-status="Green">Livré</span>\` | Macro Status |

## \`codoc.lock\`

Généré par \`sync\` / \`pull\`. **À committer**. Trace les IDs Confluence pour les mises à jour idempotentes.
`
}
