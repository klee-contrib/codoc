// Catalogue des composants Confluence écrits en Markdown (sens publish) : source unique des snippets, menus,
// autocomplétion et survols de l'extension VS Code / Kiro (cf. vscode-extension/). Données pures, sans dépendance,
// vérifiées par test : le snippet de chaque composant, développé avec ses valeurs par défaut, doit bien produire
// la macro annoncée (cf. test/editor-support/component-catalog.test.ts).
//
// `body` suit la syntaxe des snippets VS Code : `${1:défaut}`, `${1|a,b|}` (choix), `$1` (miroir), `$0` (curseur final),
// `${CURRENT_YEAR}` (variable). `$`, `}` et `\` littéraux s'écrivent `\$`, `\}`, `\\`.

import { CODE_LANGUAGE_ALIASES, CONFLUENCE_CODE_LANGUAGES } from "../services/conversion/shared/languages.js";
import { ATLASSIAN_EMOJI_NAMES } from "../services/conversion/shared/emoticons.js";
import { LAYOUT_CELL_COUNTS, LAYOUT_MODES } from "../services/conversion/shared/layouts.js";
import { macroForMarker, NATIVE_QUOTE_MARKER, PANEL_MARKERS } from "../services/conversion/shared/macro-types.js";
import { CUSTOM_PANEL_MARKER } from "../services/conversion/shared/custom-panel.js";

export type ComponentCategory = "Panneaux" | "Mise en page" | "Texte et liens" | "Blocs" | "Jira et rapports";

export const COMPONENT_CATEGORIES: readonly ComponentCategory[] = ["Panneaux", "Mise en page", "Texte et liens", "Blocs", "Jira et rapports"];

/**
 * Comportement de l'insertion quand du texte est sélectionné : il remplace le placeholder `${0:…}` du snippet.
 * `quote` : lignes suivantes préfixées par `> ` (corps de blockquote) ; `raw` : tel quel.
 */
export type SelectionMode = "quote" | "raw";

export interface CodocComponent {
  /** Identifiant stable (commande `codoc.insert.<id>`, préfixe de snippet `codoc-<id>`). */
  id: string;
  category: ComponentCategory;
  /** Libellé court, ex. "Panneau Avertissement". */
  label: string;
  /** Ce que l'auteur obtient et comment le remplir (Markdown autorisé). */
  description: string;
  /** Élément produit côté Confluence, ex. "macro `note` (panneau jaune)". */
  confluence: string;
  /** Lignes du snippet (syntaxe snippets VS Code). */
  body: string[];
  /** Bloc (inséré sur sa propre ligne) ou en ligne (au curseur). */
  block: boolean;
  selection?: SelectionMode;
}

/** Couleurs de la macro `status`. */
export const STATUS_COLOURS: readonly string[] = ["Green", "Yellow", "Red", "Blue", "Purple", "Grey"];

/** Périodes de la macro `jirachart`. */
const JIRA_CHART_PERIODS = ["daily", "weekly", "monthly", "quarterly", "yearly"];

const choice = (values: readonly string[]): string => values.join(",");

const layoutTypesWith = (cells: number): string[] =>
  Object.entries(LAYOUT_CELL_COUNTS).filter(([, n]) => n === cells).map(([type]) => type);

const COMMON_LANGUAGES = ["bash", "javascript", "typescript", "json", "yaml", "sql", "java", "python", "xml", "powershell", "none"];
const CODE_LANGUAGE_CHOICES = [...COMMON_LANGUAGES, ...CONFLUENCE_CODE_LANGUAGES.filter((l) => !COMMON_LANGUAGES.includes(l))];

/** Panneaux `> [marqueur Titre]` : libellé et rendu Confluence, par marqueur (cf. macro-types.ts). */
/** Libellé et couleur de chaque panneau ; la macro Confluence vient de `macroForMarker` (macro-types). */
const PANEL_LOOK: Readonly<Record<string, { label: string; color: string }>> = {
  info: { label: "Panneau Info", color: "bleu" },
  success: { label: "Panneau Réussite", color: "vert" },
  warning: { label: "Panneau Avertissement", color: "jaune" },
  error: { label: "Panneau Erreur", color: "rouge" },
  note: { label: "Panneau Note", color: "violet" },
  panel: { label: "Panneau personnalisé", color: "à icône et couleur libres" },
};

/** Panneau personnalisé : icône (`:code_court:` ou emoji) et couleur de fond dans les crochets, au lieu d'un titre. */
const CUSTOM_PANEL_COMPONENT = {
  description: "Blockquote typé `> [panel <icône> <#couleur>]`, ex. `> [panel :triangular_flag: #EFFFD6]` ou `> [panel 🚀]`. Icône et couleur facultatives. Chaque ligne du contenu commence par `> `.",
  confluence: "macro `panel` du nouvel éditeur (icône et couleur de fond)",
  body: ["> [panel ${1::triangular_flag:} ${2:#EFFFD6}]", "> ${0:Contenu}"],
};

/** Ex. `PANEL_INFO.warning` → `{label: "Panneau Avertissement", confluence: "macro `note` (panneau jaune)", title: true}`. */
export const PANEL_INFO: Readonly<Record<string, { label: string; confluence: string; title: boolean }>> = Object.fromEntries(
  PANEL_MARKERS.map((marker) => {
    const { label, color } = PANEL_LOOK[marker] ?? { label: `Panneau ${marker}`, color: "" };
    const macro = macroForMarker(marker);
    const confluence = macro
      ? `macro \`${macro}\` (panneau ${color})`
      : `panneau ${marker} ${color} (extension ADF, sans titre)`;
    return [marker, { label, confluence, title: macro !== undefined }];
  }),
);

const panelComponents: CodocComponent[] = PANEL_MARKERS.map((marker) => {
  const info = PANEL_INFO[marker];
  if (marker === CUSTOM_PANEL_MARKER) {
    return { id: `panel-${marker}`, category: "Panneaux", label: info.label, ...CUSTOM_PANEL_COMPONENT, block: true, selection: "quote" };
  }
  return {
    id: `panel-${marker}`,
    category: "Panneaux",
    label: info.label,
    description: info.title
      ? `Blockquote typé \`> [${marker}]\`. Titre facultatif dans les crochets : \`> [${marker} Mon titre]\`. Chaque ligne du contenu commence par \`> \`.`
      : `Blockquote typé \`> [${marker}]\`. Chaque ligne du contenu commence par \`> \`.`,
    confluence: info.confluence,
    body: [info.title ? `> [${marker}\${1: Titre}]` : `> [${marker}]`, "> ${0:Contenu}"],
    block: true,
    selection: "quote",
  };
});

export const CODOC_COMPONENTS: readonly CodocComponent[] = [
  ...panelComponents,
  {
    id: "expand",
    category: "Panneaux",
    label: "Bloc dépliable",
    description: "Contenu replié sous un titre cliquable : `> [expand Titre]`. Peut contenir d'autres panneaux.",
    confluence: "macro `expand`",
    body: ["> [expand ${1:Titre}]", "> ${0:Contenu}"],
    block: true,
    selection: "quote",
  },
  {
    id: "quote",
    category: "Panneaux",
    label: "Citation",
    description: `Citation native : \`> [${NATIVE_QUOTE_MARKER}]\`. Attention, un \`>\` sans marqueur publie un panneau Info.`,
    confluence: "citation `<blockquote>`",
    body: [`> [${NATIVE_QUOTE_MARKER}]`, "> ${0:Texte cité}"],
    block: true,
    selection: "quote",
  },
  {
    id: "layout-2",
    category: "Mise en page",
    label: "Colonnes (2)",
    description:
      "Section à 2 colonnes, au premier niveau du document (pas dans une liste ni un panneau). " +
      "Les commentaires sont invisibles au rendu Markdown. Largeur : `default`, `wide` ou `full-width`, suivie d'une largeur en px facultative.",
    confluence: "`<ac:layout-section>` à 2 cellules",
    body: [
      `<!-- layout \${1|${choice(layoutTypesWith(2))}|} \${2|${choice(LAYOUT_MODES)}|} -->`,
      "",
      "<!-- column -->",
      "",
      "${3:Colonne 1}",
      "",
      "<!-- column -->",
      "",
      "${0:Colonne 2}",
      "",
      "<!-- /layout -->",
    ],
    block: true,
  },
  {
    id: "layout-3",
    category: "Mise en page",
    label: "Colonnes (3)",
    description: "Section à 3 colonnes, au premier niveau du document. Même syntaxe que les colonnes (2).",
    confluence: "`<ac:layout-section>` à 3 cellules",
    body: [
      `<!-- layout \${1|${choice(layoutTypesWith(3))}|} \${2|${choice(LAYOUT_MODES)}|} -->`,
      "",
      "<!-- column -->",
      "",
      "${3:Colonne 1}",
      "",
      "<!-- column -->",
      "",
      "${4:Colonne 2}",
      "",
      "<!-- column -->",
      "",
      "${0:Colonne 3}",
      "",
      "<!-- /layout -->",
    ],
    block: true,
  },
  {
    id: "toc",
    category: "Mise en page",
    label: "Sommaire",
    description:
      "Sommaire des titres de la page. La liste entre les marqueurs est régénérée à l'enregistrement par l'extension et au pull ; " +
      "le publish l'ignore et pose la macro. Paramètres facultatifs de la macro : `maxLevel=3`, `minLevel=2`, `style=none`, `type=flat`…",
    confluence: "macro `toc`",
    body: ["<!-- toc maxLevel=${1|3,2,4,5,6|} -->", "", "<!-- /toc -->$0"],
    block: true,
  },
  {
    id: "excerpt",
    category: "Mise en page",
    label: "Extrait",
    description: "Contenu réutilisable par la macro « Inclure un extrait » d'autres pages. Nom facultatif : `<!-- excerpt:nom -->`.",
    confluence: "macro `excerpt`",
    body: ["<!-- excerpt${1::nom} -->", "", "${0:Contenu}", "", "<!-- /excerpt -->"],
    block: true,
    selection: "raw",
  },
  {
    id: "status",
    category: "Texte et liens",
    label: "Statut",
    description: `Pastille colorée. Couleurs : ${STATUS_COLOURS.join(", ")}.`,
    confluence: "macro `status`",
    body: [`<span data-confluence-status="\${1|${choice(STATUS_COLOURS)}|}">\${0:Statut}</span>`],
    block: false,
    selection: "raw",
  },
  {
    id: "date",
    category: "Texte et liens",
    label: "Date",
    description: "Date Confluence (pastille calendrier) : `📅 AAAA-MM-JJ`.",
    confluence: "élément `<time>`",
    body: ["📅 ${1:${CURRENT_YEAR}-${CURRENT_MONTH}-${CURRENT_DATE}}"],
    block: false,
  },
  {
    id: "emoticon",
    category: "Texte et liens",
    label: "Émoticône Atlassian",
    description: `Code court Atlassian entre \`:\`. Reconnus : ${ATLASSIAN_EMOJI_NAMES.map((n) => `\`:${n}:\``).join(", ")}. Les emoji Unicode passent tels quels.`,
    confluence: "`<ac:emoticon>`",
    body: [`:\${1|${choice(ATLASSIAN_EMOJI_NAMES)}|}:`],
    block: false,
  },
  {
    id: "colored-text",
    category: "Texte et liens",
    label: "Texte coloré",
    description: "Texte en couleur : seul l'attribut `style=\"color: …\"` est conservé sur un `<span>`.",
    confluence: "`<span style=\"color: …\">`",
    body: ['<span style="color: ${1:#de350b}">${0:texte}</span>'],
    block: false,
    selection: "raw",
  },
  {
    id: "mention",
    category: "Texte et liens",
    label: "Mention utilisateur",
    description: "Mention d'un utilisateur par son accountId Atlassian (visible dans l'URL de son profil).",
    confluence: "`<ac:link><ri:user ri:account-id>`",
    body: ["[@${1:Prénom Nom}](user:${2:accountId})"],
    block: false,
  },
  {
    id: "page-link",
    category: "Texte et liens",
    label: "Lien vers une page Confluence",
    description:
      "Lien vers une page par son titre. Espace facultatif (`confluence-page:Titre` = même espace), ancre facultative (`#Section`). " +
      "Les `<…>` autorisent espaces et crochets dans le titre. Un lien relatif vers un autre `.md` publié fonctionne aussi, " +
      "comme une URL de page du même site (`https://…/wiki/spaces/…/pages/…`), convertie au publish si la page est accessible.",
    confluence: "`<ac:link><ri:page>`",
    body: ["[${1:libellé}](<confluence-page://${2:ESPACE}/${3:Titre de la page}>)"],
    block: false,
  },
  {
    id: "image",
    category: "Texte et liens",
    label: "Image",
    description:
      "Image du dossier d'images de la page, publiée en pièce jointe. Seule dans son paragraphe : centrée ; dans du texte : en ligne. " +
      "Un `.drawio` du même nom à côté du PNG est republié en diagramme draw.io.",
    confluence: "`<ac:image>` + pièce jointe",
    body: ["![${1:description}](${2:img/}${3:image.png})"],
    block: false,
  },
  {
    id: "attachment",
    category: "Texte et liens",
    label: "Pièce jointe",
    description: "Lien vers un fichier (PDF, Excel…) du dossier d'images de la page, publié en pièce jointe avec aperçu.",
    confluence: "macro `view-file`",
    body: ["[${1:document.pdf}](${2:img/}$1)"],
    block: false,
  },
  {
    id: "task-list",
    category: "Blocs",
    label: "Liste de tâches",
    description: "Cases à cocher : `- [ ]` à faire, `- [x]` fait.",
    confluence: "`<ac:task-list>`",
    body: ["- [ ] ${1:Tâche à faire}", "- [x] ${0:Tâche terminée}"],
    block: true,
  },
  {
    id: "code",
    category: "Blocs",
    label: "Bloc de code",
    description: `Macro code avec numéros de ligne. Langages Confluence : ${CONFLUENCE_CODE_LANGUAGES.join(", ")}. Alias acceptés (ex. \`ts\` → typescript) ; langage inconnu → \`none\`.`,
    confluence: "macro `code`",
    body: [`\`\`\`\${1|${choice(CODE_LANGUAGE_CHOICES)}|}`, "${0:code}", "```"],
    block: true,
    selection: "raw",
  },
  {
    id: "mermaid",
    category: "Blocs",
    label: "Diagramme Mermaid",
    description:
      "Diagramme Mermaid converti en diagramme draw.io éditable dans Confluence. Déclarez chaque nœud (`A[\"libellé\"]`) avant de le relier.",
    confluence: "macro draw.io + pièce jointe `.drawio`",
    body: ["```mermaid", "flowchart LR", '  A["${1:Début}"]', '  B["${2:Fin}"]', "  A --> B$0", "```"],
    block: true,
  },
  {
    id: "openapi",
    category: "Blocs",
    label: "Swagger (OpenAPI)",
    description:
      "Définition OpenAPI (YAML ou JSON) affichée par l'extension « Open API (Swagger) Integration for Confluence ». " +
      "Réglages facultatifs après le langage, ex. `doc-expansion=list` ; `swagger` accepté en alias.",
    confluence: "extension swagger (Open API Integration)",
    body: [
      "```openapi",
      "${0:openapi: 3.0.3",
      "info:",
      "  title: Mon API",
      "  version: 1.0.0",
      "paths:",
      "  /exemples:",
      "    get:",
      "      summary: Lister les exemples",
      "      responses:",
      "        '200':",
      "          description: OK}",
      "```",
    ],
    block: true,
    selection: "raw",
  },
  {
    id: "jira-issue",
    category: "Jira et rapports",
    label: "Ticket Jira",
    description:
      "Lien dont le texte est exactement la clé du ticket et l'URL contient `/browse/`. " +
      "Nécessite `jira.serverId` (ou `jira.server`) dans codoc.yaml, sinon simple lien.",
    confluence: "macro `jira`",
    body: ["[${1:PROJ-123}](${2:https://jira.example.com}/browse/$1)"],
    block: false,
  },
  {
    id: "jira-chart",
    category: "Jira et rapports",
    label: "Graphique Jira",
    description:
      "Graphique Jira dynamique (créés vs résolus par défaut). `jql` et `serverId` obligatoires ; JSON invalide → bloc laissé tel quel. " +
      "Aperçu local facultatif : `<!-- jira-chart-preview -->` suivi d'une image juste avant le bloc.",
    confluence: "macro `jirachart`",
    body: [
      "```jira-chart",
      "{",
      '  "jql": "${1:project = PROJ}",',
      '  "serverId": "${2:serverId}",',
      `  "periodName": "\${3|${choice(JIRA_CHART_PERIODS)}|}",`,
      '  "daysprevious": ${4:180}',
      "}",
      "```",
    ],
    block: true,
  },
  {
    id: "eazybi-report",
    category: "Jira et rapports",
    label: "Rapport eazyBI",
    description:
      "Rapport eazyBI dynamique. `accountId` et `reportId` obligatoires ; options : selectedPages, height, showHeader, showBorder, enableExport… " +
      "Aperçu local facultatif : `<!-- eazybi-preview -->` suivi d'une image juste avant le bloc.",
    confluence: "macro `jira-report-gadget`",
    body: ["```eazybi-report", "{", '  "accountId": "${1:accountId}",', '  "reportId": "${2:reportId}",', '  "height": ${3:450}', "}", "```"],
    block: true,
  },
];

/** Blocs de code spéciaux (traités avant la macro code). */
export const SPECIAL_CODE_BLOCKS: Readonly<Record<string, string>> = {
  mermaid: "Diagramme Mermaid → macro draw.io",
  openapi: "Définition OpenAPI / Swagger (YAML ou JSON) → extension swagger",
  "jira-chart": "Graphique Jira (JSON) → macro `jirachart`",
  "eazybi-report": "Rapport eazyBI (JSON) → macro `jira-report-gadget`",
};

/** Langage d'un bloc de code tel que publié : `{confluence: "typescript", known: true}` pour `ts`. */
export function describeCodeLanguage(lang: string): { confluence: string; known: boolean } {
  const normalized = lang.trim().toLowerCase();
  const mapped = CODE_LANGUAGE_ALIASES[normalized] ?? normalized;
  const known = CONFLUENCE_CODE_LANGUAGES.includes(mapped);
  return { confluence: known ? mapped : "none", known };
}

/** Commentaires HTML porteurs de sens pour codoc. */
export const CODOC_COMMENT_MARKERS: ReadonlyArray<{ marker: string; description: string }> = [
  { marker: "layout two_equal", description: "Ouvre une section en colonnes (type, largeur, px)" },
  { marker: "column", description: "Début d'une colonne dans une section" },
  { marker: "/layout", description: "Ferme la section en colonnes" },
  { marker: "excerpt", description: "Début d'un extrait (`excerpt:nom` pour le nommer)" },
  { marker: "/excerpt", description: "Fin de l'extrait" },
  { marker: "jira-chart-preview", description: "L'image suivante est l'aperçu local du bloc jira-chart (retirée au publish)" },
  { marker: "eazybi-preview", description: "L'image suivante est l'aperçu local du bloc eazybi-report (retirée au publish)" },
];

/**
 * Développe un snippet avec ses valeurs par défaut (premier choix, défauts, miroirs) - texte qu'obtient l'auteur
 * en validant chaque placeholder sans rien taper. Variables inconnues de `variables` : leur défaut, sinon "".
 */
export function expandSnippet(body: string, variables: Readonly<Record<string, string>> = {}): string {
  const values = new Map<string, string>();
  let i = 0;

  const parse = (stopAt?: string): string => {
    let out = "";
    while (i < body.length) {
      const c = body[i];
      if (stopAt?.includes(c)) return out;
      if (c === "\\" && i + 1 < body.length && "$}\\,|".includes(body[i + 1])) {
        out += body[i + 1];
        i += 2;
      } else if (c === "$") {
        out += parseDollar();
      } else {
        out += c;
        i++;
      }
    }
    return out;
  };

  const parseDollar = (): string => {
    const simple = body.slice(i).match(/^\$(\d+|[A-Z_][A-Z0-9_]*)/);
    if (simple) {
      i += simple[0].length;
      return resolve(simple[1], undefined);
    }
    if (body[i + 1] !== "{") {
      i++;
      return "$";
    }
    const name = body.slice(i + 2).match(/^(\d+|[A-Z_][A-Z0-9_]*)/)?.[1];
    if (!name) {
      i++;
      return "$";
    }
    i += 2 + name.length;
    let value: string | undefined;
    if (body[i] === ":") {
      i++;
      value = parse("}");
    } else if (body[i] === "|") {
      i++;
      const first = parse(",|");
      while (i < body.length && body[i] !== "|") {
        i++;
        parse(",|");
      }
      i++; // `|`
      value = first;
    }
    i++; // `}`
    return resolve(name, value);
  };

  const resolve = (name: string, fallback: string | undefined): string => {
    if (/^\d+$/.test(name)) {
      if (fallback !== undefined && !values.has(name)) values.set(name, fallback);
      return values.get(name) ?? fallback ?? "";
    }
    return variables[name] ?? fallback ?? "";
  };

  return parse();
}

/** Échappe un texte littéral (ex. sélection) pour l'insérer dans un snippet. */
export const escapeSnippetText = (text: string): string => text.replace(/[\\$}]/g, (c) => `\\${c}`);
