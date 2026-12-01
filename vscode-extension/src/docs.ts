import * as vscode from "vscode";

import { type CodocComponent, expandSnippet } from "../../src/services/conversion/shared/component-catalog.js";

const EXAMPLE_VARIABLES = { CURRENT_YEAR: "2024", CURRENT_MONTH: "01", CURRENT_DATE: "15" };

/** Texte Markdown d'exemple (snippet développé avec ses valeurs par défaut). */
export const componentExample = (c: CodocComponent): string => expandSnippet(c.body.join("\n"), EXAMPLE_VARIABLES);

/** Documentation d'un composant : rendu Confluence, explication, exemple. */
export function componentDoc(c: CodocComponent): vscode.MarkdownString {
  const md = new vscode.MarkdownString();
  md.appendMarkdown(`**${c.label}** → ${c.confluence}\n\n${c.description}\n\n`);
  md.appendCodeblock(componentExample(c), "markdown");
  return md;
}

/** Documentation courte (titre + texte), ex. pour un langage ou un marqueur. */
export function shortDoc(title: string, text = "", warning = false): vscode.MarkdownString {
  return new vscode.MarkdownString(`${warning ? "⚠️ " : ""}**${title}**${text ? `\n\n${text}` : ""}`);
}
