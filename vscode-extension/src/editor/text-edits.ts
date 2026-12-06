// Modification de lignes du moteur (LineEdit) → modification VS Code.
import * as vscode from "vscode";

import type { LineEdit } from "./line-edits.js";

/** Remplacement de lignes → TextEdit (fin de fichier sans saut de ligne final comprise). */
export function toTextEdit(document: vscode.TextDocument, edit: LineEdit): vscode.TextEdit {
  const eol = document.eol === vscode.EndOfLine.CRLF ? "\r\n" : "\n";
  const count = document.lineCount;
  const docEnd = document.lineAt(count - 1).range.end;
  if (edit.start >= count) return vscode.TextEdit.replace(new vscode.Range(docEnd, docEnd), edit.lines.map((l) => eol + l).join(""));
  if (edit.end < count) return vscode.TextEdit.replace(new vscode.Range(edit.start, 0, edit.end, 0), edit.lines.map((l) => l + eol).join(""));
  if (edit.lines.length || edit.start === 0) return vscode.TextEdit.replace(new vscode.Range(new vscode.Position(edit.start, 0), docEnd), edit.lines.join(eol));
  return vscode.TextEdit.replace(new vscode.Range(document.lineAt(edit.start - 1).range.end, docEnd), "");
}

export function toWorkspaceEdit(document: vscode.TextDocument, edit: LineEdit): vscode.WorkspaceEdit {
  const { range, newText } = toTextEdit(document, edit);
  const workspaceEdit = new vscode.WorkspaceEdit();
  workspaceEdit.replace(document.uri, range, newText);
  return workspaceEdit;
}
