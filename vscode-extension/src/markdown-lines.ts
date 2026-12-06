import type * as vscode from "vscode";

const FENCE_RE = /^\s{0,3}(`{3,}|~{3,})/;

/** Ligne d'ouverture ou de fermeture d'un bloc de code : `{fence: "```", info: "ts"}`. */
export function parseFence(text: string): { fence: string; info: string } | undefined {
  const m = text.match(FENCE_RE);
  return m ? { fence: m[1], info: text.slice(m.index! + m[0].length).trim() } : undefined;
}

/** La ligne `line` est-elle dans le corps d'un bloc de code (ouverture/fermeture exclues) ? */
export function isInsideCodeBlock(document: vscode.TextDocument, line: number): boolean {
  let open: string | undefined;
  for (let i = 0; i < line; i++) {
    const fence = parseFence(document.lineAt(i).text);
    if (!fence) continue;
    if (!open) open = fence.fence;
    else if (fence.fence[0] === open[0] && fence.fence.length >= open.length && !fence.info) open = undefined;
  }
  return open !== undefined;
}

/** Ligne vide (ou absente) ? */
export const isBlankLine = (document: vscode.TextDocument, line: number): boolean =>
  line < 0 || line >= document.lineCount || document.lineAt(line).isEmptyOrWhitespace;
