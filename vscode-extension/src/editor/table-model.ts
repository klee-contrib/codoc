// Tableaux GFM de l'éditeur visuel : lecture des lignes source en modèle (cellules brutes Markdown), modifications
// (cellule, lignes, colonnes) et réécriture alignée. Pur, partagé entre la webview et les tests.

import type { Align, TableOp } from "./table-ops.js";

export interface TableModel {
  /** Préfixe commun des lignes (indentation, `> ` d'un panneau). */
  prefix: string;
  aligns: Align[];
  /** Ligne 0 = en-tête, puis lignes du corps ; cellules en Markdown brut. */
  rows: string[][];
}

const PREFIX_RE = /^[ \t]*(?:>[ \t]?)*/;

/** Découpe une ligne de tableau sur les `|` non échappés, sans les `|` de bord. */
export function splitRow(line: string): string[] {
  let text = line.trim();
  if (text.startsWith("|")) text = text.slice(1);
  if (text.endsWith("|") && !text.endsWith("\\|")) text = text.slice(0, -1);
  const cells: string[] = [];
  let cell = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\\" && text[i + 1] === "|") {
      cell += "\\|";
      i++;
    } else if (c === "|") {
      cells.push(cell.trim());
      cell = "";
    } else {
      cell += c;
    }
  }
  cells.push(cell.trim());
  return cells;
}

function parseAlign(cell: string): Align {
  const left = cell.startsWith(":");
  const right = cell.endsWith(":");
  return left && right ? "center" : right ? "right" : left ? "left" : null;
}

export function parseTable(lines: readonly string[]): TableModel | undefined {
  if (lines.length < 2) return undefined;
  const prefix = lines[0].match(PREFIX_RE)?.[0] ?? "";
  const strip = (l: string) => (l.startsWith(prefix) ? l.slice(prefix.length) : l.replace(PREFIX_RE, ""));
  const [header, delimiter, ...body] = lines.map(strip);
  const aligns = splitRow(delimiter).map(parseAlign);
  const width = aligns.length;
  const fit = (cells: string[]) => Array.from({ length: width }, (_, i) => cells[i] ?? "");
  return { prefix, aligns, rows: [fit(splitRow(header)), ...body.filter((l) => l.trim()).map((l) => fit(splitRow(l)))] };
}

const delimiterFor = (align: Align, width: number): string => {
  const dashes = "-".repeat(width - (align === "center" ? 2 : align ? 1 : 0));
  return align === "center" ? `:${dashes}:` : align === "left" ? `:${dashes}` : align === "right" ? `${dashes}:` : dashes;
};

export function serializeTable(model: TableModel): string[] {
  const colons = (a: Align) => (a === "center" ? 2 : a ? 1 : 0);
  const widths = model.aligns.map((a, c) => Math.max(3 + colons(a), ...model.rows.map((r) => r[c].length)));
  const line = (cells: string[]) => `${model.prefix}| ${cells.map((cell, c) => cell.padEnd(widths[c])).join(" | ")} |`;
  return [line(model.rows[0]), line(model.aligns.map((a, c) => delimiterFor(a, widths[c]))), ...model.rows.slice(1).map(line)];
}

/** Texte saisi → cellule Markdown : retours à la ligne en `<br>`, `|` échappés. */
export const toCell = (text: string): string =>
  text
    .trim()
    .replace(/\r?\n/g, "<br>")
    .replace(/(^|[^\\])\|/g, "$1\\|");

/** Cellule Markdown → texte à éditer (inverse de `toCell`). */
export const fromCell = (cell: string): string => cell.replace(/<br\s*\/?>/gi, "\n");

/** L'opération exige-t-elle le format HTML (le Markdown n'a ni fusion, ni largeurs, ni fonds, ni colonne d'en-tête) ? */
export const needsHtml = (op: TableOp): boolean =>
  op.op === "merge" || op.op === "widths" || op.op === "bg" || (op.op === "header" && (op.axis === "col" ? op.on : !op.on));

/** Applique une opération (copie) ; undefined si elle est impossible (dernière colonne, en-tête…). */
export function applyTableOp(model: TableModel, op: TableOp): TableModel | undefined {
  const rows = model.rows.map((r) => [...r]);
  const aligns = [...model.aligns];
  const width = aligns.length;
  switch (op.op) {
    case "set":
      if (!rows[op.row] || op.col >= width) return undefined;
      rows[op.row][op.col] = toCell(op.value);
      break;
    case "insertRow":
      rows.splice(Math.max(1, Math.min(op.at, rows.length)), 0, Array(width).fill(""));
      break;
    case "deleteRow":
      if (op.row < 1 || op.row >= rows.length) return undefined;
      rows.splice(op.row, 1);
      break;
    case "insertCol": {
      const at = Math.max(0, Math.min(op.at, width));
      aligns.splice(at, 0, null);
      rows.forEach((r, i) => r.splice(at, 0, i === 0 ? `Colonne ${width + 1}` : ""));
      break;
    }
    case "deleteCol":
      if (width <= 1 || op.col >= width) return undefined;
      aligns.splice(op.col, 1);
      rows.forEach((r) => r.splice(op.col, 1));
      break;
    case "align":
      if (op.col >= width) return undefined;
      aligns[op.col] = op.align;
      break;
    case "moveRow": {
      if (op.row < 1 || op.to < 1 || op.row >= rows.length || op.to >= rows.length) return undefined;
      const [row] = rows.splice(op.row, 1);
      rows.splice(op.to, 0, row);
      break;
    }
    case "moveCol": {
      if (op.col >= width || op.to < 0 || op.to >= width) return undefined;
      const [align] = aligns.splice(op.col, 1);
      aligns.splice(op.to, 0, align);
      rows.forEach((r) => r.splice(op.to, 0, ...r.splice(op.col, 1)));
      break;
    }
    case "header":
      // Ligne d'en-tête toujours présente, jamais de colonne d'en-tête : le reste passe par le HTML.
      if (needsHtml(op)) return undefined;
      break;
    case "merge":
    case "split":
    case "widths":
    case "bg":
      return undefined; // pas de fusion, largeur ni fond en Markdown : cf. `applyTableOps`
  }
  return { prefix: model.prefix, aligns, rows };
}
