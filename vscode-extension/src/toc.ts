// Sommaire codoc (`<!-- toc -->` … `<!-- /toc -->`) : génération à la demande et mise à jour à l'enregistrement.
// Même calcul que l'éditeur visuel (`updateToc` du moteur) ; insertion et remplissage en une seule modification.
import * as vscode from "vscode";

import { refreshToc } from "../../src/services/conversion/shared/toc.js";
import { updateToc } from "./editor/engine.js";
import { diffLines, type LineEdit } from "./editor/line-edits.js";
import { toTextEdit, toWorkspaceEdit } from "./editor/text-edits.js";

const UPDATE_ON_SAVE = "toc.updateOnSave";

const linesOf = (document: vscode.TextDocument): string[] => document.getText().replace(/\r\n/g, "\n").split("\n");

/** Sommaires existants remis à jour, ou `undefined` s'il n'y a rien à changer. */
function refreshEdit(document: vscode.TextDocument): LineEdit | undefined {
  const lines = linesOf(document);
  const edit = diffLines(lines, refreshToc(lines.join("\n")).split("\n"));
  return edit.start === edit.end && !edit.lines.length ? undefined : edit;
}

/** Commande « Codoc : Générer / mettre à jour le sommaire » (insertion à la ligne du curseur s'il n'y en a pas). */
export async function generateToc(): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.document.languageId !== "markdown") return;
  const edit = updateToc(linesOf(editor.document), editor.selection.active.line);
  if (edit) await vscode.workspace.applyEdit(toWorkspaceEdit(editor.document, edit));
}

/** Met à jour les sommaires existants à l'enregistrement (réglage `codoc.toc.updateOnSave`). */
export function updateTocOnSave(event: vscode.TextDocumentWillSaveEvent): void {
  const { document } = event;
  if (document.languageId !== "markdown") return;
  if (!vscode.workspace.getConfiguration("codoc", document).get<boolean>(UPDATE_ON_SAVE, true)) return;
  const edit = refreshEdit(document);
  if (edit) event.waitUntil(Promise.resolve([toTextEdit(document, edit)]));
}
