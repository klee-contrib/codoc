import * as vscode from "vscode";

import {
  CODOC_COMPONENTS,
  COMPONENT_CATEGORIES,
  type CodocComponent,
  escapeSnippetText,
} from "../../src/services/conversion/shared/component-catalog.js";
import { isBlankLine } from "./markdown-lines.js";

/**
 * Corps du snippet à insérer : sélection reprise comme contenu (`${0:…}`), lignes vides ajoutées autour
 * d'un composant bloc pour qu'il ne se colle pas au paragraphe voisin.
 */
function snippetFor(c: CodocComponent, document: vscode.TextDocument, selection: vscode.Selection): string {
  let body = c.body.join("\n");
  const selected = document.getText(selection);
  if (selected && c.selection) {
    const content = c.selection === "quote" ? selected.replace(/\r?\n/g, "\n> ") : selected;
    body = body.replace(/\$\{0:[^}]*\}/, `${escapeSnippetText(content)}$0`);
  }
  if (!c.block) return body;

  const { start, end } = selection;
  const before = document.lineAt(start.line).text.slice(0, start.character);
  const after = document.lineAt(end.line).text.slice(end.character);
  const prefix = before.trim() ? "\n\n" : isBlankLine(document, start.line - 1) ? "" : "\n";
  const suffix = after.trim() ? "\n\n" : isBlankLine(document, end.line + 1) ? "" : "\n";
  return `${prefix}${body}${suffix}`;
}

export async function insertComponent(c: CodocComponent): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) return;
  const snippet = snippetFor(c, editor.document, editor.selection);
  await editor.insertSnippet(new vscode.SnippetString(snippet), editor.selection);
}

type ComponentPick = vscode.QuickPickItem & { component?: CodocComponent };

/** Liste de tous les composants, groupés par catégorie, puis insertion. */
export async function pickAndInsertComponent(): Promise<void> {
  const items: ComponentPick[] = COMPONENT_CATEGORIES.flatMap((category) => [
    { label: category, kind: vscode.QuickPickItemKind.Separator },
    ...CODOC_COMPONENTS.filter((c) => c.category === category).map((c) => ({
      label: c.label,
      description: c.confluence.replace(/`/g, ""),
      detail: c.description.replace(/`/g, ""),
      component: c,
    })),
  ]);
  const picked = await vscode.window.showQuickPick(items, {
    title: "Codoc : insérer un composant Confluence",
    placeHolder: "Panneau, colonnes, statut, ticket Jira…",
    matchOnDescription: true,
  });
  if (picked?.component) await insertComponent(picked.component);
}
