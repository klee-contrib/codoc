/// <reference lib="dom" />
// Script de la vue Jira (bundlé dans dist/jira-webview.js) : affiche le HTML reçu et relaie les clics sur les liens
// et les boutons vers l'extension (cf. jira-view.ts) ou le plugin IntelliJ.
import type { JiraHostMessage, JiraViewMessage } from "./protocol.js";

declare function acquireVsCodeApi(): { postMessage(message: JiraViewMessage): void };

const vscode = acquireVsCodeApi();
const doc = document.getElementById("doc")!;

/** Ordre de l'activité choisi par l'utilisateur, conservé d'un rendu à l'autre (le HTML arrive du plus ancien au plus récent). */
let newestFirst = false;

function applyCommentOrder(): void {
  const list = doc.querySelector(".jira-comments");
  if (!list) return;
  const reversed = list.getAttribute("data-order") === "desc";
  if (reversed !== newestFirst) {
    list.append(...Array.from(list.children).reverse());
    list.setAttribute("data-order", newestFirst ? "desc" : "asc");
  }
  const button = doc.querySelector('[data-action="sort-comments"]');
  if (button) button.textContent = newestFirst ? "Plus anciens d'abord" : "Plus récents d'abord";
}

window.addEventListener("message", (event: MessageEvent<JiraHostMessage>) => {
  if (event.data.type !== "render") return;
  const scroll = window.scrollY;
  doc.innerHTML = event.data.html;
  applyCommentOrder();
  window.scrollTo(0, scroll);
});

doc.addEventListener("click", (e) => {
  const target = (e.target as Element).closest("[data-action], a[href]");
  if (!target) return;
  e.preventDefault();
  const action = target.getAttribute("data-action");
  if (action === "source") vscode.postMessage({ type: "openSource" });
  else if (action === "sort-comments") {
    newestFirst = !newestFirst;
    applyCommentOrder();
  } else {
    const href = target.getAttribute("href");
    if (href) vscode.postMessage({ type: "openLink", href });
  }
});

vscode.postMessage({ type: "ready" });
