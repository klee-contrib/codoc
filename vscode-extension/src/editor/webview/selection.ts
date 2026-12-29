// Sélection de bloc, poignée (déplacer, dupliquer, supprimer), clavier et presse-papiers.
import { countLabel, current, DRAG_TYPE, dragGrip, extendSelect, multiSelected, select, selectedRanges, selectionSource, siblingBlocks, toggleSelect, tocButton } from "./block-select.js";
import { blocks, button, docEl, handle, mediaBar, parseRange } from "./dom.js";
import { layoutButton } from "./layout-ui.js";
import { clipboardMarkdown } from "./paste.js";
import { showMediaBar } from "./media.js";
import { closeMenus } from "./palette-ui.js";
import { editBlock, editText } from "./rich-edit.js";
import { send, state } from "./state.js";
import { editCell } from "./tables/cell-edit.js";
import { copyCells, pasteCells, tableKey } from "./tables/keys.js";
import { clearCellSelection, setActive } from "./tables/ui.js";

/** Édition « naturelle » d'un bloc : en place si c'est un paragraphe ou un titre, sinon en Markdown. */
function edit(block: HTMLElement): void {
  if (block.dataset.text) editText(block);
  else editBlock(block);
}

/** Dans une vue Swagger UI (swagger.ts) : ses propres clics, clavier et liens internes. */
const inSwagger = (target: EventTarget | null) => !!(target as HTMLElement | null)?.closest?.(".codoc-swagger");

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

/** Fin de la sélection : ligne après le dernier bloc sélectionné. */
const selectionEnd = () => selectedRanges().at(-1)?.[1];

function duplicate(): void {
  const end = selectionEnd();
  if (end !== undefined) send({ type: "insert", version: state.version, line: end, text: selectionSource() });
}

function remove(): void {
  const ranges = selectedRanges();
  if (!ranges.length) return;
  if (ranges.length > 1) send({ type: "deleteMany", version: state.version, ranges });
  else send({ type: "delete", version: state.version, start: ranges[0][0], end: ranges[0][1] });
  select(undefined);
}

/** Boutons sans objet en multi-sélection (masqués par la classe `codoc-single`). */
const single = (b: HTMLButtonElement) => (b.classList.add("codoc-single"), b);

/** Poignée du bloc et écouteurs de sélection / clavier / presse-papiers (appelé une fois par main.ts). */
export function initSelection(): void {
  dragGrip.addEventListener("dragstart", (e) => {
    if (!state.selected || !e.dataTransfer) return;
    // Plusieurs plages « a-b,c-d » en multi-sélection.
    e.dataTransfer.setData(DRAG_TYPE, selectedRanges().map((r) => r.join("-")).join(","));
    e.dataTransfer.setData("text/plain", selectionSource());
    e.dataTransfer.effectAllowed = "copyMove";
    const block = current();
    if (block) e.dataTransfer.setDragImage(block, 0, 0);
    document.body.classList.add("codoc-dragging");
  });
  dragGrip.addEventListener("dragend", () => document.body.classList.remove("codoc-dragging"));
  handle.append(
    countLabel,
    dragGrip,
    tocButton,
    single(layoutButton),
    single(button("✎", "Modifier (double-clic, Entrée) — Ctrl+Entrée : en Markdown", () => current() && edit(current()!))),
    button("⧉", "Dupliquer (Ctrl+D)", () => duplicate()),
    button("⌫", "Supprimer (Suppr)", () => remove()),
  );

  docEl.addEventListener("click", (e) => {
    const target = e.target as HTMLElement;
    if (state.editing) return;
    const mod = e.ctrlKey || e.metaKey;
    const block = target.closest<HTMLElement>("[data-block]");
    // Ctrl+clic : ajoute / retire un bloc ; Maj+clic : sélectionne les blocs frères jusqu'à celui-ci.
    // (Maj+clic dans un tableau : plage de cellules, géré par tables/ui.ts.)
    if ((mod || e.shiftKey) && block && !target.closest(".codoc-ins") && (mod || !target.closest("td, th"))) {
      e.preventDefault();
      getSelection()?.removeAllRanges();
      clearCellSelection();
      mediaBar.style.display = "none";
      return mod ? toggleSelect(block) : extendSelect(block);
    }
    // Liens du texte, et des SVG mermaid (`click X href "..."` → <a xlink:href>).
    const link = target.closest("a");
    const href = link?.getAttribute("href") ?? link?.getAttributeNS("http://www.w3.org/1999/xlink", "href");
    if (link && href && !target.closest("[contenteditable=true]")) {
      e.preventDefault();
      // Swagger UI : ancres internes (`#/tag`) gérées par Swagger UI lui-même ; seuls les liens externes sont ouverts.
      if (!/^(data|javascript):/i.test(href) && !(inSwagger(target) && !/^https?:/i.test(href))) send({ type: "openLink", href });
    }
    if (target.closest(".codoc-ins")) return;
    select(block ?? undefined);
    const media = target.closest<HTMLElement>("img, video");
    if (media && !target.closest(".codoc-emoji")) showMediaBar(media as HTMLImageElement | HTMLVideoElement);
    else mediaBar.style.display = "none";
  });

  docEl.addEventListener("dblclick", (e) => {
    const target = e.target as HTMLElement;
    // Double-clic dans Swagger UI : sélection de texte, pas d'édition (✎ ou Entrée ouvrent la définition).
    if (state.editing || target.closest("td, th") || inSwagger(target)) return;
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
    if (state.editing || typing(e.target) || (inSwagger(e.target) && !e.ctrlKey && !e.metaKey)) return;
    if (e.key === "Escape") {
      clearCellSelection();
      if (multiSelected()) select(current());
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
    if (active && tableKey(e)) return;
    const block = current();
    if (!block) return;
    if (mod && key === "a" && !active) {
      // Ctrl+A : tous les blocs du conteneur du bloc sélectionné.
      e.preventDefault();
      const siblings = siblingBlocks(block);
      extendSelect(siblings[siblings.length - 1], siblings[0].dataset.block);
      return;
    }
    if (!active && e.shiftKey && !mod && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      // Maj+↑/↓ : étend la sélection au bloc frère.
      const next = sibling(block, e.key === "ArrowUp" ? -1 : 1);
      if (next) {
        e.preventDefault();
        extendSelect(next);
        next.scrollIntoView({ block: "nearest" });
      }
      return;
    }
    if (multiSelected() && (e.key === "Enter" || e.altKey)) return;
    if (e.key === "Enter") {
      e.preventDefault();
      if (mod) editBlock(block);
      else if (active) {
        const cell = active.ctl.cellAt(active.anchor.row, active.anchor.col);
        if (cell) editCell(active.ctl, cell);
      } else edit(block);
    } else if ((e.key === "Delete" || (e.key === "Backspace" && multiSelected())) && !active) {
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

  // Copier / couper / coller les blocs sélectionnés (sans texte sélectionné dans la page).
  document.addEventListener("copy", (e) => {
    if (state.active && !state.editing && !typing(e.target) && noTextSelection()) return copyCells(e, false);
    if (state.editing || typing(e.target) || !state.selected || !noTextSelection() || state.active) return;
    e.clipboardData?.setData("text/plain", selectionSource());
    e.preventDefault();
  });
  document.addEventListener("cut", (e) => {
    if (state.active && !state.editing && !typing(e.target) && noTextSelection()) return copyCells(e, true);
    if (state.editing || typing(e.target) || !state.selected || !noTextSelection() || state.active) return;
    e.clipboardData?.setData("text/plain", selectionSource());
    e.preventDefault();
    remove();
  });
  document.addEventListener("paste", (e) => {
    if (state.active && !state.editing && !typing(e.target)) return pasteCells(e);
    if (state.editing || typing(e.target) || state.active) return;
    // Tableau HTML (page web, assistant, tableur), TSV ou CSV : converti en tableau Markdown.
    const text = clipboardMarkdown(e.clipboardData) ?? e.clipboardData?.getData("text/plain");
    if (!text?.trim()) return;
    e.preventDefault();
    send({ type: "insert", version: state.version, line: selectionEnd() ?? state.lines.length, text });
  });
}
