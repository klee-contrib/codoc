// Tableaux : contrôleur (TableCtl) qui relie un tableau rendu à ses lignes source, en GFM ou en HTML.
import { coverRect, domIndex, htmlHeaders, locateCell, parseHtmlTable } from "../../html-table-model.js";
import { parseTable } from "../../table-model.js";
import { applyTableOps, type Rect, type TableOp as Op } from "../../table-ops.js";
import { inlineMd, parseRange, type Range } from "../dom.js";
import { send, state } from "../state.js";

export type Pos = { row: number; col: number };
/** Tableau du rendu relié à ses lignes source, quel que soit son format. */
export interface TableCtl {
  kind: "gfm" | "html";
  el: HTMLTableElement;
  /** Élément qui porte `data-block` (sélection, insertion) ou le tableau. */
  box: HTMLElement;
  range: Range;
  height: number;
  width: number;
  pos(cell: HTMLTableCellElement): Pos | undefined;
  cellAt(row: number, col: number): HTMLTableCellElement | undefined;
  /** Rectangle couvrant deux positions (cellules fusionnées entières). */
  cover(a: Pos, b: Pos): Rect;
  /** Peut-on diviser la cellule ? */
  merged(row: number, col: number): boolean;
  /** Nouvelles lignes source après les opérations, undefined si impossible. */
  apply(ops: Op[]): string[] | undefined;
  /** Valeur éditable de la cellule (Markdown pour GFM, HTML pour HTML). */
  raw(row: number, col: number): string;
  /** Ligne et colonne d'en-tête présentes. */
  headers: { row: boolean; col: boolean };
}

export const ctls: TableCtl[] = [];

export function gfmCtl(el: HTMLTableElement): TableCtl {
  const range = parseRange(el.dataset.table)!;
  const model = () => parseTable(state.lines.slice(range[0], range[1]));
  const m = model();
  const ctl: TableCtl = {
    kind: "gfm",
    el,
    box: el,
    range,
    height: m?.rows.length ?? 0,
    width: m?.aligns.length ?? 0,
    pos(cell) {
      const tr = cell.parentElement as HTMLTableRowElement;
      const inHead = tr.parentElement?.tagName === "THEAD";
      const bodyIndex = [...(tr.parentElement?.children ?? [])].indexOf(tr);
      return { row: inHead ? 0 : bodyIndex + 1, col: cell.cellIndex };
    },
    cellAt(row, col) {
      const tr = row === 0 ? el.tHead?.rows[0] : el.tBodies[0]?.rows[row - 1];
      return tr?.cells[col];
    },
    cover: (a, b) => ({ top: Math.min(a.row, b.row), left: Math.min(a.col, b.col), bottom: Math.max(a.row, b.row), right: Math.max(a.col, b.col) }),
    merged: () => false,
    raw: (row, col) => m?.rows[row]?.[col] ?? "",
    headers: { row: true, col: false },
    apply(ops) {
      const gfm = model();
      return gfm && applyTableOps({ kind: "gfm", model: gfm }, ops, (cell) => inlineMd.renderInline(cell));
    },
  };
  return ctl;
}

export function htmlCtl(box: HTMLElement): TableCtl | undefined {
  const range = parseRange(box.dataset.htmlTable)!;
  const model = parseHtmlTable(state.lines.slice(range[0], range[1]));
  const el = box.querySelector("table");
  if (!model || !el || el.rows.length !== model.grid.length) return undefined;
  const origin = (row: number, col: number): Pos | undefined => {
    const cell = model.grid[row]?.[col];
    if (!cell) return undefined;
    for (let r = 0; r <= row; r++) for (let c = 0; c <= col; c++) if (model.grid[r][c] === cell) return { row: r, col: c };
    return undefined;
  };
  return {
    kind: "html",
    el,
    box,
    range,
    height: model.grid.length,
    width: model.grid[0]?.length ?? 0,
    pos: (cell) => locateCell(model, (cell.parentElement as HTMLTableRowElement).rowIndex, cell.cellIndex),
    cellAt(row, col) {
      const o = origin(row, col);
      const index = o && domIndex(model, o.row, o.col);
      return o && index !== undefined ? el.rows[o.row]?.cells[index] : undefined;
    },
    cover: (a, b) => coverRect(model.grid, a, b),
    merged: (row, col) => {
      const cell = model.grid[row]?.[col];
      return !!cell && (model.grid[row][col + 1] === cell || model.grid[row + 1]?.[col] === cell || model.grid[row][col - 1] === cell || model.grid[row - 1]?.[col] === cell);
    },
    raw: (row, col) => model.grid[row]?.[col]?.html ?? "",
    headers: htmlHeaders(model),
    apply: (ops) => applyTableOps({ kind: "html", table: model }, ops, (cell) => inlineMd.renderInline(cell)),
  };
}

export function tableOp(ctl: TableCtl, ops: Op | Op[], next?: Pos & { edit?: boolean }): void {
  const updated = ctl.apply(Array.isArray(ops) ? ops : [ops]);
  if (!updated) return;
  const [start, end] = ctl.range;
  state.pendingCell = next ? { table: start, row: next.row, col: next.col, edit: !!next.edit } : undefined;
  send({ type: "replace", version: state.version, start, end, text: updated.join("\n") });
}
