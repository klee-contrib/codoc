// Hôte de l'éditeur visuel pour IntelliJ (JCEF). Contrairement à VS Code, le rendu et le calcul des modifications
// tournent dans la page : le plugin Java ne fait que pousser le texte du document et appliquer les remplacements
// de lignes reçus. Doit être évalué avant webview/main.ts, qui appelle `acquireVsCodeApi()` au chargement.
//
// Java → page : `codocHost.setText(text, stamp)`, `codocHost.init({ base, css })`.
// Page → Java : `codocBridge(json)` (JBCefJSQuery) avec `{ type: "edit", stamp, start, end, lines }` ou les messages
// de navigation de la webview (`ready`, `openSource`, `openLink`, `undo`, `redo`).
import { EditorSession, isEditMessage } from "../editor/engine.js";
import type { JavaMessage, WebviewMessage } from "../editor/protocol.js";
import { javaBridge, provideVsCodeApi, resolveUrl, setCodocHost } from "./bridge.js";
import { applyThemeCss } from "./theme.js";

interface EditorHost {
  setText(text: string, stamp: number): void;
  init(options: { base?: string; css?: string }): void;
}

let text = "";
let stamp = -1;
let base = "";

const toJava = javaBridge<JavaMessage>();

const session = new EditorSession({
  text: () => text,
  version: () => stamp,
  base: () => base,
  resolveRelative: (src) => resolveUrl(base, src),
  post: (message) => window.postMessage(message, "*"),
});

setCodocHost<EditorHost>({
  setText(next, nextStamp) {
    text = next.replace(/\r\n/g, "\n");
    stamp = nextStamp;
    session.render();
  },
  init(options) {
    if (options.base !== undefined) base = options.base;
    if (options.css !== undefined) applyThemeCss(options.css);
  },
});

provideVsCodeApi((message: WebviewMessage) => {
  if (!isEditMessage(message)) {
    if (message.type === "ready") session.ready();
    if (message.type === "setDefault") return; // propre à VS Code
    return toJava(message);
  }
  const edit = session.edit(message);
  if (edit) toJava({ type: "edit", stamp, start: edit.start, end: edit.end, lines: edit.lines });
});
