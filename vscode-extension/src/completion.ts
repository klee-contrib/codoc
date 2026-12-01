import * as vscode from "vscode";

import {
  CODOC_COMMENT_MARKERS,
  CODOC_COMPONENTS,
  PANEL_INFO,
  SPECIAL_CODE_BLOCKS,
  STATUS_COLOURS,
} from "../../src/services/conversion/shared/component-catalog.js";
import { ATLASSIAN_EMOJI_NAMES } from "../../src/services/conversion/shared/emoticons.js";
import { CODE_LANGUAGE_ALIASES, CONFLUENCE_CODE_LANGUAGES } from "../../src/services/conversion/markdownToConfluence/languages.js";
import { LAYOUT_CELL_COUNTS, LAYOUT_MODES } from "../../src/services/conversion/shared/layouts.js";
import { componentDoc } from "./docs.js";
import { isInsideCodeBlock } from "./markdown-lines.js";

export const COMPLETION_TRIGGERS = ["/", "[", ":", "`", " ", '"', "-"];

const component = (id: string) => CODOC_COMPONENTS.find((c) => c.id === id)!;

type Item = vscode.CompletionItem;

/** Plage de remplacement : `length` caractères avant le curseur, plus le texte auto-fermé juste après s'il correspond. */
function rangeBefore(position: vscode.Position, length: number, after = "", closing?: string): vscode.Range {
  const extra = closing && after.startsWith(closing) ? closing.length : 0;
  return new vscode.Range(position.translate(0, -length), position.translate(0, extra));
}

function item(label: string, kind: vscode.CompletionItemKind, range: vscode.Range, insert: string | vscode.SnippetString, sort: number): Item {
  const it = new vscode.CompletionItem(label, kind);
  it.insertText = insert;
  it.range = range;
  it.sortText = String(sort).padStart(3, "0");
  return it;
}

/** `/` en début de ligne : tous les composants (façon « commande slash »). */
function slashItems(prefix: string, position: vscode.Position): Item[] | undefined {
  const m = prefix.match(/^\s*(\/[\w-]*)$/);
  if (!m) return undefined;
  const range = rangeBefore(position, m[1].length);
  return CODOC_COMPONENTS.map((c, i) => {
    const it = item(c.label, vscode.CompletionItemKind.Snippet, range, new vscode.SnippetString(c.body.join("\n")), i);
    it.filterText = `/${c.label} ${c.id}`;
    it.detail = `Codoc · ${c.category}`;
    it.documentation = componentDoc(c);
    return it;
  });
}

/** `> [` : marqueurs de panneau, expand, quote. */
function panelMarkerItems(prefix: string, after: string, position: vscode.Position): Item[] | undefined {
  const m = prefix.match(/^(\s*(?:>\s*)+)\[(\w*)$/);
  if (!m) return undefined;
  const [, quote, word] = m;
  const range = rangeBefore(position, word.length, after, "]");
  const next = `\n${quote.trimEnd()} $0`;
  const entries: Array<[string, string, string]> = [
    ...Object.entries(PANEL_INFO).map(([marker, info]): [string, string, string] => [
      marker,
      info.title ? `${marker}\${1: Titre}]${next}` : `${marker}]${next}`,
      `panel-${marker}`,
    ]),
    ["expand", `expand \${1:Titre}]${next}`, "expand"],
    ["quote", `quote]${next}`, "quote"],
  ];
  return entries.map(([marker, snippet, id], i) => {
    const c = component(id);
    const it = item(marker, vscode.CompletionItemKind.EnumMember, range, new vscode.SnippetString(snippet), i);
    it.detail = `${c.label} → ${c.confluence.replace(/`/g, "")}`;
    it.documentation = componentDoc(c);
    return it;
  });
}

/** `:` : émoticônes Atlassian. */
function emoticonItems(prefix: string, after: string, position: vscode.Position): Item[] | undefined {
  const m = prefix.match(/(?<![\w:]):([a-z_]*)$/);
  if (!m) return undefined;
  const range = rangeBefore(position, m[1].length, after, ":");
  return ATLASSIAN_EMOJI_NAMES.map((name, i) => {
    const it = item(`:${name}:`, vscode.CompletionItemKind.Value, range, `${name}:`, i);
    it.filterText = name;
    it.detail = "Émoticône Atlassian → <ac:emoticon>";
    return it;
  });
}

/** Ouverture de bloc de code : langages Confluence, alias et blocs spéciaux. */
function codeLanguageItems(prefix: string, position: vscode.Position): Item[] | undefined {
  const m = prefix.match(/^\s{0,3}(?:`{3,}|~{3,})([\w#+-]*)$/);
  if (!m) return undefined;
  const range = rangeBefore(position, m[1].length);
  const special = Object.entries(SPECIAL_CODE_BLOCKS).map(([lang, text], i) => {
    const it = item(lang, vscode.CompletionItemKind.Module, range, lang, i);
    it.detail = text.replace(/`/g, "");
    const c = CODOC_COMPONENTS.find((x) => x.id === lang);
    if (c) it.documentation = componentDoc(c);
    return it;
  });
  const natives = CONFLUENCE_CODE_LANGUAGES.map((lang, i) => {
    const it = item(lang, vscode.CompletionItemKind.Keyword, range, lang, 100 + i);
    it.detail = "Macro code Confluence";
    return it;
  });
  const aliases = Object.entries(CODE_LANGUAGE_ALIASES).map(([alias, lang], i) => {
    const it = item(alias, vscode.CompletionItemKind.Keyword, range, alias, 200 + i);
    it.detail = `Macro code Confluence (publié en ${lang})`;
    return it;
  });
  return [...special, ...natives, ...aliases];
}

/** Commentaires codoc : `<!-- layout …`, type et largeur de section, colonnes, extraits, aperçus. */
function commentItems(prefix: string, after: string, position: vscode.Position): Item[] | undefined {
  const closing = /^\s*-->/.test(after) ? "" : " -->";

  const mode = prefix.match(/<!--\s*layout\s+[\w-]+\s+([\w-]*)$/);
  if (mode) {
    const range = rangeBefore(position, mode[1].length);
    return LAYOUT_MODES.map((m, i) => {
      const it = item(m, vscode.CompletionItemKind.EnumMember, range, m, i);
      it.detail = "Largeur de la section (ac:breakout-mode), suivie d'une largeur en px facultative";
      return it;
    });
  }

  const type = prefix.match(/<!--\s*layout\s+([\w-]*)$/);
  if (type) {
    const range = rangeBefore(position, type[1].length);
    return Object.entries(LAYOUT_CELL_COUNTS).map(([t, cells], i) => {
      const it = item(t, vscode.CompletionItemKind.EnumMember, range, t, i);
      it.detail = `Section à ${cells} colonne${cells > 1 ? "s" : ""}`;
      return it;
    });
  }

  const marker = prefix.match(/<!--\s*([\w/:-]*)$/);
  if (!marker) return undefined;
  const range = rangeBefore(position, marker[1].length);
  const markers = CODOC_COMMENT_MARKERS.map(({ marker: name, description }, i) => {
    const snippet = name.startsWith("layout ")
      ? `layout \${1|${Object.keys(LAYOUT_CELL_COUNTS).join(",")}|}${closing}`
      : name === "excerpt"
        ? `excerpt\${1::nom}${closing}`
        : `${name}${closing}`;
    const it = item(name.split(" ")[0], vscode.CompletionItemKind.Keyword, range, new vscode.SnippetString(snippet), i);
    it.detail = `Codoc · ${description.replace(/`/g, "")}`;
    return it;
  });
  return markers;
}

/** `data-confluence-status="` : couleurs de statut. */
function statusColourItems(prefix: string, position: vscode.Position): Item[] | undefined {
  const m = prefix.match(/data-confluence-status="([A-Za-z]*)$/);
  if (!m) return undefined;
  const range = rangeBefore(position, m[1].length);
  return STATUS_COLOURS.map((colour, i) => {
    const it = item(colour, vscode.CompletionItemKind.Color, range, colour, i);
    it.detail = "Couleur de la macro status";
    return it;
  });
}

export const completionProvider: vscode.CompletionItemProvider = {
  provideCompletionItems(document, position) {
    const text = document.lineAt(position.line).text;
    const prefix = text.slice(0, position.character);
    const after = text.slice(position.character);
    if (isInsideCodeBlock(document, position.line)) return undefined;

    return (
      codeLanguageItems(prefix, position) ??
      slashItems(prefix, position) ??
      panelMarkerItems(prefix, after, position) ??
      commentItems(prefix, after, position) ??
      statusColourItems(prefix, position) ??
      emoticonItems(prefix, after, position)
    );
  },
};
