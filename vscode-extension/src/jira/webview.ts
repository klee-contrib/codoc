/// <reference lib="dom" />
// Script de la vue Jira (bundlé dans dist/jira-webview.js) : affiche le HTML reçu et relaie les clics sur les liens
// et les boutons vers l'extension (cf. jira-view.ts) ou le plugin IntelliJ.
import type { JiraHostMessage, JiraViewMessage } from "./protocol.js";

declare function acquireVsCodeApi(): { postMessage(message: JiraViewMessage): void };

const vscode = acquireVsCodeApi();
const doc = document.getElementById("doc")!;

window.addEventListener("message", (event: MessageEvent<JiraHostMessage>) => {
  if (event.data.type !== "render") return;
  const scroll = window.scrollY;
  doc.innerHTML = event.data.html;
  window.scrollTo(0, scroll);
});

doc.addEventListener("click", (e) => {
  const target = (e.target as Element).closest("[data-action], a[href]");
  if (!target) return;
  e.preventDefault();
  if (target.getAttribute("data-action") === "source") vscode.postMessage({ type: "openSource" });
  else vscode.postMessage({ type: "openLink", href: target.getAttribute("href")! });
});

vscode.postMessage({ type: "ready" });
