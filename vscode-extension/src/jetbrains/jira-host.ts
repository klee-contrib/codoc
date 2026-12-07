/// <reference lib="dom" />
// Hôte de la vue Jira dans IntelliJ (JCEF). Le rendu tourne dans la page (même code que l'extension VS Code) ;
// le plugin Java pousse le texte du ticket et traite les messages de navigation. Doit être évalué avant
// jira/webview.ts, qui appelle `acquireVsCodeApi()` au chargement.
//
// Java → page : `codocHost.setText(text, stamp)`, `codocHost.init({ base, css })`.
// Page → Java : `codocBridge(json)` (JBCefJSQuery) avec `{ type: "ready" | "openSource" | "openLink", href? }`.
import { renderJiraIssue } from "../jira/jira-issue-view.js";
import type { JiraHostMessage, JiraViewMessage } from "../jira/protocol.js";
import { applyThemeCss } from "./theme.js";

let text = "";
let base = "";
const queue: string[] = [];

const toJava = (message: JiraViewMessage) => {
  const json = JSON.stringify(message);
  if (window.codocBridge) window.codocBridge(json);
  else queue.push(json);
};
window.codocBridgeReady = () => queue.splice(0).forEach((json) => window.codocBridge!(json));

function render(): void {
  const html = renderJiraIssue(text, {
    resolveImage(src) {
      if (!base) return undefined;
      try {
        return new URL(src, base).toString();
      } catch {
        return undefined;
      }
    },
  });
  window.postMessage({ type: "render", html } satisfies JiraHostMessage, "*");
}

window.codocHost = {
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
};

(window as unknown as { acquireVsCodeApi(): { postMessage(message: JiraViewMessage): void } }).acquireVsCodeApi = () => ({
  postMessage: toJava,
});
