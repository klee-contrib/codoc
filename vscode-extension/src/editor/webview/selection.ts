// Sélection de bloc, poignée (déplacer, dupliquer, supprimer), clavier et presse-papiers.
import { blockSource, current, DRAG_TYPE, dragGrip, select, tocButton } from "./block-select.js";
import { blocks, button, docEl, handle, mediaBar, parseRange } from "./dom.js";
import { showMediaBar } from "./media.js";
import { closeMenus } from "./palette-ui.js";
import { editBlock, editText } from "./rich-edit.js";
import { send, state } from "./state.js";
import { clearCellSelection, editCell, setActive } from "./tables/ui.js";

/** Édition « naturelle » d'un bloc : en place si c'est un paragraphe ou un titre, sinon en Markdown. */
function edit(block: HTMLElement): void {
  if (block.dataset.text) editText(block);
  else editBlock(block);
}

const typing = (target: EventTarget | null) => !!(target as HTMLElement | null)?.closest?.("input, textarea, [contenteditable=true], [contenteditable=plaintext-only]");
const noTextSelection = () => getSelection()?.isCollapsed ?? true;

/** Bloc voisin dans le même conteneur (pas à travers les colonnes, panneaux…). */
function sibling(block: HTMLElement, direction: -1 | 1): HTMLElement | undefined {
  let el = direction < 0 ? block.previousElementSibling : block.nextElementSibling;
  while (el?.classList.contains("codoc-ins")) el = direction < 0 ? el.previousElementSibling : el.nextElementSibling;
  return el instanceof HTMLElement && el.dataset.block ? el : undefined;
}

function move(direction: -1 | 1): void {
  const block = current();
  const other = block && sibling(block, direction);
  const a = parseRange(block?.dataset.block);
  const b = parseRange(other?.dataset.block);
  if (!a || !b) return;
  send({ type: "swap", version: state.version, first: a, second: b });
  // Le bloc déplacé reste sélectionné : nouvelle plage connue d'avance.
  const length = a[1] - a[0];
  const start = direction < 0 ? b[0] : b[1] - length;
  state.selected = `${start}-${start + length}`;
}

function duplicate(): void {
  const range = parseRange(state.selected);
  if (range) send({ type: "insert", version: state.version, line: range[1], text: blockSource(state.selected!) });
}

function remove(): void {
  const range = parseRange(state.selected);
  if (!range) return;
  send({ type: "delete", version: state.version, start: range[0], end: range[1] });
  state.selected = undefined;
  handle.style.display = "none";
}

/** Poignée du bloc et écouteurs de sélection / clavier / presse-papiers (appelé une fois par main.ts). */
export function initSelection(): void {
  dragGrip.addEventListener("dragstart", (e) => {
    if (!state.selected || !e.dataTransfer) return;
    e.dataTransfer.setData(DRAG_TYPE, state.selected);
    e.dataTransfer.setData("text/plain", blockSource(state.selected));
    e.dataTransfer.effectAllowed = "copyMove";
    const block = current();
    if (block) e.dataTransfer.setDragImage(block, 0, 0);
    document.body.classList.add("codoc-dragging");
  });
  dragGrip.addEventListener("dragend", () => document.body.classList.remove("codoc-dragging"));
  handle.append(
    dragGrip,
    tocButton,
    button("✎", "Modifier (double-clic, Entrée) — Ctrl+Entrée : en Markdown", () => current() && edit(current()!)),
    button("↑", "Monter (Alt+↑)", () => move(-1)),
    button("↓", "Descendre (Alt+↓)", () => move(1)),
    button("⧉", "Dupliquer (Ctrl+D)", () => duplicate()),
    button("⌫", "Supprimer (Suppr)", () => remove()),
  );

  docEl.addEventListener("click", (e) => {
    const target = e.target as HTMLElement;
    if (state.editing) return;
    const link = target.closest("a[href]");
    if (link && !target.closest("[contenteditable=true]")) {
      e.preventDefault();
      send({ type: "openLink", href: link.getAttribute("href")! });
    }
    if (target.closest(".codoc-ins")) return;
    select(target.closest<HTMLElement>("[data-block]") ?? undefined);
    const media = target.closest<HTMLElement>("img, video");
    if (media && !target.closest(".codoc-emoji")) showMediaBar(media as HTMLImageElement | HTMLVideoElement);
    else mediaBar.style.display = "none";
  });

  docEl.addEventListener("dblclick", (e) => {
    const target = e.target as HTMLElement;
    if (state.editing || target.closest("td, th")) return;
    const text = target.closest<HTMLElement>("[data-text]");
    const block = target.closest<HTMLElement>("[data-block]");
    if (text && !text.closest("td, th")) {
      e.preventDefault();
      editText(text);
    } else if (block) {
      e.preventDefault();
      editBlock(block);
    }
  });

  document.addEventListener("keydown", (e) => {
    if (state.editing || typing(e.target)) return;
    if (e.key === "Escape") {
      clearCellSelection();
      return closeMenus();
    }
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (mod && (key === "z" || key === "y")) {
      e.preventDefault();
      send({ type: key === "y" || e.shiftKey ? "redo" : "undo" });
      return;
    }
    const active = state.active;
    if (active && e.shiftKey && e.key.startsWith("Arrow")) {
      // Maj+flèches : étend la sélection de cellules.
      e.preventDefault();
      const { ctl, anchor, focus } = active;
      const d = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key]!;
      const row = Math.max(0, Math.min(ctl.height - 1, focus.row + d[0]));
      const col = Math.max(0, Math.min(ctl.width - 1, focus.col + d[1]));
      setActive(ctl, anchor, { row, col });
      return;
    }
    const block = current();
    if (!block) return;
    if (e.key === "Enter") {
      e.preventDefault();
      if (mod) editBlock(block);
      else if (active) {
        const cell = active.ctl.cellAt(active.anchor.row, active.anchor.col);
        if (cell) editCell(active.ctl, cell);
      } else edit(block);
    } else if (e.key === "Delete" && !active) {
      e.preventDefault();
      remove();
    } else if (mod && e.key.toLowerCase() === "d") {
      e.preventDefault();
      duplicate();
    } else if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      move(e.key === "ArrowUp" ? -1 : 1);
    } else if (!active && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      const all = blocks();
      const next = all[all.indexOf(block) + (e.key === "ArrowUp" ? -1 : 1)];
      if (next) {
        e.preventDefault();
        select(next);
        next.scrollIntoView({ block: "nearest" });
      }
    }
  });

  // Copier / couper / coller un bloc entier (sans texte sélectionné dans la page).
  document.addEventListener("copy", (e) => {
    if (state.editing || typing(e.target) || !state.selected || !noTextSelection()) return;
    e.clipboardData?.setData("text/plain", blockSource(state.selected));
    e.preventDefault();
  });
  document.addEventListener("cut", (e) => {
    if (state.editing || typing(e.target) || !state.selected || !noTextSelection()) return;
    e.clipboardData?.setData("text/plain", blockSource(state.selected));
    e.preventDefault();
    remove();
  });
  document.addEventListener("paste", (e) => {
    if (state.editing || typing(e.target)) return;
    const text = e.clipboardData?.getData("text/plain");
    if (!text?.trim()) return;
    e.preventDefault();
    const range = parseRange(state.selected);
    send({ type: "insert", version: state.version, line: range ? range[1] : state.lines.length, text });
  });
}
