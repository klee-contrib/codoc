import * as vscode from "vscode";

import {
  CODOC_COMMENT_MARKERS,
  CODOC_COMPONENTS,
  PANEL_INFO,
  SPECIAL_CODE_BLOCKS,
  STATUS_COLOURS,
  describeCodeLanguage,
} from "../../src/services/conversion/shared/component-catalog.js";
import { isAtlassianEmoji } from "../../src/services/conversion/shared/emoticons.js";
import { LAYOUT_CELL_COUNTS, LAYOUT_MODES } from "../../src/services/conversion/shared/layouts.js";
import { componentDoc, shortDoc } from "./docs.js";
import { isInsideCodeBlock, parseFence } from "./markdown-lines.js";

const component = (id: string) => CODOC_COMPONENTS.find((c) => c.id === id)!;

type HoverRule = {
  re: RegExp;
  doc: (m: RegExpExecArray, document: vscode.TextDocument, line: number) => vscode.MarkdownString | undefined;
};

/** Survols sur une ligne de texte (hors bloc de code) : la première correspondance couvrant le curseur gagne. */
const RULES: HoverRule[] = [
  {
    // En-tête de panneau `> [warning Titre]`
    re: /^\s*(?:>\s*)+\[(\w+)(?: [^\]\n]*)?\]/g,
    doc: ([, marker]) => {
      const m = marker.toLowerCase();
      if (PANEL_INFO[m]) return componentDoc(component(`panel-${m}`));
      if (m === "tip") return shortDoc("Ancien marqueur `[tip]`", "Accepté, équivalent de `[success]` (panneau vert).");
      if (m === "expand" || m === "quote") return componentDoc(component(m));
      return shortDoc(
        `Marqueur inconnu \`[${marker}]\``,
        `Le blockquote sera publié en panneau Info et \`[${marker}]\` restera dans le texte. Marqueurs : ${[...Object.keys(PANEL_INFO), "expand", "quote"].map((x) => `\`[${x}]\``).join(", ")}.`,
        true,
      );
    },
  },
  {
    // Blockquote sans marqueur (première ligne seulement)
    re: /^\s*>(?!\s*>*\s*\[\w+)/g,
    doc: (_m, document, line) =>
      line > 0 && /^\s*>/.test(document.lineAt(line - 1).text)
        ? undefined
        : shortDoc("Blockquote sans marqueur → panneau Info", "Pour une citation Confluence native, écrivez `> [quote]`."),
  },
  {
    re: /<!--\s*layout\s+([\w-]+)(?:\s+([\w-]+))?(?:\s+(\d+))?\s*-->/g,
    doc: ([, type, mode]) => {
      const cells = LAYOUT_CELL_COUNTS[type];
      if (!cells) return shortDoc(`Type de section inconnu \`${type}\``, `Types : ${Object.keys(LAYOUT_CELL_COUNTS).map((t) => `\`${t}\``).join(", ")}.`, true);
      if (mode && !LAYOUT_MODES.includes(mode)) return shortDoc(`Largeur inconnue \`${mode}\``, `Largeurs : ${LAYOUT_MODES.map((m) => `\`${m}\``).join(", ")}.`, true);
      const doc = componentDoc(component(cells >= 3 ? "layout-3" : "layout-2"));
      doc.appendMarkdown(`\n\n\`${type}\` : ${cells} colonne${cells > 1 ? "s" : ""}.`);
      return doc;
    },
  },
  {
    re: /<!--\s*(column|\/layout|excerpt(?::[\w-]+)?|\/excerpt|jira-chart-preview|eazybi-preview)\s*-->/g,
    doc: ([, marker]) => {
      const name = marker.startsWith("excerpt") ? "excerpt" : marker;
      if (name === "excerpt") return componentDoc(component("excerpt"));
      const info = CODOC_COMMENT_MARKERS.find((x) => x.marker === name);
      return info ? shortDoc(`Codoc : \`<!-- ${name} -->\``, info.description) : undefined;
    },
  },
  {
    re: /<span[^>]*\sdata-confluence-status="([^"]*)"[^>]*>/g,
    doc: ([, colour]) => {
      const doc = componentDoc(component("status"));
      if (!STATUS_COLOURS.some((c) => c.toLowerCase() === colour.toLowerCase())) {
        doc.appendMarkdown(`\n\n⚠️ Couleur \`${colour}\` inconnue de Confluence.`);
      }
      return doc;
    },
  },
  { re: /<span[^>]*\sstyle="[^"]*\bcolor\b[^"]*"[^>]*>/g, doc: () => componentDoc(component("colored-text")) },
  { re: /📅\s*\d{4}-\d{2}-\d{2}/g, doc: () => componentDoc(component("date")) },
  { re: /\[@[^\]]*\]\(user:[^)]*\)/g, doc: () => componentDoc(component("mention")) },
  { re: /\[[^\]]*\]\(<?confluence-page:[^)]*\)/g, doc: () => componentDoc(component("page-link")) },
  {
    re: /\[([^\]]*)\]\([^)\s]*\/browse\/[^)\s]*\)/g,
    doc: ([, text]) =>
      /^[A-Z][A-Z0-9]*-\d+$/.test(text.trim())
        ? componentDoc(component("jira-issue"))
        : shortDoc("Lien Jira simple", "Pour une macro `jira`, le texte du lien doit être exactement la clé du ticket (ex. `PROJ-123`)."),
  },
  {
    re: /(?<![\w:]):([a-z_]+):(?![\w:])/g,
    doc: ([, name]) =>
      isAtlassianEmoji(name)
        ? shortDoc(`Émoticône Atlassian \`:${name}:\``, "Publiée en `<ac:emoticon>`.")
        : undefined,
  },
];

function codeFenceHover(text: string): vscode.MarkdownString | undefined {
  const fence = parseFence(text);
  if (!fence) return undefined;
  const lang = fence.info.split(/\s+/)[0];
  if (!lang) return shortDoc("Bloc de code sans langage", "Publié en macro `code` avec le langage `none`.");
  const special = SPECIAL_CODE_BLOCKS[lang];
  if (special) return componentDoc(component(lang));
  const { confluence, known } = describeCodeLanguage(lang);
  return known
    ? shortDoc(`Macro code : \`${confluence}\``, confluence !== lang.toLowerCase() ? `\`${lang}\` est un alias de \`${confluence}\`.` : "")
    : shortDoc(`Langage \`${lang}\` inconnu de Confluence`, "Publié avec le langage `none` (pas de coloration).", true);
}

export const hoverProvider: vscode.HoverProvider = {
  provideHover(document, position) {
    const { line } = position;
    const text = document.lineAt(line).text;

    if (isInsideCodeBlock(document, line)) {
      return undefined;
    }
    const fence = parseFence(text);
    if (fence) {
      const doc = codeFenceHover(text);
      return doc ? new vscode.Hover(doc, document.lineAt(line).range) : undefined;
    }

    for (const rule of RULES) {
      rule.re.lastIndex = 0;
      for (let m = rule.re.exec(text); m; m = rule.re.exec(text)) {
        const start = m.index;
        const end = start + m[0].length;
        if (position.character < start || position.character > end) continue;
        const doc = rule.doc(m, document, line);
        if (doc) return new vscode.Hover(doc, new vscode.Range(line, start, line, end));
      }
    }
    return undefined;
  },
};
