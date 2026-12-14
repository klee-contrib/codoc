// Éditeur de merge codoc : ouvert par `codoc sync` (`code --wait <doc>.merge.md`, outil `vscode-codoc`) sur le fichier
// de merge à marqueurs diff3 de `.codoc/merge-conflicts/`, ou depuis la liste des docs en conflit (cf. merge-list-editor.ts).
// Chaque choix réécrit et enregistre le fichier ; « Terminer » ferme l'onglet, ce qui rend la main au sync (ou revient
// à la liste). Le fichier reste un texte : « Texte » l'ouvre à côté.
import * as vscode from "vscode";

import { mergeListOf, MERGE_LIST_EDITOR, registerMergeList } from "./merge-list-editor.js";
import { MergeState } from "./merge-state.js";
import { openInOwnWindow } from "./merge-window.js";
import type { MergeViewMode } from "./merge-view.js";
import type { MergeHostMessage, MergeViewMessage } from "./protocol.js";
import { closeTabsOf, confirmFinish, customEditorTab, initPage, saveText, tabUri } from "./vscode-host.js";

const MERGE_EDITOR = "codoc.mergeEditor";
const MODE_KEY = "codoc.merge.mode";

/** Fichier de merge de codoc sync : `.codoc/merge-conflicts/…/<doc>.merge.md`. */
const isCodocMergeFile = (uri: vscode.Uri) => /\/\.codoc\/merge-conflicts\/.+\.merge\.md$/i.test(uri.path);

/** Pages des éditeurs de merge ouverts : Annuler / Rétablir (raccourcis de l'extension) vont à la page active. */
const panels = new Set<vscode.WebviewPanel>();

/** Fichiers ouverts en texte à la demande (« Texte ») : plus redirigés vers l'éditeur de merge. */
const sourceRequested = new Set<string>();

class MergeEditorProvider implements vscode.CustomTextEditorProvider {
  constructor(private readonly context: vscode.ExtensionContext) {}

  async resolveCustomTextEditor(document: vscode.TextDocument, panel: vscode.WebviewPanel): Promise<void> {
    const webview = panel.webview;
    const docDir = vscode.Uri.joinPath(document.uri, "..");
    initPage(webview, this.context.extensionUri, {
      styles: ["codoc-preview.css", "codoc-merge.css"],
      script: "merge-webview.js",
      sources: [`img-src ${webview.cspSource} https: data:`, `media-src ${webview.cspSource} https: data:`],
      // Images : liens réécrits vers les dossiers de la doc (cf. merge-links.ts), donc dans l'espace de travail.
      roots: [docDir, ...(vscode.workspace.workspaceFolders ?? []).map((f) => f.uri)],
    });
    sourceRequested.delete(document.uri.toString());

    const state = new MergeState();
    state.load(document.getText());
    panels.add(panel);
    let mode = this.context.globalState.get<MergeViewMode>(MODE_KEY, "confluence");
    /** Texte que l'éditeur vient d'écrire : sa notification de changement ne doit pas relire le fichier (choix perdus). */
    let written: string | undefined;
    /** Liste des docs en conflit du sync : « Terminer » y revient. */
    const list = await mergeListOf(document.uri);
    // Ouvert seul (`code --wait <doc>.merge.md`) : sa propre fenêtre. Depuis la liste : un onglet de la fenêtre de la liste.
    if (!list || !isListOpen(list)) openInOwnWindow(panel, document.uri);

    const render = () =>
      void webview.postMessage(
        state.render({
          mode,
          fromList: !!list,
          resolveImage: (src) => webview.asWebviewUri(vscode.Uri.joinPath(docDir, decodeURIComponent(src.split(/[?#]/)[0]))).toString(),
        }),
      );

    const write = async () => {
      const text = state.text();
      written = text;
      await saveText(document, text);
      render();
    };

    let timer: NodeJS.Timeout | undefined;
    const subscriptions = [
      webview.onDidReceiveMessage(async (message: MergeViewMessage) => {
        switch (message.type) {
          case "ready":
            render();
            break;
          case "choose":
          case "reset":
          case "chooseAll":
          case "undo":
          case "redo":
            if (state.change(message)) await write();
            break;
          case "mode":
            mode = message.mode;
            await this.context.globalState.update(MODE_KEY, mode);
            render();
            break;
          case "openSource":
            await openSource(document.uri);
            break;
          case "finish":
            await finish(document, state.left(), list);
            break;
          case "openLink":
            await openLink(document.uri, message.href);
            break;
        }
      }),
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (e.document.uri.toString() !== document.uri.toString() || !e.contentChanges.length) return;
        // Changement venu d'ailleurs (édition du texte, sync relancé) : le fichier fait foi.
        if (written !== undefined && e.document.getText().replace(/\r\n/g, "\n") === written) return;
        written = undefined;
        clearTimeout(timer);
        timer = setTimeout(() => {
          state.load(document.getText());
          render();
        }, 200);
      }),
    ];
    panel.onDidDispose(() => {
      panels.delete(panel);
      clearTimeout(timer);
      subscriptions.forEach((s) => s.dispose());
    });
  }
}

/**
 * Enregistre puis ferme tous les onglets du fichier : `code --wait` rend alors la main à codoc sync.
 * `left` : conflits non résolus (confirmation, sauf depuis la liste).
 */
async function finish(document: vscode.TextDocument, left: number, list?: vscode.Uri): Promise<void> {
  if (left > 0 && !list) {
    const ok = await confirmFinish(
      `${left} conflit${left > 1 ? "s" : ""} non résolu${left > 1 ? "s" : ""} : codoc sync vous demandera quoi faire de cette doc.`,
    );
    if (!ok) return;
  }
  if (document.isDirty) await document.save();
  await closeTabsOf(new Set([document.uri.toString()]));
  // La liste est l'onglet attendu par `code --wait` : la réafficher (sans la rouvrir si elle a été fermée entre-temps).
  const listTab = list && customEditorTab(list.toString());
  if (list && listTab) await vscode.commands.executeCommand("vscode.openWith", list, MERGE_LIST_EDITOR, { viewColumn: listTab.group.viewColumn });
}

const isListOpen = (list: vscode.Uri) => !!customEditorTab(list.toString());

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
  await vscode.commands.executeCommand("vscode.open", vscode.Uri.joinPath(from, "..", decodeURIComponent(href.split("#")[0])));
}

const redirecting = new Set<string>();

/**
 * Rouvre dans l'éditeur de merge un fichier de merge ouvert ailleurs (texte, éditeur visuel associé à `*.md`…).
 * L'onglet d'origine n'est fermé qu'après : `code --wait` continue d'attendre.
 */
async function redirect(tab: vscode.Tab): Promise<void> {
  const input = tab.input;
  const uri = input instanceof vscode.TabInputText || (input instanceof vscode.TabInputCustom && input.viewType !== MERGE_EDITOR) ? input.uri : undefined;
  if (!uri || !isCodocMergeFile(uri)) return;
  const key = uri.toString();
  if (sourceRequested.has(key) || redirecting.has(key)) return;
  redirecting.add(key);
  try {
    await vscode.commands.executeCommand("vscode.openWith", uri, MERGE_EDITOR, { viewColumn: tab.group.viewColumn, preview: false });
    if (tab.group.tabs.includes(tab)) await vscode.window.tabGroups.close(tab, true);
  } finally {
    redirecting.delete(key);
  }
}

export function registerMergeEditor(context: vscode.ExtensionContext): vscode.Disposable[] {
  for (const group of vscode.window.tabGroups.all) for (const tab of group.tabs) void redirect(tab);
  return [
    registerMergeList(context),
    vscode.window.registerCustomEditorProvider(MERGE_EDITOR, new MergeEditorProvider(context), {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.window.tabGroups.onDidChangeTabs((e) => [...e.opened, ...e.changed].forEach((tab) => void redirect(tab))),
    ...(["undo", "redo"] as const).map((action) =>
      vscode.commands.registerCommand(`${MERGE_EDITOR}.${action}`, () => {
        for (const panel of panels) if (panel.active) void panel.webview.postMessage({ type: "undoRedo", action } satisfies MergeHostMessage);
      }),
    ),
    vscode.commands.registerCommand(`${MERGE_EDITOR}.open`, async (uri?: vscode.Uri) => {
      const target = uri ?? tabUri(vscode.window.tabGroups.activeTabGroup.activeTab);
      if (!target) return;
      sourceRequested.delete(target.toString());
      await vscode.commands.executeCommand("vscode.openWith", target, MERGE_EDITOR);
    }),
  ];
}
