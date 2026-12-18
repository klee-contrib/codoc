// Application d'un message `render` de l'hôte au DOM, et décoration des blocs rendus.
import { blocks, button, docEl, h, hideFloating, parseRange } from "./dom.js";
import { closeMenus, openPalette } from "./palette-ui.js";
import { editBlock } from "./rich-edit.js";
import { DRAG_TYPE, restoreSelection, select } from "./block-select.js";
import { endEdit, send, state } from "./state.js";
import { ctls, gfmCtl, htmlCtl } from "./tables/ctl.js";
import { editCell } from "./tables/cell-edit.js";
import { decorateTable, setActive } from "./tables/ui.js";
import { applyBusts } from "./drawio.js";
import { renderDiagrams } from "./diagrams.js";
import { renderSwagger } from "./swagger.js";

export function render(html: string, newLines: string[], newVersion: number, focusLine?: number): void {
  const scroll = window.scrollY;
  state.lines = newLines;
  state.version = newVersion;
  endEdit();
  closeMenus();
  hideFloating();
  docEl.innerHTML = html;
  decorate();
  window.scrollTo(0, scroll);

  if (focusLine !== undefined) {
    const block = blocks().find((b) => parseRange(b.dataset.block)?.[0] === focusLine);
    if (block) {
      select(block);
      block.scrollIntoView({ block: "nearest" });
      if (!block.querySelector("table")) editBlock(block, true);
    }
  } else if (state.selected) restoreSelection();
  if (state.pendingCell) {
    const { table, row, col, edit } = state.pendingCell;
    state.pendingCell = undefined;
    const ctl = ctls.find((t) => t.range[0] === table);
    const cell = ctl?.cellAt(row, col);
    if (ctl && cell) {
      setActive(ctl, { row, col });
      if (edit) editCell(ctl, cell);
    }
  }
}

function decorate(): void {
  // Médias relatifs du HTML brut : résolus par rapport au document (source gardée dans data-src).
  for (const media of docEl.querySelectorAll<HTMLImageElement | HTMLVideoElement>("img[src]:not([data-src]), video[src]:not([data-src])")) {
    const src = media.getAttribute("src")!;
    media.dataset.src = src;
    if (state.base && !/^[a-z][\w+.-]*:|^\/\/|^#/i.test(src)) media.src = state.base + src.split("/").map(encodeURIComponent).join("/");
  }
  applyBusts();
  renderDiagrams();
  renderSwagger();
  ctls.length = 0;
  for (const table of docEl.querySelectorAll<HTMLTableElement>("table[data-table]")) decorateTable(gfmCtl(table));
  for (const wrap of docEl.querySelectorAll<HTMLElement>("[data-html-table]")) {
    const ctl = htmlCtl(wrap);
    if (ctl) decorateTable(ctl);
  }

  const all = blocks();
  for (const block of all) {
    block.classList.add("codoc-block");
    const range = parseRange(block.dataset.block)!;
    block.after(insertZone(range[1]));
  }
  if (all.length) all[0].before(insertZone(parseRange(all[0].dataset.block)![0]));
  else docEl.append(h("p", { className: "codoc-empty", textContent: "Document vide : utilisez « ＋ Insérer »." }));

  for (const box of docEl.querySelectorAll<HTMLInputElement>("input.codoc-task")) {
    box.disabled = false;
    box.addEventListener("click", (e) => {
      e.stopPropagation();
      const line = box.closest<HTMLElement>("[data-line]")?.dataset.line;
      if (line) send({ type: "toggleTask", version: state.version, line: Number(line) });
    });
  }
}

function insertZone(line: number): HTMLElement {
  const zone = h("div", { className: "codoc-ins" }, button("+", "Insérer ici", () => openPalette({ mode: "block", line }), "codoc-ins-btn"));
  zone.dataset.line = String(line);
  zone.addEventListener("dragover", (e) => {
    if (!e.dataTransfer?.types.includes(DRAG_TYPE)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    zone.classList.add("codoc-drop");
  });
  zone.addEventListener("dragleave", () => zone.classList.remove("codoc-drop"));
  zone.addEventListener("drop", (e) => {
    zone.classList.remove("codoc-drop");
    const ranges = (e.dataTransfer?.getData(DRAG_TYPE) ?? "").split(",").map(parseRange).filter((r): r is [number, number] => !!r);
    if (!ranges.length) return;
    e.preventDefault();
    if (ranges.length > 1) send({ type: "moveMany", version: state.version, ranges, to: line });
    else send({ type: "move", version: state.version, start: ranges[0][0], end: ranges[0][1], to: line });
    select(undefined);
  });
  return zone;
}
