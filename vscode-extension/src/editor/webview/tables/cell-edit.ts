// Tableaux : édition d'une cellule (en place, ou source brut quand l'édition en place n'est pas sûre).
import { fromCell, toCell } from "../../table-model.js";
import { hideFloating } from "../dom.js";
import { richEdit } from "../rich-edit.js";
import { beginEdit, endEdit, state } from "../state.js";
import { cleanCellHtml, toMarkdown } from "../serialize.js";
import { type Pos, type TableCtl, tableOp } from "./ctl.js";
import { originOf, stepCell } from "./grid.js";

export function editCell(ctl: TableCtl, cell: HTMLTableCellElement): void {
  const p = ctl.pos(cell);
  if (!p || state.editing) return;
  const raw = ctl.raw(p.row, p.col);
  const neighbour = (e: KeyboardEvent): Pos | undefined => {
    if (e.key === "Enter" && !e.shiftKey) {
      const below = ctl.cover(p, p).bottom + 1;
      return below < ctl.height ? originOf(ctl, below, p.col) : undefined;
    }
    return stepCell(ctl, p, e.shiftKey ? -1 : 1);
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
