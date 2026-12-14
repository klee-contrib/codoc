# Contribuer à codoc

Merci de vous intéresser à codoc. Ce guide résume ce qu'il faut savoir pour contribuer efficacement.

## Prérequis

- Node ≥ 24 (voir `engines` dans `package.json`)
- Un dépôt Git valide pour tester en conditions réelles (`codoc` s'appuie sur `PROJECT_ROOT = process.cwd()`)

## Mise en place

```bash
npm install
npm run build
```

## Cycle de développement

| Commande | Rôle |
|---|---|
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` / `npm run lint-fix` | [oxlint](https://oxc.rs/docs/guide/usage/linter.html) |
| `npm test` | Suite de tests (relance aussi `lint` via `posttest`) |
| `npm run test:coverage` | Tests + rapport de couverture (`c8`) |
| `npm run test:update-snapshots` | Régénère les snapshots de conversion (`test/services/conversion/corpus.ts`) |
| `npm run build` | Build de production (`tsdown`) |

Changer la sortie de `pull` (conversion Confluence → markdown) impose d'ajouter une migration dans
`src/services/conversion/markdown-migrations.ts` : `since` = la prochaine version, une fonction `.md` → `.md`
idempotente, et un test « ancienne sortie du pull → nouvelle sortie ». Elle est appliquée par `codoc migrate`
(proposé en avertissement par `sync`/`pull`/`publish`) ; sans elle, le `sync` après la montée de version
comparerait deux formes différentes du même contenu.

La CI (`.github/workflows/ci.yml`) exécute, sur chaque push sur `main` et chaque pull request, trois jobs :
le CLI (typecheck, lint, build, tests), l'extension VS Code / Kiro (typecheck, tests, `.vsix`) et le plugin
IntelliJ (`buildPlugin`, `verifyPluginStructure`). Assurez-vous qu'ils passent avant de proposer une PR.

## Extension VS Code / Kiro et plugin IntelliJ

| Dossier | Commandes | Détails |
|---|---|---|
| `vscode-extension/` | `npm run typecheck`, `npm test`, `npm run build`, `npm run package` | [README](vscode-extension/README.md#développement) |
| `intellij-plugin/` | `./gradlew buildPlugin`, `./gradlew runIde` (JDK 25) | [README](intellij-plugin/README.md#développement) |

- Les deux importent du code du CLI (`src/`) : `npm install` à la racine d'abord.
- Montée de version des deux : `npm run version:extensions -- patch` (ou `minor`, `major`, `x.y.z`) à la racine.
  Elle modifie `vscode-extension/package.json` et son lockfile, sans commit ni tag (la sortie affiche le préfixe
  `codoc-cli/` du `.npmrc`, sans effet ici). Le plugin IntelliJ reprend cette version ; ses `<change-notes>`
  (`plugin.xml`) renvoient au CHANGELOG.
- Publication (après la montée de version, commitée) : pousser le tag `codoc-extensions/x.y.z` (version de
  `vscode-extension/package.json`). Le workflow `release-extensions.yml` vérifie la version, construit le `.vsix` et
  le `.zip`, les joint à une Release GitHub avec `updatePlugins.xml` (dépôt de plugins IntelliJ, généré par
  `scripts/intellij-update-plugins.mjs`) et publie sur le Marketplace VS Code (Trusted Publishing : politique du publisher `klee-contrib` sur https://marketplace.visualstudio.com/manage, dépôt `klee-contrib/codoc`, workflow `release-extensions.yml`) et sur Open VSX si le secret `OVSX_PAT` est défini dans le dépôt.
  Le plugin IntelliJ n'est pas sur le JetBrains Marketplace (vérification « trader » avec coordonnées bancaires,
  même pour un plugin gratuit).
- Publication locale, en secours : `npm run release:extensions` à la racine. Build, tests et vérifications,
  publication sur le Marketplace VS Code et Open VSX, et zip IntelliJ à joindre à la main à une Release GitHub avec `updatePlugins.xml`.
  Options : `--only vscode|intellij`, `--dry-run`, `--skip-tests`, `--verify` (Plugin Verifier). Tokens `VSCE_PAT` / `OVSX_PAT`
  dans `.env-codoc` (racine, ignoré par git) ou `~/.env-codoc`.
- Le catalogue des composants (`src/editor-support/component-catalog.ts`) est la source unique de l'insertion,
  des snippets et de la palette de l'éditeur visuel ; après modification, `npm run build` dans
  `vscode-extension/` régénère `package.json` et `snippets/`, à committer.
- Le moteur de l'éditeur visuel (`vscode-extension/src/editor/engine.ts`) ne dépend d'aucun hôte : il tourne dans
  l'extension pour VS Code et dans la page pour IntelliJ. Le plugin Java ne fait qu'afficher la page et appliquer
  les remplacements de lignes qu'elle renvoie.
- Une nouvelle syntaxe de composant se documente dans `COMPOSANTS.md` (et le tableau du README si elle est
  courante).

## Tests

- Basés sur le test runner natif de Node (`node:test`), pas de framework externe.
- **node:test lance chaque fichier `*.test.ts` dans son propre processus.** Les modules à état
  global (ex. `services/lock/lock-file.ts`, avec son cache module-level et son chemin fixe
  `PROJECT_ROOT/codoc.lock`) ne peuvent donc exposer qu'un seul scénario "à froid" par fichier de
  test - voir `test/services/lock/lock-file-missing-state.test.ts` et
  `lock-file-corrupt-state.test.ts` pour un exemple de scénarios volontairement séparés en
  plusieurs fichiers pour cette raison.
- Un test qui écrit `codoc.lock` ne doit jamais toucher celui du dépôt : importer en tout premier
  `test/services/lock/temp-project-root.ts`, qui place le processus dans un dossier temporaire (supprimé à la
  sortie) avant que `PROJECT_ROOT` ne soit lu.
- Convention constante du projet : on fausse le collaborateur directement à la frontière testée
  (un `ConfluenceClient` fabriqué à la main pour tester une couche service, un `ConfluenceHttp`
  fabriqué à la main pour tester la couche client HTTP), plutôt que d'utiliser une librairie de
  mock. Voir `test/services/confluence/pages.test.ts` et `test/clients/confluence/clients/*.test.ts`
  pour des exemples aux deux niveaux.
- Le rendu réel des diagrammes draw.io (`renderDrawioToPng`, Puppeteer/Chrome headless) n'est
  délibérément pas couvert par des tests unitaires - seule la logique pure autour (extraction du
  mxGraphModel, détection des blocs, gestion des échecs de récupération) l'est.

## Style de code

- Pas de commentaire explicatif du "quoi" (le code documente déjà ce qu'il fait) - un commentaire se
  justifie pour une contrainte cachée, un choix non évident, ou un contournement.
- `oxlint` fait foi pour le formatage/les règles automatisables ; en cas de doute, alignez-vous sur
  le style déjà en place dans le fichier que vous modifiez.

## Publication

Le tag `codoc-cli/vX.Y.Z` déclenche `.github/workflows/publish.yml`, qui rejoue typecheck/lint/tests
avant `npm publish`. Mettez à jour `CHANGELOG.md` (section `[Non publié]` → nouvelle version) avant de
taguer.

## Documentation

Le site (`docs/`, Docusaurus) est publié sur GitHub Pages via `.github/workflows/doc.yml` à chaque
changement sous `docs/**` poussé sur `main`. Ses pages reprennent les sections du README (`intro`,
`commandes`, `composants`, `editeurs`, `configuration`) - gardez les deux synchronisés. Les nouveautés vont
aussi dans `CHANGELOG.md` (`[Non publié]`), et celles de l'extension dans `vscode-extension/README.md`.
