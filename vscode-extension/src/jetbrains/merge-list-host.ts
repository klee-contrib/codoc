/// <reference lib="dom" />
// Hôte de la liste des docs en conflit du sync dans IntelliJ (JCEF). Même page que l'extension VS Code
// (merge/merge-list-webview.ts) ; le plugin Java pousse la liste avec le texte de chaque fichier de merge, la page
// calcule les lignes et les choix « Garder local / Confluence ». Doit être évalué avant merge/merge-list-webview.ts.
//
// Java → page : `codocHost.setItems(items)`, `codocHost.init({ css, dark })`.
// Page → Java : `codocBridge(json)` avec `{ type: "ready" | "open" | "write" | "finish" }`.
import type { MergeListEntry } from "../../../src/services/merge/merge-list.js";
import { chooseAllInText, docsLeft, mergeListRow, renderMergeList } from "../merge/merge-list-view.js";
import type { MergeListHostMessage, MergeListViewMessage } from "../merge/protocol.js";
import { javaBridge, provideVsCodeApi, setCodocHost } from "./bridge.js";
import { applyMergeTheme } from "./theme.js";

/** Doc de la liste et texte actuel de son fichier de merge (`null` : introuvable). */
type Item = Pick<MergeListEntry, "doc" | "title" | "conflicts"> & { text: string | null };

/** Page → Java. `finish.left` : docs encore en conflit, pour la confirmation. */
type JavaMessage =
  | { type: "ready" }
  | { type: "open"; index: number }
  | { type: "write"; index: number; text: string }
  | { type: "finish"; left: number };

interface MergeListHost {
  setItems(items: Item[]): void;
  init(options: { css?: string; dark?: boolean }): void;
}

let items: Item[] = [];

const toJava = javaBridge<JavaMessage>();

const rows = () => items.map((item) => mergeListRow(item, item.text ?? undefined));

function render(): void {
  window.postMessage({ type: "render", html: renderMergeList(rows()) } satisfies MergeListHostMessage, "*");
}

function onViewMessage(message: MergeListViewMessage): void {
  switch (message.type) {
    case "ready":
      toJava({ type: "ready" });
      break;
    case "open":
      if (items[message.index]?.text != null) toJava({ type: "open", index: message.index });
      break;
    case "chooseAll": {
      const item = items[message.index];
      const text = item?.text == null ? undefined : chooseAllInText(item.text, message.choice);
      if (text === undefined) return;
      item.text = text;
      toJava({ type: "write", index: message.index, text });
      render();
      break;
    }
    case "finish":
      toJava({ type: "finish", left: docsLeft(rows()) });
      break;
  }
}

setCodocHost<MergeListHost>({
  setItems(next) {
    items = next.map((item) => ({ ...item, text: item.text === null ? null : item.text.replace(/\r\n/g, "\n") }));
    render();
  },
  init: applyMergeTheme,
});

provideVsCodeApi(onViewMessage);
