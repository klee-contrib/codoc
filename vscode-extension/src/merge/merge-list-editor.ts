// Première page de l'éditeur de merge codoc : `codoc sync` écrit `.codoc/merge-conflicts/conflits.json` (une entrée par
// doc en conflit) et attend sa fermeture (`code --wait conflits.json`). Double-clic sur une doc : son fichier de merge
// s'ouvre dans l'éditeur trois colonnes, dont « Retour à la liste » revient ici ; « Terminer » ferme tout, le sync reprend.
import * as vscode from "vscode";

import { MERGE_LIST_FILE, parseMergeList, type MergeListEntry } from "../../../src/services/merge/merge-list.js";
import { chooseAllInText, docsLeft, mergeListRow, renderMergeList, type MergeListRow } from "./merge-list-view.js";
import { openInOwnWindow } from "./merge-window.js";
import type { MergeListHostMessage, MergeListViewMessage } from "./protocol.js";
import { closeTabsOf, confirmFinish, initPage, saveText } from "./vscode-host.js";

export const MERGE_LIST_EDITOR = "codoc.mergeList";

/** Liste des docs en conflit du sync en cours pour un fichier de merge, si elle existe. */
export async function mergeListOf(mergeFile: vscode.Uri): Promise<vscode.Uri | undefined> {
  const m = /^(.*\/\.codoc\/merge-conflicts)\//i.exec(mergeFile.path);
  if (!m) return undefined;
  const list = mergeFile.with({ path: `${m[1]}/${MERGE_LIST_FILE}` });
  try {
    await vscode.workspace.fs.stat(list);
    return list;
  } catch {
    return undefined;
  }
}

interface Item {
  entry: MergeListEntry;
  uri: vscode.Uri;
  document?: vscode.TextDocument;
}

async function load(list: vscode.TextDocument): Promise<Item[]> {
  const entries = parseMergeList(list.getText())?.docs ?? [];
  return Promise.all(
    entries.map(async (entry) => {
      const uri = vscode.Uri.joinPath(list.uri, "..", ...entry.merge.split("/"));
      const document = await Promise.resolve(vscode.workspace.openTextDocument(uri)).catch(() => undefined);
      return { entry, uri, document };
    }),
  );
}

const row = ({ entry, document }: Item): MergeListRow => mergeListRow(entry, document?.getText());

class MergeListProvider implements vscode.CustomTextEditorProvider {
  constructor(private readonly context: vscode.ExtensionContext) {}

  async resolveCustomTextEditor(list: vscode.TextDocument, panel: vscode.WebviewPanel): Promise<void> {
    const webview = panel.webview;
    initPage(webview, this.context.extensionUri, { styles: ["codoc-merge.css"], script: "merge-list-webview.js", bodyClass: "merge-list-page" });
    openInOwnWindow(panel, list.uri);

    let items: Item[] = [];
    const render = () => void webview.postMessage({ type: "render", html: renderMergeList(items.map(row)) } satisfies MergeListHostMessage);
    const reload = async () => {
      items = await load(list);
      render();
    };

    let timer: NodeJS.Timeout | undefined;
    const later = (f: () => void) => {
      clearTimeout(timer);
      timer = setTimeout(f, 150);
    };
    const subscriptions = [
      webview.onDidReceiveMessage(async (message: MergeListViewMessage) => {
        const item = "index" in message ? items[message.index] : undefined;
        switch (message.type) {
          case "ready":
            await reload();
            break;
          case "open":
            if (item?.document) await vscode.commands.executeCommand("vscode.openWith", item.uri, "codoc.mergeEditor", { preview: false });
            break;
          case "chooseAll":
            if (item?.document) await chooseAll(item.document, message.choice);
            break;
          case "finish":
            await finish(list, items);
            break;
        }
      }),
      vscode.workspace.onDidChangeTextDocument((e) => {
        const key = e.document.uri.toString();
        if (key === list.uri.toString()) later(() => void reload());
        else if (items.some((i) => i.uri.toString() === key)) later(render);
      }),
      panel.onDidChangeViewState(() => panel.visible && render()),
    ];
    panel.onDidDispose(() => {
      clearTimeout(timer);
      subscriptions.forEach((s) => s.dispose());
    });
  }
}

/** « Garder local / Confluence » sur une doc de la liste : un éditeur de merge ouvert sur elle relit le fichier. */
async function chooseAll(document: vscode.TextDocument, choice: "local" | "remote"): Promise<void> {
  const text = chooseAllInText(document.getText(), choice);
  if (text !== undefined) await saveText(document, text);
}

/** Enregistre les merges, ferme leurs onglets puis la liste : `code --wait` rend la main à codoc sync. */
async function finish(list: vscode.TextDocument, items: Item[]): Promise<void> {
  const left = docsLeft(items.map(row));
  if (left && !(await confirmFinish(`${left} doc${left > 1 ? "s" : ""} encore en conflit : codoc sync vous demandera quoi en faire.`))) return;
  for (const { document } of items) if (document?.isDirty) await document.save();
  await closeTabsOf(new Set([list.uri, ...items.map((i) => i.uri)].map((u) => u.toString())));
}

export function registerMergeList(context: vscode.ExtensionContext): vscode.Disposable {
  return vscode.window.registerCustomEditorProvider(MERGE_LIST_EDITOR, new MergeListProvider(context), {
    webviewOptions: { retainContextWhenHidden: true },
  });
}
