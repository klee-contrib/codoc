// Collage de tableaux venus d'ailleurs (tableur, CSV, réponse d'un assistant) : texte délimité → lignes de cellules
// → tableau GFM aligné. Pur, partagé entre la webview et les tests (la lecture du HTML est dans webview/paste.ts).

import { parseTable, serializeTable, toCell } from "./table-model.js";

export type Rows = string[][];

/** Découpe un texte délimité (guillemets doubles à la CSV, `""` pour un guillemet) ; undefined si un guillemet n'est pas fermé. */
export function parseDelimited(text: string, sep: string): Rows | undefined {
  const rows: Rows = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let wasQuoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (text[i + 1] === '"') field += text[++i];
      else quoted = false;
    } else if (ch === '"' && !wasQuoted && !field.trim()) {
      quoted = wasQuoted = true;
      field = "";
    } else if (ch === sep) {
      row.push(field);
      field = "";
      wasQuoted = false;
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      wasQuoted = false;
    } else {
      field += ch;
    }
  }
  if (quoted) return undefined;
  if (field || row.length) rows.push([...row, field]);
  return rows;
}

/** Tableau Markdown déjà formé (en-tête, ligne de séparation) → lignes de cellules. */
export function markdownRows(text: string): Rows | undefined {
  const lines = text.replace(/\r\n?/g, "\n").trim().split("\n");
  if (lines.length < 2 || !lines.every((l) => l.trimStart().startsWith("|"))) return undefined;
  if (!/^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(lines[1])) return undefined;
  return parseTable(lines)?.rows;
}

/**
 * Texte brut qui ressemble à un tableau : tabulations (tableur), sinon `;` ou `,` avec le même nombre de champs
 * sur chaque ligne (CSV). `single` accepte une seule ligne (collage dans un tableau) ; sans lui, il en faut deux.
 */
export function textRows(text: string, single = false): Rows | undefined {
  const body = text.replace(/\r\n?/g, "\n").replace(/\n+$/, "");
  if (!body.trim()) return undefined;
  const minRows = single ? 1 : 2;
  if (body.includes("\t")) {
    const rows = parseDelimited(body, "\t");
    if (rows && rows.length >= minRows && rows.some((r) => r.length > 1)) return pad(rows);
  }
  // Listes, titres, citations, blocs de code : du Markdown, pas un CSV.
  if (/^\s*([-*+>#|]|\d+[.)]\s|```)/m.test(body)) return undefined;
  let best: Rows | undefined;
  for (const sep of [";", ","]) {
    const rows = parseDelimited(body, sep);
    if (!rows || rows.length < minRows) continue;
    const width = rows[0].length;
    if (width < 2 || !rows.every((r) => r.length === width)) continue;
    if (!best || width > best[0].length) best = rows;
  }
  return best;
}

/** Complète les lignes trop courtes par des cellules vides. */
export function pad(rows: Rows): Rows {
  const width = Math.max(1, ...rows.map((r) => r.length));
  return rows.map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ""));
}

/** Lignes de cellules (texte, la première = en-tête) → tableau GFM aligné. */
export function markdownTable(rows: Rows): string {
  const cells = pad(rows.length ? rows : [[""]]).map((r) => r.map(toCell));
  return serializeTable({ prefix: "", aligns: cells[0].map(() => null), rows: cells }).join("\n");
}
