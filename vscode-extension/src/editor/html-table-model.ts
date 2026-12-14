// Tableaux HTML de l'éditeur visuel (cellules fusionnées, tableaux riches tirés de Confluence) : lecture des lignes
// source en grille logique, modifications (cellule, lignes, colonnes, fusion, division) et réécriture une ligne par
// `<tr>` (comme `formatTableBlocks` au pull). Pur, partagé entre la webview et les tests.
//
// Grille : `grid[r][c]` est l'objet cellule qui couvre la position ; une cellule fusionnée est le même objet sur toute
// sa zone, ses `colspan` / `rowspan` se déduisent de son étendue à l'écriture.
import { parseWidths } from "../../../src/services/conversion/shared/table-compact.js";
import type { TableModel } from "./table-model.js";
import type { Rect, TableOp } from "./table-ops.js";

export interface HtmlCell {
  tag: "td" | "th";
  /** Attributs hors colspan / rowspan (` class="x"`). */
  attrs: string;
  /** Contenu HTML brut (peut contenir du Markdown entre lignes vides, cf. tableaux à panneaux). */
  html: string;
}

export interface HtmlTable {
  prefix: string;
  /** Balise `<table …>` d'origine. */
  open: string;
  colgroup: string;
  /** Section de chaque ligne (`thead`, `tbody`, `tfoot` ou ""), attributs de chaque `<tr>`. */
  sections: string[];
  rowAttrs: string[];
  grid: HtmlCell[][];
  /** Texte après `</table>` sur la dernière ligne. */
  after: string;
}

const PREFIX_RE = /^[ \t]*(?:>[ \t]?)*/;
const TAG_RE = /<!--[\s\S]*?-->|<(\/?)(table|thead|tbody|tfoot|tr|td|th|colgroup)\b([^>]*)>/gi;
const SPAN_RE = /\s+(colspan|rowspan)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;

const emptyCell = (tag: "td" | "th" = "td"): HtmlCell => ({ tag, attrs: "", html: "" });

export function parseHtmlTable(lines: readonly string[]): HtmlTable | undefined {
  if (!lines.length) return undefined;
  const prefix = lines[0].match(PREFIX_RE)?.[0] ?? "";
  const strip = (l: string) => (l.startsWith(prefix) ? l.slice(prefix.length) : l.replace(PREFIX_RE, ""));
  const text = lines.map(strip).join("\n");
  if (!/^<table\b/i.test(text)) return undefined;

  type RawRow = { attrs: string; section: string; cells: { tag: "td" | "th"; attrs: string; html: string; colspan: number; rowspan: number }[] };
  const rows: RawRow[] = [];
  let depth = 0;
  let open = "";
  let colgroup = "";
  let colgroupStart = -1;
  let section = "";
  let row: RawRow | undefined;
  let cell: { tag: "td" | "th"; attrs: string; start: number } | undefined;
  let end = -1;

  const closeCell = (at: number) => {
    if (!cell || !row) return;
    const spans: Record<string, number> = {};
    const attrs = cell.attrs.replace(SPAN_RE, (_, name: string, a?: string, b?: string, c?: string) => {
      spans[name.toLowerCase()] = Number.parseInt(a ?? b ?? c ?? "1", 10);
      return "";
    });
    row.cells.push({ tag: cell.tag, attrs, html: text.slice(cell.start, at), colspan: spans.colspan || 1, rowspan: spans.rowspan ?? 1 });
    cell = undefined;
  };
  const closeRow = (at: number) => {
    closeCell(at);
    if (row) rows.push(row);
    row = undefined;
  };

  for (const m of text.matchAll(TAG_RE)) {
    const [whole, slash, name, attrs] = m;
    if (!name) continue; // commentaire
    const tag = name.toLowerCase();
    const at = m.index;
    if (tag === "table") {
      if (!slash) {
        if (depth++ === 0) open = whole;
        continue;
      }
      if (--depth === 0) {
        closeRow(at);
        end = at + whole.length;
        break;
      }
      continue;
    }
    if (depth !== 1) continue;
    if (tag === "colgroup") {
      if (!slash) colgroupStart = at;
      else if (colgroupStart >= 0) colgroup = text.slice(colgroupStart, at + whole.length);
    } else if (tag === "thead" || tag === "tbody" || tag === "tfoot") {
      closeRow(at);
      section = slash ? "" : tag;
    } else if (tag === "tr") {
      closeRow(at);
      if (!slash) row = { attrs, section, cells: [] };
    } else if (!slash) {
      closeCell(at);
      row ??= { attrs: "", section, cells: [] };
      cell = { tag: tag as "td" | "th", attrs, start: at + whole.length };
    } else {
      closeCell(at);
    }
  }
  if (end < 0 || text.slice(end).includes("\n")) return undefined;

  // Grille logique
  const grid: (HtmlCell | undefined)[][] = rows.map(() => []);
  rows.forEach((r, ri) => {
    let c = 0;
    for (const raw of r.cells) {
      while (grid[ri][c]) c++;
      const rowspan = raw.rowspan === 0 ? rows.length - ri : Math.max(1, Math.min(raw.rowspan, rows.length - ri));
      const colspan = Math.max(1, raw.colspan);
      const obj: HtmlCell = { tag: raw.tag, attrs: raw.attrs, html: raw.html };
      for (let dr = 0; dr < rowspan; dr++) for (let dc = 0; dc < colspan; dc++) grid[ri + dr][c + dc] = obj;
      c += colspan;
    }
  });
  const width = Math.max(1, ...grid.map((r) => r.length));
  const full = grid.map((r) => Array.from({ length: width }, (_, c) => r[c] ?? emptyCell()));
  if (!full.length) return undefined;
  return {
    prefix,
    open,
    colgroup,
    sections: rows.map((r) => r.section),
    rowAttrs: rows.map((r) => r.attrs),
    grid: full,
    after: text.slice(end),
  };
}

/** Cellule qui commence en (r, c) (coin haut-gauche de sa zone). */
const isOrigin = (grid: HtmlCell[][], r: number, c: number): boolean =>
  !(c > 0 && grid[r][c - 1] === grid[r][c]) && !(r > 0 && grid[r - 1][c] === grid[r][c]);

function extent(grid: HtmlCell[][], r: number, c: number): { colspan: number; rowspan: number } {
  const cell = grid[r][c];
  let colspan = 1;
  while (grid[r][c + colspan] === cell) colspan++;
  let rowspan = 1;
  while (grid[r + rowspan]?.[c] === cell) rowspan++;
  return { colspan, rowspan };
}

export function serializeHtmlTable(table: HtmlTable): string[] {
  const out: string[] = [table.open];
  if (table.colgroup) out.push(table.colgroup);
  let section = "";
  table.grid.forEach((row, r) => {
    const s = table.sections[r] ?? "";
    if (s !== section) {
      if (section) out.push(`</${section}>`);
      if (s) out.push(`<${s}>`);
      section = s;
    }
    const cells: string[] = [];
    row.forEach((cell, c) => {
      if (!isOrigin(table.grid, r, c)) return;
      const { colspan, rowspan } = extent(table.grid, r, c);
      const attrs = `${cell.attrs}${colspan > 1 ? ` colspan="${colspan}"` : ""}${rowspan > 1 ? ` rowspan="${rowspan}"` : ""}`;
      cells.push(`<${cell.tag}${attrs}>${cell.html}</${cell.tag}>`);
    });
    out.push(`<tr${table.rowAttrs[r] ?? ""}>${cells.join("")}</tr>`);
  });
  if (section) out.push(`</${section}>`);
  out.push(`</table>${table.after}`);
  const lines = out.join("\n").split("\n");
  return lines.map((l) => (l ? table.prefix + l : table.prefix.trimEnd()));
}

/** Position logique de la `index`-ième cellule de la ligne `row` (ordre du DOM / du source). */
export function locateCell(table: HtmlTable, row: number, index: number): { row: number; col: number } | undefined {
  const cells = table.grid[row];
  if (!cells) return undefined;
  let n = 0;
  for (let c = 0; c < cells.length; c++) {
    if (!isOrigin(table.grid, row, c)) continue;
    if (n++ === index) return { row, col: c };
  }
  return undefined;
}

/** Index dans sa ligne (ordre du DOM) de la cellule qui commence en (row, col). */
export function domIndex(table: HtmlTable, row: number, col: number): number | undefined {
  if (!table.grid[row]?.[col] || !isOrigin(table.grid, row, col)) return undefined;
  let n = 0;
  for (let c = 0; c < col; c++) if (isOrigin(table.grid, row, c)) n++;
  return n;
}

/** Rectangle couvrant deux positions, agrandi pour contenir entièrement chaque cellule touchée. */
export function coverRect(grid: HtmlCell[][], a: { row: number; col: number }, b: { row: number; col: number }): Rect {
  const rect = { top: Math.min(a.row, b.row), left: Math.min(a.col, b.col), bottom: Math.max(a.row, b.row), right: Math.max(a.col, b.col) };
  for (let changed = true; changed; ) {
    changed = false;
    const inside = new Set<HtmlCell>();
    for (let r = rect.top; r <= rect.bottom; r++) for (let c = rect.left; c <= rect.right; c++) inside.add(grid[r][c]);
    grid.forEach((row, r) =>
      row.forEach((cell, c) => {
        if (!inside.has(cell)) return;
        if (r < rect.top || r > rect.bottom || c < rect.left || c > rect.right) changed = true;
        rect.top = Math.min(rect.top, r);
        rect.bottom = Math.max(rect.bottom, r);
        rect.left = Math.min(rect.left, c);
        rect.right = Math.max(rect.right, c);
      }),
    );
  }
  return rect;
}

/** Supprime les lignes / colonnes entièrement couvertes par la précédente (spans devenus inutiles). */
function normalize(table: HtmlTable): void {
  const { grid } = table;
  for (let r = grid.length - 1; r > 0; r--) {
    if (grid[r].every((cell, c) => cell === grid[r - 1][c])) {
      grid.splice(r, 1);
      table.sections.splice(r, 1);
      table.rowAttrs.splice(r, 1);
    }
  }
  for (let c = (grid[0]?.length ?? 0) - 1; c > 0; c--) {
    if (grid.every((row) => row[c] === row[c - 1])) {
      grid.forEach((row) => row.splice(c, 1));
      spliceColumns(table, grid[0].length + 1, c, 1);
    }
  }
}

/** Largeurs de colonnes (`<colgroup>` ou forme compacte `data-widths`) suivant l'ajout (largeur de la voisine) / le retrait d'une colonne. */
function spliceColumns(table: HtmlTable, width: number, at: number, remove: number): void {
  table.colgroup = spliceCols(table.colgroup, width, at, remove);
  table.open = editWidths(table.open, width, (w) => w.splice(at, remove, ...(remove ? [] : [w[Math.max(0, at - 1)]])));
}

/**
 * `data-widths` modifié par `edit` s'il décrit bien `width` colonnes (sinon inchangé).
 * Ex. `editWidths(open, 2, (w) => w.splice(1, 0, w[0]))` : `<table data-widths="100 200">` → `<table data-widths="100 100 200">`
 */
function editWidths(open: string, width: number, edit: (widths: string[]) => void): string {
  return open.replace(/(\sdata-widths=")([^"]*)"/i, (whole, attr: string, value: string) => {
    const widths = parseWidths(value);
    if (widths.length !== width) return whole;
    edit(widths);
    return `${attr}${widths.join(" ")}"`;
  });
}

/** Retire (`remove`) ou ajoute (`remove` = 0) une `<col>` du colgroup s'il décrit bien `width` colonnes. */
function spliceCols(colgroup: string, width: number, at: number, remove: number): string {
  const cols = colgroup.match(/<col\b[^>]*>/gi);
  if (!cols || cols.length !== width) return colgroup;
  cols.splice(at, remove, ...(remove ? [] : ["<col />"]));
  return colgroup.replace(/<colgroup\b([^>]*)>[\s\S]*<\/colgroup>/i, `<colgroup$1>${cols.join("")}</colgroup>`);
}

/** Attributs avec `name` remplacé, ou retiré (`undefined`). Ex. `withAttr(' class="x"', "data-bg", "#fff")` → ` class="x" data-bg="#fff"` */
function withAttr(attrs: string, name: string, value: string | undefined): string {
  const without = attrs.replace(new RegExp(`\\s+${name}\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s>]+)`, "i"), "");
  return value === undefined ? without : `${without} ${name}="${value}"`;
}

/** Attributs avec la propriété CSS `prop` du `style` remplacée, ou retirée (`undefined`). */
function withStyle(attrs: string, prop: string, value: string | undefined): string {
  const style = attrs.match(/\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
  const rules = (style?.[1] ?? style?.[2] ?? "")
    .split(";")
    .map((r) => r.trim())
    .filter((r) => r && r.split(":")[0].trim().toLowerCase() !== prop);
  if (value !== undefined) rules.push(`${prop}: ${value}`);
  return withAttr(attrs, "style", rules.length ? `${rules.join("; ")};` : undefined);
}

/** Remplace partout dans la grille une cellule (partagée par sa zone fusionnée) par `next`. */
function replaceCell(grid: HtmlCell[][], cell: HtmlCell, next: HtmlCell): void {
  grid.forEach((row) => row.forEach((c, i) => c === cell && (row[i] = next)));
}

/** Cellules distinctes touchées par un rectangle. */
function cellsIn(grid: HtmlCell[][], rect: Rect): HtmlCell[] {
  const out = new Set<HtmlCell>();
  for (let r = rect.top; r <= Math.min(rect.bottom, grid.length - 1); r++) for (let c = rect.left; c <= Math.min(rect.right, (grid[r]?.length ?? 0) - 1); c++) out.add(grid[r][c]);
  return [...out];
}

/** Ligne et colonne d'en-tête : toutes leurs cellules sont des `<th>`. */
export function htmlHeaders(table: HtmlTable): { row: boolean; col: boolean } {
  const { grid } = table;
  return { row: !!grid[0]?.every((c) => c.tag === "th"), col: grid.length > 0 && grid.every((row) => row[0]?.tag === "th") };
}

const retag = (cell: HtmlCell, tag: "td" | "th"): HtmlCell =>
  cell.tag === tag ? cell : { ...cell, tag, attrs: cell.attrs.replace(/\bconfluenceT[dh]\b/, tag === "th" ? "confluenceTh" : "confluenceTd") };

/** Déplace une valeur de `data-widths` / une `<col>` du colgroup avec sa colonne. */
function moveColumnWidths(table: HtmlTable, width: number, from: number, to: number): void {
  table.open = editWidths(table.open, width, (w) => w.splice(to, 0, ...w.splice(from, 1)));
  const cols = table.colgroup.match(/<col\b[^>]*>/gi);
  if (cols?.length === width) {
    cols.splice(to, 0, ...cols.splice(from, 1));
    table.colgroup = table.colgroup.replace(/<colgroup\b([^>]*)>[\s\S]*<\/colgroup>/i, `<colgroup$1>${cols.join("")}</colgroup>`);
  }
}

const clone = (table: HtmlTable): HtmlTable => ({
  ...table,
  sections: [...table.sections],
  rowAttrs: [...table.rowAttrs],
  grid: table.grid.map((row) => [...row]),
});

/** Applique une opération (copie) ; undefined si elle est impossible. Positions logiques. */
export function applyHtmlTableOp(source: HtmlTable, op: TableOp): HtmlTable | undefined {
  const table = clone(source);
  const { grid } = table;
  const height = grid.length;
  const width = grid[0]?.length ?? 0;
  switch (op.op) {
    case "set": {
      const cell = grid[op.row]?.[op.col];
      if (!cell) return undefined;
      const copy = { ...cell, html: op.value };
      grid.forEach((row) => row.forEach((c, i) => c === cell && (row[i] = copy)));
      break;
    }
    case "insertRow": {
      const at = Math.max(0, Math.min(op.at, height));
      const section = table.sections[at] ?? table.sections[at - 1] ?? "";
      const row = Array.from({ length: width }, (_, c) => {
        const above = grid[at - 1]?.[c];
        return above && above === grid[at]?.[c] ? above : emptyCell(section === "thead" ? "th" : "td");
      });
      grid.splice(at, 0, row);
      table.sections.splice(at, 0, section);
      table.rowAttrs.splice(at, 0, "");
      break;
    }
    case "deleteRow":
      if (height <= 1 || !grid[op.row]) return undefined;
      grid.splice(op.row, 1);
      table.sections.splice(op.row, 1);
      table.rowAttrs.splice(op.row, 1);
      break;
    case "insertCol": {
      const at = Math.max(0, Math.min(op.at, width));
      grid.forEach((row) => {
        const left = row[at - 1];
        const right = row[at];
        row.splice(at, 0, left && left === right ? left : emptyCell((left ?? right)?.tag));
      });
      spliceColumns(table, width, at, 0);
      break;
    }
    case "deleteCol":
      if (width <= 1 || op.col >= width) return undefined;
      grid.forEach((row) => row.splice(op.col, 1));
      spliceColumns(table, width, op.col, 1);
      break;
    case "merge": {
      const { top, left, bottom, right } = op.rect;
      if (!grid[bottom]?.[right] || top > bottom || left > right) return undefined;
      const inside: HtmlCell[] = [];
      for (let r = top; r <= bottom; r++) for (let c = left; c <= right; c++) if (!inside.includes(grid[r][c])) inside.push(grid[r][c]);
      const outside = grid.some((row, r) => row.some((cell, c) => inside.includes(cell) && (r < top || r > bottom || c < left || c > right)));
      if (outside || inside.length < 2) return undefined;
      const contents = inside.map((c) => c.html.trim()).filter(Boolean);
      const multiline = contents.some((c) => c.includes("\n"));
      const keeper: HtmlCell = { ...inside[0], html: contents.join(multiline ? "\n\n" : "<br>") };
      for (let r = top; r <= bottom; r++) for (let c = left; c <= right; c++) grid[r][c] = keeper;
      break;
    }
    case "align": {
      if (op.col >= width) return undefined;
      for (const cell of cellsIn(grid, { top: 0, bottom: height - 1, left: op.col, right: op.col })) {
        replaceCell(grid, cell, { ...cell, attrs: withStyle(cell.attrs, "text-align", op.align ?? undefined) });
      }
      break;
    }
    case "moveRow": {
      if (!grid[op.row] || !grid[op.to] || op.row === op.to) return undefined;
      // Pas de cellule fusionnée verticalement entre les deux positions : la ligne se déplace d'un bloc.
      const [lo, hi] = [Math.min(op.row, op.to), Math.max(op.row, op.to)];
      for (let r = lo; r <= hi; r++) if (grid[r].some((cell, c) => grid[r - 1]?.[c] === cell || grid[r + 1]?.[c] === cell)) return undefined;
      grid.splice(op.to, 0, ...grid.splice(op.row, 1));
      table.rowAttrs.splice(op.to, 0, ...table.rowAttrs.splice(op.row, 1));
      break;
    }
    case "moveCol": {
      if (op.col >= width || op.to < 0 || op.to >= width || op.col === op.to) return undefined;
      const [lo, hi] = [Math.min(op.col, op.to), Math.max(op.col, op.to)];
      if (grid.some((row) => row.some((cell, c) => c >= lo && c <= hi && (row[c - 1] === cell || row[c + 1] === cell)))) return undefined;
      grid.forEach((row) => row.splice(op.to, 0, ...row.splice(op.col, 1)));
      moveColumnWidths(table, width, op.col, op.to);
      break;
    }
    case "header": {
      const flags = htmlHeaders(table);
      flags[op.axis] = op.on;
      grid.forEach((row, r) =>
        row.forEach((cell, c) => {
          if ((r > 0 && c > 0) || !isOrigin(grid, r, c)) return;
          replaceCell(grid, cell, retag(cell, (flags.row && r === 0) || (flags.col && c === 0) ? "th" : "td"));
        }),
      );
      // Plus de ligne d'en-tête : la section `thead` rejoint le corps du tableau.
      if (!flags.row && table.sections[0] === "thead") {
        const body = table.sections.find((s) => s !== "thead") || "tbody";
        table.sections = table.sections.map((s) => (s === "thead" ? body : s));
      }
      break;
    }
    case "widths":
      if (op.widths && op.widths.length !== width) return undefined;
      table.open = table.open.replace(/^<table\b([^>]*)>/i, (_, attrs: string) => `<table${withAttr(attrs, "data-widths", op.widths?.map((w) => Math.max(20, Math.round(w))).join(" "))}>`);
      table.colgroup = "";
      break;
    case "bg":
      for (const cell of cellsIn(grid, op.rect)) replaceCell(grid, cell, { ...cell, attrs: withAttr(cell.attrs, "data-bg", op.color) });
      break;
    case "split": {
      const cell = grid[op.row]?.[op.col];
      if (!cell) return undefined;
      let first = true;
      let split = false;
      grid.forEach((row) =>
        row.forEach((c, i) => {
          if (c !== cell) return;
          if (first) first = false;
          else {
            row[i] = { tag: cell.tag, attrs: cell.attrs, html: "" };
            split = true;
          }
        }),
      );
      if (!split) return undefined;
      break;
    }
  }
  normalize(table);
  return table;
}

/** Tableau Markdown → tableau HTML (avant une fusion) ; `renderInline` rend le Markdown d'une cellule en HTML. */
export function gfmToHtml(model: TableModel, renderInline: (markdown: string) => string): HtmlTable {
  const style = (c: number) => (model.aligns[c] ? ` style="text-align: ${model.aligns[c]};"` : "");
  const grid = model.rows.map((row, r) => row.map((cell, c): HtmlCell => ({ tag: r === 0 ? "th" : "td", attrs: style(c), html: renderInline(cell).trim() })));
  return {
    prefix: model.prefix,
    open: "<table>",
    colgroup: "",
    sections: model.rows.map((_, r) => (r === 0 ? "thead" : "tbody")),
    rowAttrs: model.rows.map(() => ""),
    grid,
    after: "",
  };
}
