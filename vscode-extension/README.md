# Codoc Klee pour VS Code / Kiro

Écrire en Markdown les composants Confluence que [codoc](https://github.com/klee-contrib/codoc) sait publier : panneaux, colonnes, extraits, statuts, tickets Jira, graphiques…

## Utilisation (fichiers `.md`)

- **Clic droit → Codoc** : liste des composants, insérés au curseur. Avec du texte sélectionné, il devient le contenu (panneau, extrait, code, statut…).
- **`/` en début de ligne** : même liste dans l'autocomplétion.
- **Autocomplétion contextuelle** : `> [` (types de panneau), `:` (émoticônes Atlassian), ```` ``` ```` (langages), `<!-- ` (colonnes, extraits), `<!-- layout ` (types et largeurs), `data-confluence-status="` (couleurs).
- **Snippets** : préfixe `codoc-` (ex. `codoc-panel-warning`), via Ctrl+Espace.
- **Survol** : ce que devient l'élément dans Confluence, avec un avertissement si codoc ne le reconnaît pas (marqueur de panneau, langage, type de colonnes…).
- **Palette** : `Codoc: Insérer un composant…`.
- **Sommaire** : `Codoc: Générer / mettre à jour le sommaire` (palette ou clic droit → Codoc) insère un bloc `<!-- toc maxLevel=3 -->` … `<!-- /toc -->` et le remplit avec la liste des titres de la page. Les sommaires sont remis à jour à chaque enregistrement (réglage `codoc.toc.updateOnSave`, activé par défaut). Au publish, le bloc devient la macro Confluence « Table des matières » avec les paramètres du marqueur (`maxLevel`, `minLevel`, `style`, `exclude`…) ; la liste locale n'est pas publiée.

### Mettre en forme la sélection

Sélectionner du texte, puis **clic droit → Codoc : mise en forme**, l'ampoule (**Ctrl+.**) ou la palette `Codoc: Mettre en forme la sélection…`. Sans sélection, le style porte sur le mot sous le curseur.

| Groupe | Transformations |
|---|---|
| Texte | Gras `**x**` (Ctrl+B), italique `_x_` (Ctrl+I), souligné `<u>x</u>` (Ctrl+U), barré `~~x~~` (Alt+S), code en ligne, couleur du texte (palette Confluence), effacer la mise en forme |
| Liens et éléments | Lien (adresse reprise du presse-papiers ; une URL sélectionnée devient un smart link `<url>`), lien vers une page Confluence par son titre, ticket Jira, date `📅 AAAA-MM-JJ` (depuis `15/12/2026`, `15 décembre 2026`…), statut coloré |
| Paragraphe | Titre 1 à 6 ou paragraphe, liste à puces, numérotée, de tâches |
| Blocs | Panneau Info/Réussite/Avertissement/Erreur/Note, bloc dépliable, citation, bloc de code, extrait |

- Les styles **basculent** : réappliquer le gras sur `**mot**` (ou sur `mot` entouré de `**`) le retire ; idem pour les listes.
- Sur plusieurs lignes, le style s'applique ligne par ligne, après la puce, le numéro, la case ou le `>`.
- Réglages : `codoc.format.shortcuts` (raccourcis, remplacent ceux de VS Code dans les `.md`) et `codoc.format.codeActions` (ampoule).
- La clé d'espace des liens de page et l'adresse Jira sont retenues pour l'espace de travail.

### Aperçu des composants

L'aperçu Markdown intégré (**Ctrl+Shift+V**, **Ctrl+K V**) affiche les composants comme dans Confluence, sans modifier le fichier :

| Syntaxe | Aperçu |
|---|---|
| `> [info Titre]`, `> [success]`, `> [warning]`, `> [error]`, `> [note]` | Panneau coloré avec icône et titre |
| `>` sans marqueur | Panneau Info en pointillés (c'est ainsi qu'il sera publié) |
| `> [expand Titre]` / `> [quote]` | Bloc dépliable / citation |
| `<!-- layout … -->` … `<!-- column -->` … `<!-- /layout -->` | Colonnes côte à côte (largeurs selon le type, type inconnu encadré en rouge) |
| `<!-- toc -->`, `<!-- excerpt:nom -->` | Encadrés « Sommaire », « Extrait » |
| `data-confluence-status`, `📅 AAAA-MM-JJ` | Pastille de statut, pastille de date |
| `:check_mark:`… | Emoji (codes Atlassian seulement : un code inconnu reste en texte, comme au publish) |
| `[@Nom](user:…)`, `confluence-page:`, `/browse/KEY`, `<url>`, `img/fichier.pdf` | Mention, lien de page (cible au survol), ticket Jira, smart link, pièce jointe |
| ```` ```jira-chart ````, ```` ```eazybi-report ```` | Carte listant les paramètres (JSON invalide signalé) |
| ```` ```openapi ```` (alias ```` ```swagger ````) | Carte « Swagger (OpenAPI) » : titre et version de l'API, réglages du bloc, définition dépliable |
| `<div data-confluence-macro="…">` | Nom de la macro Confluence conservée |
| `- [ ]`, `- [x]` | Cases à cocher |

### Conflits `codoc sync`

Quand `codoc sync` trouve un conflit sur une doc `maintainedIn: both`, il ouvre l'éditeur de merge natif de l'IDE qui l'a lancé (`kiro --merge` / `code --merge`) : `nom.local.md` à gauche, `nom.confluence.md` à droite, le résultat (`nom.merge.md`) en dessous. Un média modifié des deux côtés y apparaît comme une ligne en conflit (`flux.png` / `flux.confluence.png`).

L'extension ajoute à cet éditeur le bouton **Aperçu local / Confluence** (icône d'aperçu dans la barre de titre, aussi proposé par une notification à l'ouverture) : les deux versions s'ouvrent dans l'aperçu Markdown à droite, avec le rendu des composants codoc et les images. **Complete Merge** enregistre le résultat et ferme l'onglet. Toutes les docs en conflit s'ouvrent ensemble, un onglet par doc ; le sync met à jour les docs une fois tous les onglets validés. Les fichiers de travail sont dans `.codoc/merge-conflicts/<chemin de la doc>/`.

## Éditeur visuel

Affiche un `.md` comme la page Confluence publiée et permet de le modifier sans écrire de Markdown. Le fichier
reste la source : chaque action devient une modification de lignes du `.md` (annuler / rétablir, état « modifié »,
synchronisation avec l'éditeur texte ouvert à côté).

- **Ouvrir** : clic droit sur un `.md` dans l'explorateur, bouton de la barre de titre de l'éditeur, ou palette → `Codoc: Ouvrir dans l'éditeur visuel` (ou `… à côté`) ;
  `Codoc: Ouvrir la source Markdown` revient au texte. `Codoc: Éditeur visuel par défaut pour les .md` bascule
  l'association dans les réglages utilisateur (`workbench.editorAssociations`).
- **Blocs** : clic = sélection ; double-clic ou Entrée = édition en place (paragraphes, titres) ou en Markdown ;
  poignée = glisser, monter, descendre, dupliquer, supprimer ; Ctrl+C / X / V sur le bloc sélectionné.
- **Insertion** : palette de composants (panneaux, colonnes, sommaire, extraits, statuts, dates, mentions, swagger…),
  en bloc ou dans le texte.
- **Swagger (OpenAPI)** : un bloc ```` ```openapi ```` s'affiche avec Swagger UI embarquée (sans accès réseau, sans
  « Try it out »), réglages du bloc appliqués ; ✎ ou Entrée sur le bloc sélectionné pour modifier la définition.
- **Tableaux** : clic = cellule active, Maj+clic ou glisser = plage ; barre au-dessus du tableau (ajout et
  suppression de lignes et colonnes, fusion, division) ; double-clic = édition de la cellule. Tableaux GFM et HTML (largeurs `data-widths` tenues à jour à l'ajout ou la suppression de colonnes, couleurs `data-bg` affichées).
- **Images et vidéos** : clic = barre de largeur et de mise en page, poignée de redimensionnement.
- **Tâches et sommaire** : cases cochables directement ; bouton ↻ sur un sommaire pour le remettre à jour avec les titres de la page.

Le même éditeur existe pour IntelliJ : voir [intellij-plugin](../intellij-plugin/README.md).

## Vue Jira

Les tickets importés par `codoc jira pull` (`.md` dont le front matter commence par `jira:`) s'ouvrent dans une vue
en lecture seule, présentée comme dans Jira : clé, type, statut et priorité en tête, description, sous-tâches,
tickets liés et liens externes, pièces jointes (images affichées), commentaires ; à droite, les champs (assigné,
rapporteur, sprints, étiquettes, versions, dates, champs personnalisés). La vue suit les réimports du fichier.

- **Source** (barre de titre, ou `Codoc: Ouvrir la source Markdown du ticket`) rouvre le Markdown ;
  `Codoc: Ouvrir dans la vue Jira` y revient.
- Les liens vers un autre ticket importé ou un fichier du dépôt s'ouvrent dans l'éditeur ; les autres dans le
  navigateur.
- `codoc.jira.openInView` (défaut `true`) : `false` ouvre les tickets en Markdown.

## Configuration (`codoc.yaml`)

- **Complétion** (**Ctrl+Espace**) : clés possibles à l'endroit du curseur (les clés déjà présentes sont exclues, squelettes
  pour `atlassian`, `docs`, `environments`…), valeurs (`maintainedIn`, `true`/`false`, environnements
  déclarés pour `env`, fichiers `.md` pour `path`). Après `- ` sous `docs:`, chaque `.md` non déclaré propose une
  entrée complète avec un `codocId` généré.
- **Survol** (et détail des propositions de complétion) : rôle, type et caractère obligatoire de chaque attribut,
  comportement quand il est absent, exemple YAML ; sens des valeurs ; détail de l'environnement pointé par `env`.
- **Mise en valeur** : mots-clés de routage (`keywords`) en étiquettes discrètes, `codocId` estompés, chemins `path`
  en gras, pour garder la config lisible. Désactivable (`codoc.config.highlight`) ; couleurs modifiables par thème :

  ```json
  "workbench.colorCustomizations": {
    "codoc.keywordForeground": "#c08a3e",
    "codoc.keywordBackground": "#c08a3e1a"
  }
  ```

  Couleurs : `codoc.keywordForeground`, `codoc.keywordBackground`, `codoc.codocIdForeground`, `codoc.docPathForeground`.
- **Diagnostics** : en rouge, YAML invalide, champ obligatoire manquant, type ou valeur incorrects, `env` inconnu ou
  manquant (plusieurs environnements), `codocId` en double ; en jaune, champ inconnu (avec suggestion), chemin en
  double, fichier introuvable pour une doc `maintainedIn: code`.

## Développement

```bash
npm install
npm run build     # régénère commandes/menus/snippets depuis le catalogue, puis bundle
npm test          # tests du plugin d'aperçu (markdown-it)
npm run package   # produit le .vsix
npm run typecheck
npm run build:jetbrains   # page de l'éditeur visuel pour le plugin IntelliJ (dist/jetbrains/webview.js)
```

L'extension importe du code du CLI (`../src/`) : lancer aussi `npm install` à la racine du dépôt.

Organisation de l'éditeur visuel : `src/editor/engine.ts` (`EditorSession`, rendu et calcul des modifications,
sans dépendance à l'hôte), `src/editor/visual-editor.ts` (hôte VS Code), `src/jetbrains/` (hôte IntelliJ, tout
tourne dans la page), `src/editor/webview/` (interface, un module par rôle, sans cycle d'import).

Le catalogue des composants est dans `../src/editor-support/component-catalog.ts` (source unique, testée côté codoc). Après l'avoir modifié, relancer `npm run build` et committer `package.json` et `snippets/` régénérés.

Installation locale : `code --install-extension codoc-klee-<version>.vsix` (ou « Installer depuis un VSIX… » dans le panneau Extensions de VS Code / Kiro).
