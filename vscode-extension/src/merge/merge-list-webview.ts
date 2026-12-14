/// <reference lib="dom" />
// Script de la liste des docs en conflit (bundlé dans dist/merge-list-webview.js) : sélection d'une ligne (clic,
// flèches), ouverture du merge au double-clic ou sur Entrée, actions relayées à l'extension (cf. merge-list-editor.ts).
import type { MergeListHostMessage, MergeListViewMessage } from "./protocol.js";

declare function acquireVsCodeApi(): { postMessage(message: MergeListViewMessage): void };

const vscode = acquireVsCodeApi();
const root = document.getElementById("doc")!;
let selected = 0;

const rows = () => Array.from(root.querySelectorAll<HTMLElement>(".merge-list-row"));

function select(index: number, focus = false): void {
  const all = rows();
  if (!all.length) return;
  selected = Math.max(0, Math.min(index, all.length - 1));
  all.forEach((r, i) => r.classList.toggle("selected", i === selected));
  if (focus) all[selected].focus();
}

window.addEventListener("message", (event: MessageEvent<MergeListHostMessage>) => {
  if (event.data.type !== "render") return;
  const hadFocus = root.contains(document.activeElement) && document.activeElement?.classList.contains("merge-list-row");
  root.innerHTML = event.data.html;
  select(selected, hadFocus);
});

root.addEventListener("click", (e) => {
  const target = e.target as Element;
  const row = target.closest<HTMLElement>(".merge-list-row");
  if (row) select(Number(row.dataset.index));
  const action = target.closest<HTMLElement>("[data-action]")?.dataset.action;
  if (!action) return;
  if (action === "finish") vscode.postMessage({ type: "finish" });
  else if (!rows().length) return;
  else if (action === "open") vscode.postMessage({ type: "open", index: selected });
  else if (action === "all-local" || action === "all-remote")
    vscode.postMessage({ type: "chooseAll", index: selected, choice: action === "all-local" ? "local" : "remote" });
});

root.addEventListener("dblclick", (e) => {
  const row = (e.target as Element).closest<HTMLElement>(".merge-list-row");
  if (row) vscode.postMessage({ type: "open", index: Number(row.dataset.index) });
});

root.addEventListener("keydown", (e) => {
  if (!(e.target as Element).closest(".merge-list-row")) return;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    select(selected + (e.key === "ArrowDown" ? 1 : -1), true);
  } else if (e.key === "Enter") {
    e.preventDefault();
    vscode.postMessage({ type: "open", index: selected });
  }
});

vscode.postMessage({ type: "ready" });
