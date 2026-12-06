// Hôte de l'éditeur visuel pour IntelliJ (JCEF). Contrairement à VS Code, le rendu et le calcul des modifications
// tournent dans la page : le plugin Java ne fait que pousser le texte du document et appliquer les remplacements
// de lignes reçus. Doit être évalué avant webview/main.ts, qui appelle `acquireVsCodeApi()` au chargement.
//
// Java → page : `codocHost.setText(text, stamp)`, `codocHost.init({ base, css })`.
// Page → Java : `codocBridge(json)` (JBCefJSQuery) avec `{ type: "edit", stamp, start, end, lines }` ou les messages
// de navigation de la webview (`ready`, `openSource`, `openLink`, `undo`, `redo`).
import { EditorSession, isEditMessage } from "../editor/engine.js";
import type { JavaMessage, WebviewMessage } from "../editor/protocol.js";

declare global {
  interface Window {
    acquireVsCodeApi(): { postMessage(message: WebviewMessage): void };
    codocBridge?: (json: string) => void;
    codocBridgeReady?: () => void;
    codocHost: { setText(text: string, stamp: number): void; init(options: { base?: string; css?: string }): void };
  }
}

let text = "";
let stamp = -1;
let base = "";
const queue: string[] = [];

const toJava = (message: JavaMessage) => {
  const json = JSON.stringify(message);
  if (window.codocBridge) window.codocBridge(json);
  else queue.push(json);
};
window.codocBridgeReady = () => queue.splice(0).forEach((json) => window.codocBridge!(json));

const session = new EditorSession({
  text: () => text,
  version: () => stamp,
  base: () => base,
  resolveRelative(src) {
    if (!base) return undefined;
    try {
      return new URL(src, base).toString();
    } catch {
      return undefined;
    }
  },
  post: (message) => window.postMessage(message, "*"),
});

window.codocHost = {
  setText(next, nextStamp) {
    text = next.replace(/\r\n/g, "\n");
    stamp = nextStamp;
    session.render();
  },
  init(options) {
    if (options.base !== undefined) base = options.base;
    if (options.css !== undefined) {
      let style = document.getElementById("codoc-theme");
      if (!style) {
        style = document.createElement("style");
        style.id = "codoc-theme";
        document.head.prepend(style);
      }
      style.textContent = options.css;
    }
  },
};

window.acquireVsCodeApi = () => ({
  postMessage(message: WebviewMessage) {
    if (!isEditMessage(message)) {
      if (message.type === "ready") session.ready();
      return toJava(message);
    }
    const edit = session.edit(message);
    if (edit) toJava({ type: "edit", stamp, start: edit.start, end: edit.end, lines: edit.lines });
  },
});
