/// <reference lib="dom" />
// Hôte de la vue Jira dans IntelliJ (JCEF). Le rendu tourne dans la page (même code que l'extension VS Code) ;
// le plugin Java pousse le texte du ticket et traite les messages de navigation. Doit être évalué avant
// jira/webview.ts, qui appelle `acquireVsCodeApi()` au chargement.
//
// Java → page : `codocHost.setText(text, stamp)`, `codocHost.init({ base, css })`.
// Page → Java : `codocBridge(json)` (JBCefJSQuery) avec `{ type: "ready" | "openSource" | "openLink", href? }`.
import { renderJiraIssue } from "../jira/jira-issue-view.js";
import type { JiraHostMessage, JiraViewMessage } from "../jira/protocol.js";
import { javaBridge, provideVsCodeApi, resolveUrl, setCodocHost } from "./bridge.js";
import { applyThemeCss } from "./theme.js";

interface JiraHost {
  setText(text: string): void;
  init(options: { base?: string; css?: string }): void;
}

let text = "";
let base = "";

const toJava = javaBridge<JiraViewMessage>();

function render(): void {
  const html = renderJiraIssue(text, { resolveImage: (src) => resolveUrl(base, src) });
  window.postMessage({ type: "render", html } satisfies JiraHostMessage, "*");
}

setCodocHost<JiraHost>({
  setText(next) {
    text = next.replace(/\r\n/g, "\n");
    render();
  },
  init(options) {
    if (options.css !== undefined) applyThemeCss(options.css);
    if (options.base !== undefined && options.base !== base) {
      base = options.base;
      if (text) render();
    }
  },
});

provideVsCodeApi(toJava);
