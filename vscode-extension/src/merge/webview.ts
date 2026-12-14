/// <reference lib="dom" />
// Script de l'éditeur de merge codoc (bundlé dans dist/merge-webview.js) : affiche le HTML reçu, relaie les choix
// vers l'extension (cf. merge-editor.ts) et gère l'édition libre d'un conflit (zone de texte locale à la page).
import type { MergeHostMessage, MergeViewMessage } from "./protocol.js";

declare function acquireVsCodeApi(): { postMessage(message: MergeViewMessage): void };

const vscode = acquireVsCodeApi();
const root = document.getElementById("doc")!;
let drafts: Record<number, string> = {};

/** Zone de texte de l'édition libre d'un conflit : Annuler / Rétablir y portent sur la saisie. */
const typing = () => document.activeElement instanceof HTMLTextAreaElement || document.activeElement instanceof HTMLInputElement;

window.addEventListener("message", (event: MessageEvent<MergeHostMessage>) => {
  if (event.data.type === "undoRedo") {
    if (typing()) document.execCommand(event.data.action);
    else vscode.postMessage({ type: event.data.action });
    return;
  }
  if (event.data.type !== "render") return;
  const scroll = window.scrollY;
  // Parties dépliées par l'utilisateur : gardées d'un rendu à l'autre (même structure, à un conflit près).
  const open = Array.from(root.querySelectorAll("details"), (d) => d.open);
  root.innerHTML = event.data.html;
  drafts = event.data.drafts;
  root.querySelectorAll("details").forEach((d, i) => (d.open = open[i] ?? false));
  window.scrollTo(0, scroll);
});

/** Remplace le contenu de la colonne « Résultat » du conflit par une zone de texte. */
function startEdit(cell: HTMLElement, index: number): void {
  const body = Array.from(cell.children).filter((c) => !c.classList.contains("merge-cell-head"));
  body.forEach((c) => ((c as HTMLElement).hidden = true));
  const editor = document.createElement("div");
  editor.className = "merge-edit";
  const area = document.createElement("textarea");
  area.value = drafts[index] ?? "";
  area.rows = Math.min(30, Math.max(6, area.value.split("\n").length + 1));
  area.spellcheck = false;
  const ok = Object.assign(document.createElement("button"), { type: "button", className: "merge-btn primary", textContent: "Valider" });
  const cancel = Object.assign(document.createElement("button"), { type: "button", className: "merge-btn", textContent: "Annuler" });
  ok.addEventListener("click", () => {
    const value = area.value;
    vscode.postMessage({ type: "choose", index, choice: "custom", custom: value === "" || value.endsWith("\n") ? value : `${value}\n` });
  });
  cancel.addEventListener("click", () => {
    editor.remove();
    body.forEach((c) => ((c as HTMLElement).hidden = false));
  });
  area.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) ok.click();
    else if (e.key === "Escape") cancel.click();
  });
  const buttons = document.createElement("div");
  buttons.className = "merge-edit-buttons";
  buttons.append(ok, cancel);
  editor.append(area, buttons);
  cell.append(editor);
  area.focus();
}

function nextConflict(): void {
  const todo = Array.from(root.querySelectorAll<HTMLElement>(".merge-conflict:not(.resolved)"));
  const bar = root.querySelector(".merge-bar")?.getBoundingClientRect().height ?? 0;
  const target = todo.find((c) => c.getBoundingClientRect().top > bar + 4) ?? todo[0];
  target?.scrollIntoView({ behavior: "smooth", block: "start" });
}

root.addEventListener("click", (e) => {
  const target = (e.target as Element).closest<HTMLElement>("[data-action], a[href]");
  if (!target || target.closest(".merge-edit")) return;
  e.preventDefault();
  const action = target.dataset.action;
  const card = target.closest<HTMLElement>(".merge-conflict");
  const index = card ? Number(card.dataset.index) : -1;
  switch (action) {
    case "local":
    case "remote":
    case "both":
      vscode.postMessage({ type: "choose", index, choice: action });
      break;
    case "edit": {
      const cell = card?.querySelector<HTMLElement>(".merge-cell.result");
      if (cell && !cell.querySelector(".merge-edit")) startEdit(cell, index);
      break;
    }
    case "reset":
      vscode.postMessage({ type: "reset", index });
      break;
    case "all-local":
    case "all-remote":
      vscode.postMessage({ type: "chooseAll", choice: action === "all-local" ? "local" : "remote" });
      break;
    case "mode":
      vscode.postMessage({ type: "mode", mode: target.dataset.mode === "markdown" ? "markdown" : "confluence" });
      break;
    case "next":
      nextConflict();
      break;
    case "source":
      vscode.postMessage({ type: "openSource" });
      break;
    case "finish":
      vscode.postMessage({ type: "finish" });
      break;
    default: {
      const href = target.getAttribute("href");
      if (href) vscode.postMessage({ type: "openLink", href });
    }
  }
});

vscode.postMessage({ type: "ready" });
