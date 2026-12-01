# Codoc Klee pour VS Code / Kiro

Écrire en Markdown les composants Confluence que [codoc](https://github.com/klee-contrib/codoc) sait publier : panneaux, colonnes, extraits, statuts, tickets Jira, graphiques…

## Utilisation (fichiers `.md`)

- **Clic droit → Codoc** : liste des composants, insérés au curseur. Avec du texte sélectionné, il devient le contenu (panneau, extrait, code, statut…).
- **`/` en début de ligne** : même liste dans l'autocomplétion.
- **Autocomplétion contextuelle** : `> [` (types de panneau), `:` (émoticônes Atlassian), ```` ``` ```` (langages), `<!-- ` (colonnes, extraits), `<!-- layout ` (types et largeurs), `data-confluence-status="` (couleurs).
- **Snippets** : préfixe `codoc-` (ex. `codoc-panel-warning`), via Ctrl+Espace.
- **Survol** : ce que devient l'élément dans Confluence, avec un avertissement si codoc ne le reconnaît pas (marqueur de panneau, langage, type de colonnes…).
- **Palette** : `Codoc: Insérer un composant…`.

## Développement

```bash
npm install
npm run build     # régénère commandes/menus/snippets depuis le catalogue, puis bundle
npm run package   # produit le .vsix
```

Le catalogue des composants est dans `../src/services/conversion/shared/component-catalog.ts` (source unique, testée côté codoc). Après l'avoir modifié, relancer `npm run build` et committer `package.json` et `snippets/` régénérés.

Installation locale : `code --install-extension codoc-klee-<version>.vsix` (ou « Installer depuis un VSIX… » dans le panneau Extensions de VS Code / Kiro).
