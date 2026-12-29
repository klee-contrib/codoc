// Tableaux : clavier et presse-papiers de la sélection de cellules (hors édition).
import type { Rect, TableOp as Op } from "../../table-ops.js";
import { inlineMd } from "../dom.js";
import { clipboardRows } from "../paste.js";
import { state } from "../state.js";
import { editCell } from "./cell-edit.js";
import { type Pos, type TableCtl, tableOp } from "./ctl.js";
import { colsOf, isOrigin, originOf, rowsOf, stepCell } from "./grid.js";
import { setActive } from "./ui.js";

/** Efface le contenu des cellules du rectangle. */
function clearCells(ctl: TableCtl, rect: Rect): void {
  const ops: Op[] = [];
  for (const row of rowsOf(rect)) for (const col of colsOf(rect)) if (isOrigin(ctl, row, col) && ctl.raw(row, col) !== "") ops.push({ op: "set", row, col, value: "" });
  if (ops.length) tableOp(ctl, ops, { row: rect.top, col: rect.left });
}

/**
 * Touches de la sélection de cellules (hors édition) : Tab / Maj+Tab et flèches déplacent la cellule active
 * (Tab sur la dernière cellule ajoute une ligne), F2 l'édite, Suppr / Retour arrière vident la sélection.
 * Renvoie `true` si la touche est traitée.
 */
export function tableKey(e: KeyboardEvent): boolean {
  const active = state.active;
  if (!active || e.altKey || e.ctrlKey || e.metaKey) return false;
  const { ctl, anchor } = active;
  const here = ctl.cover(anchor, anchor);
  const go = (p: Pos | undefined) => {
    e.preventDefault();
    if (p) {
      setActive(ctl, p);
      ctl.cellAt(p.row, p.col)?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    return true;
  };
  switch (e.key) {
    case "Tab": {
      const next = stepCell(ctl, anchor, e.shiftKey ? -1 : 1);
      if (next || e.shiftKey) return go(next);
      e.preventDefault();
      tableOp(ctl, { op: "insertRow", at: ctl.height }, { row: ctl.height, col: 0 });
      return true;
    }
    case "ArrowLeft":
      return e.shiftKey ? false : go(here.left > 0 ? originOf(ctl, anchor.row, here.left - 1) : undefined);
    case "ArrowRight":
      return e.shiftKey ? false : go(here.right + 1 < ctl.width ? originOf(ctl, anchor.row, here.right + 1) : undefined);
    case "ArrowUp":
      return e.shiftKey ? false : go(here.top > 0 ? originOf(ctl, here.top - 1, anchor.col) : undefined);
    case "ArrowDown":
      return e.shiftKey ? false : go(here.bottom + 1 < ctl.height ? originOf(ctl, here.bottom + 1, anchor.col) : undefined);
    case "F2": {
      e.preventDefault();
      const cell = ctl.cellAt(anchor.row, anchor.col);
      if (cell) editCell(ctl, cell);
      return true;
    }
    case "Delete":
    case "Backspace":
      e.preventDefault();
      clearCells(ctl, active.rect);
      return true;
  }
  return false;
}

/** Dernière copie de cellules : collée telle quelle dans un tableau du même format. */
let lastCopy: { text: string; kind: TableCtl["kind"] } | undefined;

/** Copie (ou coupe) les cellules sélectionnées en texte tabulé (Excel, Confluence, autre tableau). */
export function copyCells(e: ClipboardEvent, cut: boolean): void {
  const active = state.active;
  if (!active) return;
  const { ctl, rect } = active;
  const flat = (value: string) => value.replace(/\t/g, " ").replace(/\r?\n/g, " ");
  const text = rowsOf(rect)
    .map((row) => colsOf(rect).map((col) => (isOrigin(ctl, row, col) ? flat(ctl.raw(row, col)) : "")).join("\t"))
    .join("\n");
  e.clipboardData?.setData("text/plain", text);
  e.preventDefault();
  lastCopy = { text, kind: ctl.kind };
  if (cut) clearCells(ctl, rect);
}

/**
 * Colle un tableau (HTML, Markdown, TSV, CSV) ou un texte à partir de la cellule active (lignes et colonnes ajoutées au besoin) ;
 * une valeur seule remplit toute la sélection.
 */
export function pasteCells(e: ClipboardEvent): void {
  const active = state.active;
  const text = e.clipboardData?.getData("text/plain");
  if (!active || text === undefined) return;
  e.preventDefault();
  const { ctl, rect } = active;
  // Texte venu d'ailleurs (ou d'un tableau Markdown) dans un tableau HTML : rendu en HTML.
  const asHtml = ctl.kind === "html" && !(lastCopy?.kind === "html" && lastCopy.text === text);
  const values = clipboardRows(e.clipboardData) ?? text.replace(/\r?\n$/, "").split(/\r?\n/).map((line) => line.split("\t"));
  const fill = values.length === 1 && values[0].length === 1;
  const height = fill ? rect.bottom - rect.top + 1 : values.length;
  const width = fill ? rect.right - rect.left + 1 : Math.max(...values.map((r) => r.length));
  const ops: Op[] = [];
  for (let at = ctl.height; at < rect.top + height; at++) ops.push({ op: "insertRow", at });
  for (let at = ctl.width; at < rect.left + width; at++) ops.push({ op: "insertCol", at });
  for (let r = 0; r < height; r++) {
    for (let c = 0; c < width; c++) {
      const [row, col] = [rect.top + r, rect.left + c];
      const value = fill ? values[0][0] : values[r][c];
      if (value === undefined || (row < ctl.height && col < ctl.width && !isOrigin(ctl, row, col))) continue;
      ops.push({ op: "set", row, col, value: asHtml ? inlineMd.renderInline(value) : value });
    }
  }
  tableOp(ctl, ops, { row: rect.top, col: rect.left });
}
