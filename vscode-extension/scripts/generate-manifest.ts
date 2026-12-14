// Génère, depuis le catalogue de composants codoc, les contributions statiques de l'extension :
// commandes, sous-menu contextuel « Codoc » et snippets. À relancer (npm run generate) quand le catalogue change.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { CODOC_COMPONENTS, COMPONENT_CATEGORIES } from "../../src/editor-support/component-catalog.js";
import { FORMAT_ACTIONS } from "../../src/editor-support/selection-format.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MARKDOWN = "editorLangId == markdown";
const SUBMENU = "codoc.context";

const commandId = (id: string) => `codoc.insert.${id}`;
const plain = (md: string) => md.replace(/`/g, "");

const TOC = "codoc.toc.generate";

const FORMAT = "codoc.format";
const FORMAT_SUBMENU = "codoc.format.context";
const MERGE_PREVIEW = "codoc.merge.preview";
const formatId = (id: string) => `${FORMAT}.${id}`;
const VISUAL_EDITOR = "codoc.visualEditor";
const VISUAL_DEFAULT = "codoc.visualEditor.toggleDefault";
const VISUAL_OPEN = `${VISUAL_EDITOR}.open`;
const VISUAL_SIDE = `${VISUAL_EDITOR}.openToSide`;
const VISUAL_SOURCE = `${VISUAL_EDITOR}.openSource`;
const IN_VISUAL = `activeCustomEditorId == ${VISUAL_EDITOR}`;
const JIRA_VIEW = "codoc.jiraIssue";
const JIRA_OPEN = `${JIRA_VIEW}.open`;
const JIRA_SOURCE = `${JIRA_VIEW}.openSource`;
const IN_JIRA = `activeCustomEditorId == ${JIRA_VIEW}`;
const MERGE_EDITOR = "codoc.mergeEditor";
const MERGE_OPEN = `${MERGE_EDITOR}.open`;
const MERGE_FILE = "**/.codoc/merge-conflicts/**/*.merge.md";
const WITH_SELECTION = `editorHasSelection && ${MARKDOWN}`;
const MERGE_UNDO = `${MERGE_EDITOR}.undo`;
const MERGE_REDO = `${MERGE_EDITOR}.redo`;
/** Éditeur de merge actif, hors champ de saisie : Annuler / Rétablir portent sur les choix (cf. merge-history.ts). */
const IN_MERGE = `activeCustomEditorId == '${MERGE_EDITOR}' && !inputFocus && !terminalFocus && !sideBarFocus && !panelFocus`;
const SHORTCUTS = `editorTextFocus && !editorReadonly && ${MARKDOWN} && config.codoc.format.shortcuts`;

const contributes = {
  commands: [
    { command: "codoc.insertComponent", title: "Insérer un composant…", category: "Codoc" },
    { command: TOC, title: "Générer / mettre à jour le sommaire", category: "Codoc" },
    { command: MERGE_PREVIEW, title: "Aperçu local / Confluence du conflit", category: "Codoc", icon: "$(open-preview)" },
    { command: VISUAL_OPEN, title: "Ouvrir dans l'éditeur visuel", category: "Codoc", icon: "$(edit)" },
    { command: VISUAL_SIDE, title: "Ouvrir l'éditeur visuel à côté", category: "Codoc", icon: "$(open-preview)" },
    { command: VISUAL_SOURCE, title: "Ouvrir la source Markdown", category: "Codoc", icon: "$(go-to-file)" },
    { command: JIRA_OPEN, title: "Ouvrir dans la vue Jira", category: "Codoc", icon: "$(issues)" },
    { command: JIRA_SOURCE, title: "Ouvrir la source Markdown du ticket", category: "Codoc", icon: "$(go-to-file)" },
    { command: MERGE_OPEN, title: "Ouvrir dans l'éditeur de merge codoc", category: "Codoc", icon: "$(git-merge)" },
    { command: MERGE_UNDO, title: "Annuler le dernier choix de merge", category: "Codoc" },
    { command: MERGE_REDO, title: "Rétablir le choix de merge annulé", category: "Codoc" },
    { command: VISUAL_DEFAULT, title: "Éditeur visuel par défaut pour les .md (activer / désactiver)", category: "Codoc" },
    ...CODOC_COMPONENTS.map((c) => ({ command: commandId(c.id), title: `Insérer ${c.label}`, category: "Codoc" })),
    { command: FORMAT, title: "Mettre en forme la sélection…", category: "Codoc" },
    ...FORMAT_ACTIONS.map((a) => ({ command: formatId(a.id), title: a.label, category: "Codoc" })),
  ],
  keybindings: [
    { command: MERGE_UNDO, key: "ctrl+z", mac: "cmd+z", when: IN_MERGE },
    { command: MERGE_REDO, key: "ctrl+y", mac: "cmd+shift+z", when: IN_MERGE },
    { command: MERGE_REDO, key: "ctrl+shift+z", when: IN_MERGE },
    ...FORMAT_ACTIONS.filter((a) => a.key).map((a) => ({ command: formatId(a.id), key: a.key, mac: a.mac, when: SHORTCUTS })),
  ],
  configuration: {
    title: "Codoc Klee",
    properties: {
      "codoc.toc.updateOnSave": {
        type: "boolean",
        default: true,
        description: "Met à jour les sommaires (`<!-- toc -->` … `<!-- /toc -->`) des fichiers Markdown à l'enregistrement.",
      },
      "codoc.format.shortcuts": {
        type: "boolean",
        default: true,
        markdownDescription: `Raccourcis de mise en forme dans les fichiers Markdown : ${FORMAT_ACTIONS.filter((a) => a.key)
          .map((a) => `${a.label} \`${a.key}\``)
          .join(", ")} (remplacent ceux de VS Code dans ces fichiers).`,
      },
      "codoc.format.codeActions": {
        type: "boolean",
        default: true,
        description: "Propose les mises en forme dans l'ampoule (Ctrl+.) quand du texte est sélectionné.",
      },
      "codoc.jira.openInView": {
        type: "boolean",
        default: true,
        markdownDescription:
          "Ouvre les tickets importés par `codoc jira pull` dans la vue Jira (lecture seule) plutôt qu'en Markdown. " +
          "Le bouton « Source » de la vue rouvre le Markdown.",
      },
      "codoc.merge.openInWindow": {
        type: "boolean",
        default: true,
        markdownDescription:
          "Ouvre le gestionnaire de conflits de `codoc sync` (liste des docs en conflit, ou merge d'une doc) dans sa propre fenêtre. " +
          "Les merges ouverts depuis la liste s'y ajoutent en onglets. Désactivé : onglets de la fenêtre principale.",
      },
      "codoc.config.highlight": {
        type: "boolean",
        default: true,
        markdownDescription:
          "Mise en valeur de `codoc.yaml` : mots-clés de routage (`keywords`) en étiquettes discrètes, `codocId` estompés, " +
          "chemins des docs en relief. Couleurs modifiables dans `workbench.colorCustomizations` (`codoc.*`).",
      },
    },
  },
  // Couleurs de codoc.yaml (config-highlight.ts), surchargeables par thème dans `workbench.colorCustomizations`.
  colors: [
    {
      id: "codoc.keywordForeground",
      description: "codoc.yaml : texte des mots-clés de routage (keywords) et de leurs clés.",
      defaults: { dark: "#a99bd6", light: "#6a5aa3", highContrast: "#c5b8f0", highContrastLight: "#4b3d85" },
    },
    {
      id: "codoc.keywordBackground",
      description: "codoc.yaml : fond des étiquettes de mots-clés de routage (keywords).",
      defaults: { dark: "#a99bd61f", light: "#6a5aa314", highContrast: null, highContrastLight: null },
    },
    {
      id: "codoc.codocIdForeground",
      description: "codoc.yaml : valeurs de codocId (identifiants techniques, estompés).",
      defaults: { dark: "#80808099", light: "#80808099", highContrast: "disabledForeground", highContrastLight: "disabledForeground" },
    },
    {
      id: "codoc.docPathForeground",
      description: "codoc.yaml : chemins des docs (path).",
      defaults: { dark: "textLink.foreground", light: "textLink.foreground", highContrast: "textLink.foreground", highContrastLight: "textLink.foreground" },
    },
  ],
  submenus: [
    { id: SUBMENU, label: "Codoc" },
    { id: FORMAT_SUBMENU, label: "Codoc : mise en forme" },
  ],
  menus: {
    // Éditeur de merge natif ouvert par `codoc sync` : aperçu codoc des deux versions.
    "editor/title": [
      { command: MERGE_PREVIEW, when: "isMergeEditor", group: "navigation" },
      { command: VISUAL_OPEN, when: `${MARKDOWN} && !isMergeEditor`, group: "navigation@1" },
      { command: VISUAL_SIDE, when: `${MARKDOWN} && !isMergeEditor`, group: "navigation@2" },
      { command: VISUAL_SOURCE, when: IN_VISUAL, group: "navigation@1" },
      { command: JIRA_SOURCE, when: IN_JIRA, group: "navigation@1" },
      { command: MERGE_OPEN, when: `resourcePath =~ /[\\\\/]\\.codoc[\\\\/]merge-conflicts[\\\\/].*\\.merge\\.md$/ && activeCustomEditorId != ${MERGE_EDITOR}`, group: "navigation@1" },
    ],
    "explorer/context": [{ command: VISUAL_OPEN, when: "resourceLangId == markdown", group: "navigation@9" }],
    "editor/context": [
      { submenu: FORMAT_SUBMENU, when: WITH_SELECTION, group: "1_codoc@0" },
      { submenu: SUBMENU, when: MARKDOWN, group: "1_codoc@1" },
    ],
    [FORMAT_SUBMENU]: FORMAT_ACTIONS.map((a, i) => ({ command: formatId(a.id), group: `${a.group}@${i}` })),
    [SUBMENU]: [
      { command: "codoc.insertComponent", group: "0_all" },
      { command: TOC, group: "0_all" },
      ...CODOC_COMPONENTS.map((c) => ({
        command: commandId(c.id),
        group: `${COMPONENT_CATEGORIES.indexOf(c.category) + 1}_${c.category}@${CODOC_COMPONENTS.indexOf(c)}`,
      })),
    ],
    commandPalette: [
      { command: "codoc.insertComponent", when: MARKDOWN },
      { command: TOC, when: MARKDOWN },
      { command: VISUAL_OPEN, when: MARKDOWN },
      { command: VISUAL_SIDE, when: MARKDOWN },
      { command: VISUAL_SOURCE, when: IN_VISUAL },
      { command: JIRA_OPEN, when: MARKDOWN },
      { command: JIRA_SOURCE, when: IN_JIRA },
      { command: MERGE_OPEN, when: MARKDOWN },
      { command: MERGE_UNDO, when: "false" },
      { command: MERGE_REDO, when: "false" },
      ...CODOC_COMPONENTS.map((c) => ({ command: commandId(c.id), when: MARKDOWN })),
      { command: FORMAT, when: MARKDOWN },
      ...FORMAT_ACTIONS.map((a) => ({ command: formatId(a.id), when: MARKDOWN })),
    ],
  },
  // Éditeur visuel : proposé par « Ouvrir avec… », l'éditeur texte reste celui par défaut.
  customEditors: [
    {
      viewType: VISUAL_EDITOR,
      displayName: "Codoc : éditeur visuel (rendu Confluence)",
      selector: [{ filenamePattern: "*.md" }],
      priority: "option",
    },
    // Vue Jira des tickets importés : ouverte d'office par l'extension (contenu détecté), cf. src/jira/jira-view.ts.
    {
      viewType: JIRA_VIEW,
      displayName: "Codoc : ticket Jira (lecture seule)",
      selector: [{ filenamePattern: "*.md" }],
      priority: "option",
    },
    // Éditeur de merge des conflits de `codoc sync` (outil `vscode-codoc`), cf. src/merge/merge-editor.ts.
    {
      viewType: MERGE_EDITOR,
      displayName: "Codoc : éditeur de merge (Markdown / rendu Confluence)",
      selector: [{ filenamePattern: MERGE_FILE }],
      priority: "default",
    },
    // Liste des docs en conflit écrite par `codoc sync`, cf. src/merge/merge-list-editor.ts.
    {
      viewType: "codoc.mergeList",
      displayName: "Codoc : docs en conflit du sync",
      selector: [{ filenamePattern: "**/.codoc/merge-conflicts/conflits.json" }],
      priority: "default",
    },
  ],
  snippets: [{ language: "markdown", path: "./snippets/codoc.code-snippets" }],
  "markdown.markdownItPlugins": true,
  "markdown.previewStyles": ["./media/codoc-preview.css"],
};

const snippets = Object.fromEntries(
  CODOC_COMPONENTS.map((c) => [
    `Codoc : ${c.label}`,
    { prefix: [`codoc-${c.id}`], body: c.body, description: `${plain(c.confluence)} - ${plain(c.description)}` },
  ]),
);

const manifestPath = resolve(root, "package.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf-8"));
manifest.contributes = contributes;
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

mkdirSync(resolve(root, "snippets"), { recursive: true });
writeFileSync(resolve(root, "snippets/codoc.code-snippets"), `${JSON.stringify(snippets, null, 2)}\n`);

console.log(`${CODOC_COMPONENTS.length} composants → package.json (contributes) + snippets/codoc.code-snippets`);
