// Utilitaires VS Code communs à l'éditeur de merge codoc (merge-editor.ts) et à la liste des docs en conflit
// (merge-list-editor.ts) : page de la webview, onglets, écriture du fichier, confirmation de « Terminer ».
import { randomBytes } from "node:crypto";
import * as vscode from "vscode";

interface Page {
  /** Feuilles de style de `media/`. */
  styles: string[];
  /** Script de `dist/`. */
  script: string;
  bodyClass?: string;
  /** Sources de la CSP en plus des styles, polices et du script (images…). */
  sources?: string[];
  /** Dossiers lisibles par la page en plus de `media/` et `dist/`. */
  roots?: vscode.Uri[];
}

/** Options et HTML de la page d'un éditeur : `<div id="doc">` rempli par son script. */
export function initPage(webview: vscode.Webview, extensionUri: vscode.Uri, page: Page): void {
  webview.options = {
    enableScripts: true,
    localResourceRoots: [vscode.Uri.joinPath(extensionUri, "media"), vscode.Uri.joinPath(extensionUri, "dist"), ...(page.roots ?? [])],
  };
  const nonce = randomBytes(16).toString("base64");
  const asset = (...path: string[]) => webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, ...path));
  const csp = [
    "default-src 'none'",
    ...(page.sources ?? []),
    `style-src ${webview.cspSource} 'unsafe-inline'`,
    `font-src ${webview.cspSource}`,
    `script-src 'nonce-${nonce}'`,
  ].join("; ");
  const styles = page.styles.map((name) => `<link rel="stylesheet" href="${asset("media", name)}">`).join("\n");
  webview.html = `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
${styles}
</head>
<body${page.bodyClass ? ` class="${page.bodyClass}"` : ""}>
<div id="doc"></div>
<script nonce="${nonce}" src="${asset("dist", page.script)}"></script>
</body>
</html>`;
}

/** Fichier d'un onglet texte ou d'éditeur personnalisé. */
export function tabUri(tab: vscode.Tab | undefined): vscode.Uri | undefined {
  const input = tab?.input;
  return input instanceof vscode.TabInputCustom || input instanceof vscode.TabInputText ? input.uri : undefined;
}

/** Onglet d'éditeur personnalisé ouvert sur le fichier `key` (`uri.toString()`). */
export const customEditorTab = (key: string) =>
  vscode.window.tabGroups.all.flatMap((g) => g.tabs).find((t) => t.input instanceof vscode.TabInputCustom && t.input.uri.toString() === key);

/** Ferme les onglets (texte ou éditeur personnalisé) des fichiers `keys` (`uri.toString()`). */
export async function closeTabsOf(keys: ReadonlySet<string>): Promise<void> {
  const tabs = vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter((t) => keys.has(tabUri(t)?.toString() ?? ""));
  await vscode.window.tabGroups.close(tabs);
}

/** Remplace tout le texte du document puis l'enregistre. */
export async function saveText(document: vscode.TextDocument, text: string): Promise<void> {
  const edit = new vscode.WorkspaceEdit();
  edit.replace(document.uri, new vscode.Range(0, 0, document.lineCount, 0), text);
  await vscode.workspace.applyEdit(edit);
  await document.save();
}

/** « Terminer » malgré ce qui reste à résoudre : demande modale, vrai si confirmé. */
export async function confirmFinish(message: string): Promise<boolean> {
  return !!(await vscode.window.showWarningMessage(message, { modal: true }, "Terminer quand même"));
}
