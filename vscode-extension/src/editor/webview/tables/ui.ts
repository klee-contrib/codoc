// Tableaux : décoration du rendu, redimensionnement des colonnes, sélection de cellules et barre du tableau.
// Voir aussi grid.ts (géométrie), cell-edit.ts (édition de cellule), keys.ts (clavier, presse-papiers), menu.ts.
import { button, docEl, h, handle, placeAbove, tableBar } from "../dom.js";
import { select } from "../block-select.js";
import { state } from "../state.js";
import { editCell } from "./cell-edit.js";
import { ctls, type Pos, type TableCtl, tableOp } from "./ctl.js";
import { inRect, single } from "./grid.js";
import { tableActions, tableMenu } from "./menu.js";

/** Largeurs affichées des colonnes, en pixels (mesurées sur une cellule non fusionnée de chaque colonne). */
function columnWidths(ctl: TableCtl): number[] {
  return Array.from({ length: ctl.width }, (_, col) => {
    for (let row = 0; row < ctl.height; row++) {
      const cell = ctl.cellAt(row, col);
      if (cell?.colSpan === 1) return cell.getBoundingClientRect().width;
    }
    return 80;
  });
}

/** Largeur minimale d'une colonne redimensionnée, en pixels. */
const MIN_COL = 80;

/**
 * Glisser horizontalement depuis `x0` : `next(dx)` donne les largeurs des colonnes, aperçu en direct (colgroup),
 * puis largeurs enregistrées au relâchement (`data-widths`).
 */
function dragWidths(ctl: TableCtl, x0: number, next: (dx: number) => number[]): void {
  const { el } = ctl;
  let widths: number[] | undefined;
  const move = (e: MouseEvent) => {
    widths = next(e.clientX - x0);
    el.querySelector(":scope > colgroup")?.remove();
    el.prepend(h("colgroup", {}, ...widths.map((w) => {
      const c = h("col");
      c.style.width = `${w}px`;
      return c;
    })));
    Object.assign(el.style, { tableLayout: "fixed", width: `${widths.reduce((a, b) => a + b, 0)}px`, minWidth: "0" });
  };
  document.body.style.cursor = "col-resize";
  document.addEventListener("mousemove", move);
  document.addEventListener(
    "mouseup",
    () => {
      document.removeEventListener("mousemove", move);
      document.body.style.cursor = "";
      if (widths) tableOp(ctl, { op: "widths", widths }, state.active?.ctl === ctl ? state.active.anchor : undefined);
    },
    { once: true },
  );
}

/** Glisser le bord droit de la colonne `col`. */
function resizeColumn(ctl: TableCtl, col: number, x0: number): void {
  const widths = columnWidths(ctl).map(Math.round);
  const start = widths[col];
  dragWidths(ctl, x0, (dx) => widths.map((w, i) => (i === col ? Math.max(MIN_COL, Math.round(start + dx)) : w)));
}

/** Glisser le coin du cadre : toutes les colonnes s'élargissent (ou rétrécissent) proportionnellement. */
function resizeTable(ctl: TableCtl, x0: number): void {
  const widths = columnWidths(ctl);
  const total = widths.reduce((a, b) => a + b, 0) || 1;
  dragWidths(ctl, x0, (dx) => {
    const factor = Math.max(total + dx, MIN_COL * widths.length) / total;
    return widths.map((w) => Math.max(MIN_COL, Math.round(w * factor)));
  });
}

export function decorateTable(ctl: TableCtl): void {
  ctls.push(ctl);
  const { el: table } = ctl;
  table.classList.add("codoc-table");
  const wrap = h("div", { className: "codoc-table-wrap" });
  table.replaceWith(wrap);
  // Coin bas-droit du cadre : élargir ou rétrécir tout le tableau.
  const sizer = h("div", { className: "codoc-table-sizer", title: "Glisser pour élargir ou rétrécir tout le tableau" });
  sizer.addEventListener("mousedown", (e) => {
    if (state.editing || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    resizeTable(ctl, e.clientX);
  });
  wrap.append(
    table,
    button("+", "Ajouter une colonne à droite", () => tableOp(ctl, { op: "insertCol", at: ctl.width }), "codoc-table-add codoc-add-col"),
    button("+", "Ajouter une ligne en bas", () => tableOp(ctl, { op: "insertRow", at: ctl.height }, { row: ctl.height, col: 0, edit: true }), "codoc-table-add codoc-add-row"),
    sizer,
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
  /** Colonne dont le bord droit est sous le pointeur (redimensionnement). */
  const edgeAt = (e: MouseEvent): number | undefined => {
    const cell = cellOf(e);
    const p = cell && ctl.pos(cell);
    if (!cell || !p) return undefined;
    const r = cell.getBoundingClientRect();
    if (r.right - e.clientX <= 6) return p.col + cell.colSpan - 1;
    return p.col > 0 && e.clientX - r.left <= 4 ? p.col - 1 : undefined;
  };
  table.addEventListener("mousemove", (e) => {
    if (!state.editing && e.buttons === 0) table.style.cursor = edgeAt(e) === undefined ? "" : "col-resize";
  });
  table.addEventListener("mousedown", (e) => {
    const edge = !state.editing && e.button === 0 ? edgeAt(e) : undefined;
    if (edge !== undefined) {
      e.preventDefault();
      e.stopPropagation();
      resizeColumn(ctl, edge, e.clientX);
      return;
    }
    const cell = cellOf(e);
    // Ctrl+clic : multi-sélection de blocs (selection.ts), pas de cellule.
    if (!cell || state.editing || e.button !== 0 || e.ctrlKey || e.metaKey) return;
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
    if (!state.editing && edgeAt(e) !== undefined) {
      // Double-clic sur un bord de colonne : largeurs automatiques.
      e.preventDefault();
      if (ctl.kind === "html") tableOp(ctl, { op: "widths", widths: undefined });
    } else if (cell && !state.editing) {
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
    button("⋯", "Autres actions : en-têtes, alignement, déplacement, couleur de fond, largeurs", (e) => {
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      tableMenu(active.ctl, r.left, r.bottom + 2);
    }),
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

/** Écouteur global : un clic hors du tableau, de sa barre et du menu efface la sélection de cellules. */
export function initTables(): void {
  document.addEventListener("mousedown", (e) => {
    const target = e.target as HTMLElement;
    if (state.active && !state.active.ctl.el.contains(target) && !tableBar.contains(target) && !state.menuEl?.contains(target)) clearCellSelection();
  });
}
