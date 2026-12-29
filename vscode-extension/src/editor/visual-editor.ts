// Éditeur visuel codoc : éditeur personnalisé (webview) des fichiers Markdown, rendu comme dans Confluence et
// modifiable en place (blocs, composants, tableaux, tâches). Le TextDocument reste la source : chaque action
// devient une modification de lignes (WorkspaceEdit), avec annuler/rétablir, état « modifié » et
// synchronisation avec l'éditeur texte ouvert à côté.
import { randomBytes } from "node:crypto";
import * as vscode from "vscode";

import { drawioPathOf, isLocalPng } from "./diagram-src.js";
import { EditorSession, type EditMessage, isEditMessage } from "./engine.js";
import { diffLines } from "./line-edits.js";
import { toWorkspaceEdit } from "./text-edits.js";
import type { HostMessage, WebviewMessage } from "./protocol.js";

export const VIEW_TYPE = "codoc.visualEditor";

class VisualEditorProvider implements vscode.CustomTextEditorProvider {
  constructor(private readonly extensionUri: vscode.Uri) {}

  async resolveCustomTextEditor(document: vscode.TextDocument, panel: vscode.WebviewPanel): Promise<void> {
    const webview = panel.webview;
    const docDir = vscode.Uri.joinPath(document.uri, "..");
    webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, "media"), vscode.Uri.joinPath(this.extensionUri, "dist"), docDir, ...(vscode.workspace.workspaceFolders ?? []).map((f) => f.uri)],
    };
    webview.html = this.shell(webview);

    let timer: NodeJS.Timeout | undefined;
    const session = new EditorSession({
      text: () => document.getText(),
      version: () => document.version,
      base: () => `${webview.asWebviewUri(docDir).toString()}/`,
      resolveRelative(src) {
        const [path] = src.split(/[?#]/);
        return webview.asWebviewUri(vscode.Uri.joinPath(docDir, decodeURIComponent(path))).toString();
      },
      post: (message) => void webview.postMessage(message),
      onStale: () => void vscode.window.showWarningMessage("Codoc : le document a changé entre-temps, action annulée."),
    });
    const render = () => {
      clearTimeout(timer);
      session.render();
    };

    const apply = async (message: EditMessage): Promise<void> => {
      clearTimeout(timer);
      const edit = session.edit(message);
      if (!edit) return;
      const before = document.getText();
      const ok = await vscode.workspace.applyEdit(toWorkspaceEdit(document, edit));
      if (!ok) {
        session.rejected();
        return;
      }
      undoStack.push({ before, after: document.getText() });
      if (undoStack.length > 200) undoStack.shift();
      redoStack.length = 0;
    };

    // Annuler / rétablir les actions de l'éditeur visuel. VS Code ne relaie pas toujours Ctrl+Z vers le
    // TextDocument quand le focus est dans la webview : l'historique est donc tenu ici. Si VS Code a déjà annulé
    // de son côté (texte égal à l'état d'avant), on se contente de suivre.
    type Step = { before: string; after: string };
    const undoStack: Step[] = [];
    const redoStack: Step[] = [];
    const restore = async (from: Step[], to: Step[], undo: boolean): Promise<void> => {
      await new Promise((r) => setTimeout(r, 60));
      const step = from.pop();
      if (!step) return;
      const [expected, target] = undo ? [step.after, step.before] : [step.before, step.after];
      const text = document.getText();
      if (text === target) {
        to.push(step);
        return;
      }
      if (text !== expected) {
        // Le document a été modifié ailleurs : l'historique n'est plus fiable.
        undoStack.length = redoStack.length = 0;
        void vscode.window.setStatusBarMessage("Codoc : document modifié ailleurs, historique de l'éditeur visuel réinitialisé.", 4000);
        return;
      }
      const edit = diffLines(text.split(/\r?\n/), target.split(/\r?\n/));
      const ok = await vscode.workspace.applyEdit(toWorkspaceEdit(document, edit));
      (ok ? to : from).push(step);
    };

    const onMessage = async (message: WebviewMessage): Promise<void> => {
      if (isEditMessage(message)) return apply(message);
      switch (message.type) {
        case "ready":
          session.ready();
          render();
          postDefault();
          return;
        case "setDefault":
          await setDefault(true);
          return;
        case "openSource": {
          const position = new vscode.Position(Math.min(message.line, document.lineCount - 1), 0);
          await vscode.window.showTextDocument(document, { viewColumn: vscode.ViewColumn.Beside, selection: new vscode.Range(position, position) });
          return;
        }
        case "openLink":
          return openLink(document, message.href);
        case "undo":
          return restore(undoStack, redoStack, true);
        case "redo":
          return restore(redoStack, undoStack, false);
        case "drawioLoad": {
          const target = diagramFiles(document, docDir, message.src)?.drawio;
          const xml = target && (await vscode.workspace.fs.readFile(target).then((bytes) => Buffer.from(bytes).toString("utf8"), () => undefined));
          void webview.postMessage({ type: "drawio", src: message.src, xml } satisfies HostMessage);
          return;
        }
        case "drawioSave": {
          const target = diagramFiles(document, docDir, message.src);
          if (!target || !message.png.startsWith("data:image/png;base64,")) return;
          await vscode.workspace.fs.writeFile(target.drawio, Buffer.from(message.xml, "utf8"));
          await vscode.workspace.fs.writeFile(target.png, Buffer.from(message.png.slice(message.png.indexOf(",") + 1), "base64"));
          void webview.postMessage({ type: "drawio", src: message.src, saved: true } satisfies HostMessage);
          return;
        }
      }
    };

    const postDefault = () => void webview.postMessage({ type: "defaultEditor", on: isDefault() } satisfies HostMessage);
    const subscriptions = [
      webview.onDidReceiveMessage(onMessage),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration("workbench.editorAssociations")) postDefault();
      }),
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (e.document.uri.toString() !== document.uri.toString() || !e.contentChanges.length) return;
        clearTimeout(timer);
        timer = setTimeout(render, session.focusPending ? 0 : 200);
      }),
    ];
    panel.onDidDispose(() => {
      clearTimeout(timer);
      subscriptions.forEach((s) => s.dispose());
    });
  }

  private shell(webview: vscode.Webview): string {
    const nonce = randomBytes(16).toString("base64");
    const asset = (...path: string[]) => webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, ...path));
    const csp = [
      "default-src 'none'",
      `img-src ${webview.cspSource} https: data:`,
      `media-src ${webview.cspSource} https: data:`,
      `style-src ${webview.cspSource} 'unsafe-inline'`,
      `font-src ${webview.cspSource}`,
      `script-src 'nonce-${nonce}'`,
      // draw.io embarqué (édition des diagrammes .drawio)
      "frame-src https://embed.diagrams.net",
    ].join("; ");
    return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${asset("media", "codoc-preview.css")}">
<link rel="stylesheet" href="${asset("media", "codoc-editor.css")}">
</head>
<body>
<div id="toolbar"></div>
<main id="doc" class="markdown-body"></main>
<script nonce="${nonce}" src="${asset("dist", "webview.js")}"></script>
</body>
</html>`;
  }
}

/**
 * PNG relatif au document et sa source `.drawio` voisine (convention du pull). Ex. `img/A%20B.png` → `img/A B.drawio`.
 * Les deux fichiers doivent rester dans le dossier de travail du document (sinon dans son dossier) : un `src` en
 * `../../x.png` ne doit pas permettre d'écrire ailleurs.
 */
function diagramFiles(document: vscode.TextDocument, docDir: vscode.Uri, src: string): { png: vscode.Uri; drawio: vscode.Uri } | undefined {
  if (!isLocalPng(src)) return undefined;
  const path = src.split(/[?#]/)[0];
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    decoded = path;
  }
  // `\` n'est pas un séparateur d'URI mais en redevient un sous Windows (fsPath) : ramené à `/` avant normalisation.
  decoded = decoded.replace(/\\/g, "/");
  const png = vscode.Uri.joinPath(docDir, decoded);
  const drawio = vscode.Uri.joinPath(docDir, drawioPathOf(decoded));
  const fold = (p: string) => (process.platform === "win32" ? p.toLowerCase() : p);
  const root = fold((vscode.workspace.getWorkspaceFolder(document.uri)?.uri ?? docDir).path.replace(/\/$/, ""));
  const inside = (uri: vscode.Uri) => fold(uri.path).startsWith(`${root}/`);
  return inside(png) && inside(drawio) ? { png, drawio } : undefined;
}

async function openLink(document: vscode.TextDocument, href: string): Promise<void> {
  if (/^https?:|^mailto:/i.test(href)) {
    await vscode.env.openExternal(vscode.Uri.parse(href));
    return;
  }
  if (/^[a-z][\w+.-]*:|^#/i.test(href)) return; // user:, confluence-page:, ancres : sans cible locale
  const target = vscode.Uri.joinPath(document.uri, "..", decodeURIComponent(href.split("#")[0]));
  const isMarkdown = /\.md$/i.test(target.path);
  await vscode.commands.executeCommand(isMarkdown ? "vscode.openWith" : "vscode.open", target, isMarkdown ? VIEW_TYPE : undefined);
}

async function reopenWith(viewType: string, uri?: vscode.Uri): Promise<void> {
  const target = uri ?? vscode.window.activeTextEditor?.document.uri;
  if (target) await vscode.commands.executeCommand("vscode.openWith", target, viewType);
}

export function registerVisualEditor(context: vscode.ExtensionContext): vscode.Disposable[] {
  return [
    vscode.window.registerCustomEditorProvider(VIEW_TYPE, new VisualEditorProvider(context.extensionUri), {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.commands.registerCommand("codoc.visualEditor.open", (uri?: vscode.Uri) => reopenWith(VIEW_TYPE, uri)),
    vscode.commands.registerCommand("codoc.visualEditor.openToSide", async (uri?: vscode.Uri) => {
      const target = uri ?? vscode.window.activeTextEditor?.document.uri;
      if (target) await vscode.commands.executeCommand("vscode.openWith", target, VIEW_TYPE, vscode.ViewColumn.Beside);
    }),
    vscode.commands.registerCommand("codoc.visualEditor.openSource", (uri?: vscode.Uri) => reopenWith("default", uri ?? activeCustomUri())),
    vscode.commands.registerCommand("codoc.visualEditor.toggleDefault", toggleDefault),
  ];
}

/** Les `.md` s'ouvrent-ils dans l'éditeur visuel (réglage effectif, utilisateur ou espace de travail) ? */
function isDefault(): boolean {
  const associations = vscode.workspace.getConfiguration("workbench").get<unknown>("editorAssociations");
  return !!associations && typeof associations === "object" && (associations as Record<string, unknown>)["*.md"] === VIEW_TYPE;
}

/** Bascule l'association `*.md` → éditeur visuel dans les réglages utilisateur (`workbench.editorAssociations`). */
function toggleDefault(): Promise<void> {
  const config = vscode.workspace.getConfiguration("workbench");
  return setDefault(config.inspect<Record<string, string>>("editorAssociations")?.globalValue?.["*.md"] !== VIEW_TYPE);
}

async function setDefault(enable: boolean): Promise<void> {
  const config = vscode.workspace.getConfiguration("workbench");
  const associations = { ...config.inspect<Record<string, string>>("editorAssociations")?.globalValue };
  if (enable) associations["*.md"] = VIEW_TYPE;
  else delete associations["*.md"];
  await config.update("editorAssociations", associations, vscode.ConfigurationTarget.Global);
  vscode.window.showInformationMessage(
    enable
      ? "Les fichiers .md s'ouvrent désormais dans l'éditeur visuel codoc (« Ouvrir la source Markdown » pour le texte)."
      : "Les fichiers .md s'ouvrent de nouveau dans l'éditeur texte.",
  );
}

/** URI de l'onglet actif (éditeur personnalisé : pas d'activeTextEditor). */
function activeCustomUri(): vscode.Uri | undefined {
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  return input instanceof vscode.TabInputCustom ? input.uri : undefined;
}
