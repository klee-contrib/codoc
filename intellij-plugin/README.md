# Codoc Klee pour IntelliJ

Éditeur visuel des fichiers Markdown [codoc](https://github.com/klee-contrib/codoc) : un onglet « Codoc » à côté
de l'éditeur texte de chaque `.md` affiche la page comme dans Confluence (panneaux, colonnes, sommaire, statuts,
tableaux, images…) et permet de la modifier en place. C'est le même éditeur que celui de l'extension VS Code / Kiro
(voir [son README](../vscode-extension/README.md#éditeur-visuel) pour les interactions) ; le fichier `.md` reste la
source, chaque modification passe par l'annulation d'IntelliJ.

`codoc.yaml` : complétion (**Ctrl+Espace**), documentation de chaque champ au survol et avec **Ctrl+Q** (rôle,
comportement quand il est absent, exemple), validation (champs obligatoires, valeurs, clés inconnues) via un schéma
JSON généré depuis la description des champs du CLI. Mots-clés de routage (`keywords`), `codocId` et chemins mis en
valeur ; couleurs dans *Settings → Editor → Color Scheme → Codoc*.

Les tickets importés par `codoc jira pull` s'ouvrent dans un onglet « Jira » en lecture seule, placé avant
l'éditeur texte : le ticket présenté comme dans Jira (champs, description, sous-tâches, liens, pièces jointes,
commentaires), comme dans l'extension VS Code ([vue Jira](../vscode-extension/README.md#vue-jira)). Le bouton
« Source » bascule sur l'éditeur texte ; l'onglet « Codoc » n'est pas proposé pour ces fichiers.

Les conflits de `codoc sync` s'ouvrent dans l'éditeur de merge d'IntelliJ (`idea merge`) quand codoc est lancé
depuis son terminal.

## Installation

Le plugin n'est pas sur le JetBrains Marketplace : il est publié dans les Releases GitHub du dépôt. *Settings →
Plugins → ⚙ → Manage Plugin Repositories…*, ajouter
`https://github.com/klee-contrib/codoc/releases/latest/download/updatePlugins.xml`, puis installer **Codoc Klee**
depuis l'onglet *Marketplace* (mises à jour automatiques). Sinon *Install Plugin from Disk…* avec le `.zip` (Release,
artefact `intellij-plugin` de la CI, ou `build/distributions/` après un build local). IntelliJ 2026.2 (build 262)
ou plus récent, avec JCEF.

## Développement

Prérequis : JDK 25, Node ≥ 24, `npm install` à la racine du dépôt (la page importe du code du CLI).

```bash
./gradlew buildPlugin            # produit build/distributions/codoc-intellij-<version>.zip
./gradlew runIde                 # IDE de test avec le plugin
./gradlew verifyPluginStructure
```

La page de l'éditeur (JS et CSS) est produite par l'extension VS Code : la tâche `webview` lance
`npm ci` puis `npm run build:jetbrains` dans `../vscode-extension` et copie le résultat dans les ressources du
plugin. Le code Java (`src/main/java/com/kleegroup/codoc/`) se contente d'afficher la page (JCEF), de lui pousser
le texte du document et d'appliquer les remplacements de lignes qu'elle renvoie.

Gradle télécharge IntelliJ IDEA (`platformVersion` dans `gradle.properties`). Pour compiler contre un IDE installé,
définir `localIde` hors du dépôt : `~/.gradle/gradle.properties` (`localIde=C:/Program Files/JetBrains/IntelliJ IDEA 2026.2.3`)
ou `-PlocalIde=…`.
