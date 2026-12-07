// Vue Jira : éditeur personnalisé en lecture seule des tickets importés par `codoc jira pull` (rendu façon Jira).
// Les .md de tickets s'y ouvrent d'office (réglage `codoc.jira.openInView`), y compris depuis l'éditeur visuel ;
// « Source » rouvre le Markdown, qui reste alors en texte pour la session.
import { randomBytes } from "node:crypto";
import * as vscode from "vscode";

import { VIEW_TYPE as VISUAL_EDITOR } from "../editor/visual-editor.js";
import { isJiraIssueText, renderJiraIssue } from "./jira-issue-view.js";
import type { JiraHostMessage, JiraViewMessage } from "./protocol.js";

export const JIRA_VIEW = "codoc.jiraIssue";

/** Tickets que l'utilisateur a demandé à voir en Markdown : plus redirigés vers la vue Jira. */
const sourceRequested = new Set<string>();

class JiraViewProvider implements vscode.CustomTextEditorProvider {
  constructor(private readonly extensionUri: vscode.Uri) {}

  async resolveCustomTextEditor(document: vscode.TextDocument, panel: vscode.WebviewPanel): Promise<void> {
    const webview = panel.webview;
    const docDir = vscode.Uri.joinPath(document.uri, "..");
    webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, "media"), vscode.Uri.joinPath(this.extensionUri, "dist"), docDir],
    };
    webview.html = this.shell(webview);
    sourceRequested.delete(document.uri.toString());

    const render = () => {
      const html = renderJiraIssue(document.getText(), {
        resolveImage: (src) => webview.asWebviewUri(vscode.Uri.joinPath(docDir, decodeURIComponent(src.split(/[?#]/)[0]))).toString(),
      });
      void webview.postMessage({ type: "render", html } satisfies JiraHostMessage);
    };

    let timer: NodeJS.Timeout | undefined;
    const subscriptions = [
      webview.onDidReceiveMessage(async (message: JiraViewMessage) => {
        if (message.type === "ready") render();
        else if (message.type === "openSource") await openSource(document.uri);
        else await openLink(document.uri, message.href);
      }),
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (e.document.uri.toString() !== document.uri.toString()) return;
        clearTimeout(timer);
        timer = setTimeout(render, 200);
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
    ].join("; ");
    return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${asset("media", "codoc-preview.css")}">
<link rel="stylesheet" href="${asset("media", "codoc-jira.css")}">
</head>
<body>
<main id="doc" class="markdown-body"></main>
<script nonce="${nonce}" src="${asset("dist", "jira-webview.js")}"></script>
</body>
</html>`;
  }
}

async function openSource(uri: vscode.Uri): Promise<void> {
  sourceRequested.add(uri.toString());
  await vscode.commands.executeCommand("vscode.openWith", uri, "default", vscode.ViewColumn.Beside);
}

async function openLink(from: vscode.Uri, href: string): Promise<void> {
  if (/^https?:|^mailto:/i.test(href)) {
    await vscode.env.openExternal(vscode.Uri.parse(href));
    return;
  }
  if (/^[a-z][\w+.-]*:|^#/i.test(href)) return;
  // Autre ticket ou pièce jointe : éditeur par défaut, la redirection ci-dessous reprend les tickets.
  await vscode.commands.executeCommand("vscode.open", vscode.Uri.joinPath(from, "..", decodeURIComponent(href.split("#")[0])));
}

const enabled = () => vscode.workspace.getConfiguration("codoc.jira").get<boolean>("openInView", true);

/** Uri d'un onglet texte ou de l'éditeur visuel ouvert sur un .md, candidat à la vue Jira. */
function markdownTabUri(tab: vscode.Tab): vscode.Uri | undefined {
  const input = tab.input;
  const uri =
    input instanceof vscode.TabInputText ? input.uri : input instanceof vscode.TabInputCustom && input.viewType === VISUAL_EDITOR ? input.uri : undefined;
  return uri && /\.md$/i.test(uri.path) ? uri : undefined;
}

const redirecting = new Set<string>();

/** Rouvre dans la vue Jira un onglet .md qui contient un ticket importé. */
async function redirect(tab: vscode.Tab): Promise<void> {
  const uri = markdownTabUri(tab);
  // Markdown demandé explicitement (bouton « Source ») : on le laisse en texte.
  if (!uri || !enabled() || sourceRequested.has(uri.toString()) || redirecting.has(uri.toString())) return;
  const key = uri.toString();
  redirecting.add(key);
  try {
    const document = await vscode.workspace.openTextDocument(uri);
    if (!isJiraIssueText(document.getText())) return;
    await vscode.commands.executeCommand("vscode.openWith", uri, JIRA_VIEW, { viewColumn: tab.group.viewColumn, preview: tab.isPreview });
    if (tab.group.tabs.includes(tab)) await vscode.window.tabGroups.close(tab, true);
  } finally {
    redirecting.delete(key);
  }
}

function activeCustomUri(): vscode.Uri | undefined {
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  return input instanceof vscode.TabInputCustom ? input.uri : undefined;
}

export function registerJiraView(context: vscode.ExtensionContext): vscode.Disposable[] {
  // Onglets déjà ouverts au démarrage.
  for (const group of vscode.window.tabGroups.all) for (const tab of group.tabs) void redirect(tab);
  return [
    vscode.window.registerCustomEditorProvider(JIRA_VIEW, new JiraViewProvider(context.extensionUri), {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.window.tabGroups.onDidChangeTabs((e) => [...e.opened, ...e.changed].forEach((tab) => void redirect(tab))),
    vscode.commands.registerCommand(`${JIRA_VIEW}.open`, async (uri?: vscode.Uri) => {
      const target = uri ?? vscode.window.activeTextEditor?.document.uri ?? activeCustomUri();
      if (!target) return;
      sourceRequested.delete(target.toString());
      await vscode.commands.executeCommand("vscode.openWith", target, JIRA_VIEW);
    }),
    vscode.commands.registerCommand(`${JIRA_VIEW}.openSource`, async (uri?: vscode.Uri) => {
      const target = uri ?? activeCustomUri();
      if (target) await openSource(target);
    }),
  ];
}
