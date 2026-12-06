// Tableaux : décoration du rendu, sélection de cellules, barre d'outils, menu contextuel, édition de cellule.
import { fromCell, toCell } from "../../table-model.js";
import type { Align, Rect } from "../../table-ops.js";
import { button, docEl, h, handle, hideFloating, placeAbove, tableBar } from "../dom.js";
import { closeMenus } from "../palette-ui.js";
import { editSource, richEdit } from "../rich-edit.js";
import { select } from "../block-select.js";
import { beginEdit, endEdit, state } from "../state.js";
import { cleanCellHtml, toMarkdown } from "../serialize.js";
import { ctls, type Pos, type TableCtl, tableOp } from "./ctl.js";

const inRect = (r: Rect, p: Pos) => p.row >= r.top && p.row <= r.bottom && p.col >= r.left && p.col <= r.right;
const single = (r: Rect) => r.top === r.bottom && r.left === r.right;

export function decorateTable(ctl: TableCtl): void {
  ctls.push(ctl);
  const { el: table } = ctl;
  table.classList.add("codoc-table");
  const wrap = h("div", { className: "codoc-table-wrap" });
  const host = ctl.kind === "gfm" ? table : table;
  host.replaceWith(wrap);
  wrap.append(
    host,
    button("+", "Ajouter une colonne à droite", () => tableOp(ctl, { op: "insertCol", at: ctl.width }), "codoc-table-add codoc-add-col"),
    button("+", "Ajouter une ligne en bas", () => tableOp(ctl, { op: "insertRow", at: ctl.height }, { row: ctl.height, col: 0, edit: true }), "codoc-table-add codoc-add-row"),
  );
  // Tableau Markdown de premier niveau : le conteneur porte `data-block` (sélection, édition brute).
  if (ctl.kind === "gfm" && table.dataset.block) {
    wrap.dataset.block = table.dataset.block;
    table.removeAttribute("data-block");
    wrap.classList.add("codoc-block");
    ctl.box = wrap;
  }

  const cellOf = (e: Event) => {
    const cell = (e.target as HTMLElement).closest<HTMLTableCellElement>("td, th");
    return cell && cell.closest("table") === table ? cell : undefined;
  };
  table.addEventListener("mousedown", (e) => {
    const cell = cellOf(e);
    if (!cell || state.editing || e.button !== 0) return;
    const p = ctl.pos(cell);
    if (!p) return;
    // Pas de sélection de texte ni de glisser-déposer natif : le glissé sélectionne des cellules.
    if (e.detail === 1) {
      e.preventDefault();
      getSelection()?.removeAllRanges();
    }
    if (e.shiftKey && state.active?.ctl === ctl) {
      e.preventDefault();
      setActive(ctl, state.active.anchor, p);
      return;
    }
    setActive(ctl, p);
    const over = (ev: MouseEvent) => {
      const other = cellOf(ev);
      const q = other && ctl.pos(other);
      if (q && state.active?.ctl === ctl && (q.row !== p.row || q.col !== p.col)) {
        getSelection()?.removeAllRanges();
        setActive(ctl, p, q);
      }
    };
    table.addEventListener("mouseover", over);
    document.addEventListener("mouseup", () => table.removeEventListener("mouseover", over), { once: true });
  });
  table.addEventListener("dblclick", (e) => {
    const cell = cellOf(e);
    if (cell && !state.editing) {
      e.preventDefault();
      e.stopPropagation();
      editCell(ctl, cell);
    }
  });
  table.addEventListener("contextmenu", (e) => {
    const cell = cellOf(e);
    if (!cell || state.editing) return;
    e.preventDefault();
    const p = ctl.pos(cell);
    if (p && !(state.active?.ctl === ctl && inRect(state.active.rect, p))) setActive(ctl, p);
    tableMenu(ctl, e.clientX, e.clientY);
  });
}

// Sélection de cellules et barre du tableau

export function clearCellSelection(): void {
  docEl.querySelectorAll(".codoc-cell-sel, .codoc-cell-active").forEach((c) => c.classList.remove("codoc-cell-sel", "codoc-cell-active"));
  state.active = undefined;
  tableBar.style.display = "none";
}

export function setActive(ctl: TableCtl, anchor: Pos, focus: Pos = anchor): void {
  clearCellSelection();
  const rect = ctl.cover(anchor, focus);
  state.active = { ctl, anchor, focus, rect };
  for (let r = rect.top; r <= rect.bottom; r++) for (let c = rect.left; c <= rect.right; c++) ctl.cellAt(r, c)?.classList.add("codoc-cell-sel");
  ctl.cellAt(anchor.row, anchor.col)?.classList.add("codoc-cell-active");
  const block = ctl.box.closest<HTMLElement>("[data-block]");
  if (block && block.dataset.block !== state.selected) select(block);
  showTableBar();
}

function rowsOf(r: Rect) {
  return Array.from({ length: r.bottom - r.top + 1 }, (_, i) => r.top + i);
}
function colsOf(r: Rect) {
  return Array.from({ length: r.right - r.left + 1 }, (_, i) => r.left + i);
}

/** Actions possibles sur la sélection courante (barre et menu contextuel). */
function tableActions(): { label: string; title: string; run: () => void; enabled: boolean; danger?: boolean }[] {
  const active = state.active;
  if (!active) return [];
  const { ctl, rect, anchor } = active;
  const gfm = ctl.kind === "gfm";
  const rows = rowsOf(rect);
  const cols = colsOf(rect);
  const nRows = rows.length > 1 ? ` (${rows.length})` : "";
  const nCols = cols.length > 1 ? ` (${cols.length})` : "";
  const delRows = rows.length < ctl.height && !(gfm && rect.top === 0);
  return [
    { label: "＋ Ligne ↑", title: "Insérer une ligne au-dessus", enabled: !(gfm && rect.top === 0), run: () => tableOp(ctl, { op: "insertRow", at: rect.top }, { row: rect.top, col: rect.left }) },
    { label: "＋ Ligne ↓", title: "Insérer une ligne en dessous", enabled: true, run: () => tableOp(ctl, { op: "insertRow", at: rect.bottom + 1 }, { row: rect.bottom + 1, col: rect.left }) },
    { label: "＋ Col. ←", title: "Insérer une colonne à gauche", enabled: true, run: () => tableOp(ctl, { op: "insertCol", at: rect.left }, { row: rect.top, col: rect.left }) },
    { label: "＋ Col. →", title: "Insérer une colonne à droite", enabled: true, run: () => tableOp(ctl, { op: "insertCol", at: rect.right + 1 }, { row: rect.top, col: rect.right + 1 }) },
    {
      label: `🗑 Ligne${nRows}`,
      title: gfm && rect.top === 0 ? "La ligne d'en-tête d'un tableau Markdown ne peut pas être supprimée" : "Supprimer la ou les lignes sélectionnées",
      enabled: delRows,
      danger: true,
      run: () => tableOp(ctl, rows.reverse().map((row) => ({ op: "deleteRow", row })), { row: Math.min(rect.top, ctl.height - rows.length - 1), col: rect.left }),
    },
    {
      label: `🗑 Colonne${nCols}`,
      title: "Supprimer la ou les colonnes sélectionnées",
      enabled: cols.length < ctl.width,
      danger: true,
      run: () => tableOp(ctl, cols.reverse().map((col) => ({ op: "deleteCol", col })), { row: rect.top, col: Math.min(rect.left, ctl.width - cols.length - 1) }),
    },
    {
      label: "⊞ Fusionner",
      title: gfm ? "Fusionner les cellules (le tableau passe en HTML, seul format qui le permet)" : "Fusionner les cellules sélectionnées",
      enabled: !single(rect),
      run: () => tableOp(ctl, { op: "merge", rect }, { row: rect.top, col: rect.left }),
    },
    {
      label: "⊟ Diviser",
      title: "Diviser la cellule fusionnée",
      enabled: ctl.merged(anchor.row, anchor.col),
      run: () => tableOp(ctl, { op: "split", row: anchor.row, col: anchor.col }, anchor),
    },
  ];
}

export function showTableBar(): void {
  const active = state.active;
  if (!active || state.editing) return;
  const { rect } = active;
  const count = single(rect) ? [] : [h("span", { className: "codoc-hint", textContent: `${rect.bottom - rect.top + 1} × ${rect.right - rect.left + 1}` })];
  tableBar.replaceChildren(
    h("span", { className: "codoc-table-bar-title", textContent: "Tableau" }),
    ...tableActions().map((a) => {
      const b = button(a.label, a.title, a.run, `codoc-btn${a.danger ? " codoc-danger" : ""}`);
      b.disabled = !a.enabled;
      return b;
    }),
    ...count,
  );
  tableBar.style.display = "flex";
  placeAbove(tableBar, active.ctl.el);
  // Ne pas recouvrir la poignée du bloc (barre bleue) : la barre du tableau passe au-dessus d'elle.
  if (handle.style.display !== "none") {
    const a = tableBar.getBoundingClientRect();
    const b = handle.getBoundingClientRect();
    const overlap = a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    if (overlap) {
      const above = b.top - tableBar.offsetHeight - 4;
      // Pas la place au-dessus (haut de la vue, sous la barre d'outils) : sous le tableau.
      const top = above >= 40 ? above : active.ctl.el.getBoundingClientRect().bottom + 4;
      tableBar.style.top = `${top + window.scrollY}px`;
    }
  }
}

export function editCell(ctl: TableCtl, cell: HTMLTableCellElement): void {
  const p = ctl.pos(cell);
  if (!p || state.editing) return;
  const raw = ctl.raw(p.row, p.col);
  const neighbour = (e: KeyboardEvent): Pos | undefined => {
    if (e.key === "Enter" && !e.shiftKey) return p.row + 1 < ctl.height ? { row: p.row + 1, col: p.col } : undefined;
    const index = p.row * ctl.width + p.col + (e.shiftKey ? -1 : 1);
    return index >= 0 && index < ctl.height * ctl.width ? { row: Math.floor(index / ctl.width), col: index % ctl.width } : undefined;
  };
  let next: Pos | undefined;
  const navigate = (e: KeyboardEvent) => {
    if (e.key !== "Tab" && !(e.key === "Enter" && !e.shiftKey)) return undefined;
    next = neighbour(e);
    return "commit" as const;
  };
  const save = (value: string) => {
    tableOp(ctl, { op: "set", row: p.row, col: p.col, value }, next && { ...next, edit: true });
  };
  const afterNoChange = () => {
    if (!state.editing && next) {
      const target = ctl.cellAt(next.row, next.col);
      next = undefined;
      if (target) editCell(ctl, target);
    }
  };

  if (ctl.kind === "gfm" && toCell(toMarkdown(cell, "<br>")) === raw) {
    richEdit(cell, { br: "<br>", multiline: true, commit: (value) => save(value), navigate, onDone: afterNoChange, markdown: () => plainCell(ctl, cell, p, fromCell(raw)) });
  } else if (ctl.kind === "html" && !/\n\s*\n/.test(raw)) {
    richEdit(cell, { br: "<br>", multiline: true, value: () => cleanCellHtml(cell), commit: (value) => save(value), navigate, onDone: afterNoChange });
  } else {
    plainCell(ctl, cell, p, ctl.kind === "gfm" ? fromCell(raw) : raw);
  }
}

/** Édition du source brut d'une cellule (Markdown ou HTML) quand l'édition en place n'est pas sûre. */
function plainCell(ctl: TableCtl, cell: HTMLTableCellElement, p: Pos, source: string): void {
  beginEdit();
  hideFloating();
  const rendered = cell.innerHTML;
  cell.textContent = source;
  cell.contentEditable = "plaintext-only";
  cell.classList.add("codoc-cell-editing");
  cell.focus();
  getSelection()?.selectAllChildren(cell);
  let done = false;
  const finish = (save: boolean) => {
    if (done) return;
    done = true;
    cell.contentEditable = "false";
    cell.classList.remove("codoc-cell-editing");
    const text = cell.innerText.replace(/\n$/, "");
    if (save && text !== source) return tableOp(ctl, { op: "set", row: p.row, col: p.col, value: ctl.kind === "gfm" ? text : text.trim() }, p);
    endEdit();
    cell.innerHTML = rendered;
  };
  cell.addEventListener("blur", () => finish(true), { once: true });
  cell.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Escape") {
      e.preventDefault();
      finish(false);
    } else if ((e.key === "Enter" && (e.ctrlKey || !e.shiftKey) && ctl.kind === "gfm") || (e.key === "Enter" && e.ctrlKey)) {
      e.preventDefault();
      finish(true);
    }
  });
}

function tableMenu(ctl: TableCtl, x: number, y: number): void {
  closeMenus();
  if (!state.active) return;
  const { anchor } = state.active;
  const item = (label: string, run: () => void, enabled = true, title = "") =>
    h("button", {
      className: "codoc-menu-item",
      type: "button",
      textContent: label,
      title,
      disabled: !enabled,
      onclick: () => {
        closeMenus();
        run();
      },
    });
  const sep = () => h("hr");
  const cell = ctl.cellAt(anchor.row, anchor.col);
  const gfm = ctl.kind === "gfm";
  const align = (label: string, value: Align) => item(label, () => tableOp(ctl, { op: "align", col: anchor.col, align: value }, anchor));
  const menu = (state.menuEl = h(
    "div",
    { className: "codoc-menu" },
    item("Modifier la cellule", () => cell && editCell(ctl, cell)),
    sep(),
    ...tableActions().map((a) => item(a.label.replace(/^[＋🗑⊞⊟] /u, (m) => m), a.run, a.enabled, a.title)),
    ...(gfm
      ? [
          sep(),
          item("Monter la ligne", () => tableOp(ctl, { op: "moveRow", row: anchor.row, to: anchor.row - 1 }, { row: anchor.row - 1, col: anchor.col }), anchor.row > 1),
          item("Descendre la ligne", () => tableOp(ctl, { op: "moveRow", row: anchor.row, to: anchor.row + 1 }, { row: anchor.row + 1, col: anchor.col }), anchor.row > 0 && anchor.row < ctl.height - 1),
          sep(),
          align("Aligner à gauche", "left"),
          align("Centrer", "center"),
          align("Aligner à droite", "right"),
          align("Alignement par défaut", null),
        ]
      : []),
    sep(),
    item("Modifier le source du tableau", () => editSource(ctl.box, ctl.range)),
  ));
  document.body.append(menu);
  const { offsetWidth: w, offsetHeight: hgt } = menu;
  menu.style.left = `${Math.min(x, window.innerWidth - w - 4) + window.scrollX}px`;
  menu.style.top = `${Math.min(y, window.innerHeight - hgt - 4) + window.scrollY}px`;
}

/** Écouteur global : un clic hors du tableau, de sa barre et du menu efface la sélection de cellules. */
export function initTables(): void {
  document.addEventListener("mousedown", (e) => {
    const target = e.target as HTMLElement;
    if (state.active && !state.active.ctl.el.contains(target) && !tableBar.contains(target) && !state.menuEl?.contains(target)) clearCellSelection();
  });
}
