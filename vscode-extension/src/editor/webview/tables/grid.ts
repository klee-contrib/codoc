// Tableaux : géométrie de la grille (rectangles de sélection, cellules fusionnées, parcours).
import type { Rect } from "../../table-ops.js";
import type { Pos, TableCtl } from "./ctl.js";

export const inRect = (r: Rect, p: Pos) => p.row >= r.top && p.row <= r.bottom && p.col >= r.left && p.col <= r.right;
export const single = (r: Rect) => r.top === r.bottom && r.left === r.right;

export function rowsOf(r: Rect): number[] {
  return Array.from({ length: r.bottom - r.top + 1 }, (_, i) => r.top + i);
}
export function colsOf(r: Rect): number[] {
  return Array.from({ length: r.right - r.left + 1 }, (_, i) => r.left + i);
}

/** Origine (coin haut-gauche) de la cellule, fusionnée ou non, qui couvre (row, col). */
export function originOf(ctl: TableCtl, row: number, col: number): Pos | undefined {
  const cell = ctl.cellAt(row, col);
  return cell && ctl.pos(cell);
}
export function isOrigin(ctl: TableCtl, row: number, col: number): boolean {
  const o = originOf(ctl, row, col);
  return !!o && o.row === row && o.col === col;
}

/** Cellule suivante (`dir` 1) ou précédente (-1) dans l'ordre de lecture, en sautant les cellules fusionnées. */
export function stepCell(ctl: TableCtl, from: Pos, dir: 1 | -1): Pos | undefined {
  const start = ctl.cellAt(from.row, from.col);
  for (let i = from.row * ctl.width + from.col + dir; i >= 0 && i < ctl.height * ctl.width; i += dir) {
    const row = Math.floor(i / ctl.width);
    const col = i % ctl.width;
    if (ctl.cellAt(row, col) !== start && isOrigin(ctl, row, col)) return { row, col };
  }
  return undefined;
}
