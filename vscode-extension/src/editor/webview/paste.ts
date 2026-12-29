/// <reference lib="dom" />
// Presse-papiers → Markdown quand il contient un tableau : HTML (page web, réponse d'un assistant, tableur) converti
// bloc par bloc, ou texte délimité (TSV, CSV). Le reste du collage garde son comportement habituel.

import { markdownRows, markdownTable, pad, type Rows, textRows } from "../paste-table.js";

const CONTAINERS = new Set(["BODY", "DIV", "SECTION", "ARTICLE", "MAIN", "HEADER", "FOOTER", "ASIDE", "NAV", "FIGURE", "CENTER", "DETAILS", "FORM"]);
const BLOCKS = "table,p,h1,h2,h3,h4,h5,h6,ul,ol,pre,blockquote,hr,div,section,article";

function htmlDoc(data: DataTransfer | null): Document | undefined {
  const html = data?.getData("text/html");
  if (!html || !/<table[\s>]/i.test(html)) return undefined;
  const doc = new DOMParser().parseFromString(html, "text/html");
  return doc.querySelector("table") ? doc : undefined;
}

/** Markdown à insérer si le presse-papiers contient un tableau, sinon undefined (collage ordinaire). */
export function clipboardMarkdown(data: DataTransfer | null): string | undefined {
  const doc = htmlDoc(data);
  if (doc) {
    const out: string[] = [];
    blocks(doc.body, out);
    const md = out.join("\n\n").trim();
    if (md) return md;
  }
  const text = data?.getData("text/plain") ?? "";
  if (markdownRows(text)) return undefined; // déjà du Markdown : collé tel quel
  const rows = textRows(text);
  return rows ? markdownTable(rows) : undefined;
}

/** Cellules à coller dans un tableau : premier tableau HTML, tableau Markdown, TSV ou CSV ; undefined sinon. */
export function clipboardRows(data: DataTransfer | null): Rows | undefined {
  const table = htmlDoc(data)?.querySelector("table");
  if (table) return tableRows(table).map((r) => r.map((cell) => cell.replace(/\n/g, "<br>")));
  const text = data?.getData("text/plain") ?? "";
  return markdownRows(text) ?? textRows(text, true);
}

// ─── HTML → Markdown ─────────────────────────────────────────────────────────

function blocks(parent: Element, out: string[]): void {
  let run = "";
  const flush = () => {
    const text = run.replace(/[ \t]*\n[ \t]*/g, "\n").replace(/\n{2,}/g, "\n").trim();
    if (text) out.push(text.replace(/\n/g, "  \n"));
    run = "";
  };
  parent.childNodes.forEach((node) => {
    if (!(node instanceof HTMLElement)) {
      run += inline(node);
      return;
    }
    const tag = node.tagName;
    const heading = /^H([1-6])$/.exec(tag);
    if (tag === "TABLE") {
      flush();
      out.push(markdownTable(tableRows(node as HTMLTableElement)));
    } else if (heading) {
      flush();
      out.push(`${"#".repeat(+heading[1])} ${inline(node).replace(/\s+/g, " ").trim()}`);
    } else if (tag === "P") {
      flush();
      run = inline(node);
      flush();
    } else if (tag === "UL" || tag === "OL") {
      flush();
      out.push(list(node, 0).join("\n"));
    } else if (tag === "PRE") {
      flush();
      out.push("```\n" + (node.textContent ?? "").replace(/\n$/, "") + "\n```");
    } else if (tag === "BLOCKQUOTE") {
      flush();
      const inner: string[] = [];
      blocks(node, inner);
      out.push(inner.join("\n\n").replace(/^/gm, "> ").replace(/^> $/gm, ">"));
    } else if (tag === "HR") {
      flush();
      out.push("---");
    } else if (CONTAINERS.has(tag) || node.querySelector(BLOCKS)) {
      flush();
      blocks(node, out);
    } else {
      run += inline(node);
    }
  });
  flush();
}

function list(el: Element, depth: number): string[] {
  const lines: string[] = [];
  let n = Number(el.getAttribute("start") ?? 1) || 1;
  for (const li of Array.from(el.children)) {
    if (li.tagName !== "LI") continue;
    const marker = el.tagName === "OL" ? `${n++}. ` : "- ";
    const indent = "  ".repeat(depth);
    let text = "";
    const nested: string[] = [];
    li.childNodes.forEach((child) => {
      if (child instanceof HTMLElement && (child.tagName === "UL" || child.tagName === "OL")) nested.push(...list(child, depth + 1));
      else text += inline(child);
    });
    lines.push(`${indent}${marker}${text.replace(/\s+/g, " ").trim()}`, ...nested);
  }
  return lines;
}

/** Grille de cellules (fusions dépliées en cellules vides), sauts de ligne conservés en `\n`. */
function tableRows(table: HTMLTableElement): Rows {
  const grid: (string | undefined)[][] = [];
  Array.from(table.rows).forEach((tr, r) => {
    const row = (grid[r] ??= []);
    let c = 0;
    for (const cell of Array.from(tr.cells)) {
      while (row[c] !== undefined) c++;
      const text = inline(cell).replace(/[ \t]*\n[ \t]*/g, "\n").replace(/\n{2,}/g, "\n").trim();
      for (let dr = 0; dr < Math.max(1, cell.rowSpan); dr++) {
        for (let dc = 0; dc < Math.max(1, cell.colSpan); dc++) (grid[r + dr] ??= [])[c + dc] = dr || dc ? "" : text;
      }
      c += Math.max(1, cell.colSpan);
    }
  });
  return pad(grid.map((r) => Array.from(r, (v) => v ?? "")));
}

/** Contenu en ligne → Markdown (gras, italique, code, liens, images) ; les blocs internes deviennent des sauts de ligne. */
function inline(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return (node.nodeValue ?? "").replace(/\s+/g, " ");
  if (!(node instanceof HTMLElement)) return "";
  const el = node;
  const inner = () => Array.from(el.childNodes, inline).join("");
  const wrap = (marker: string) => {
    const m = inner().match(/^(\s*)([\s\S]*?)(\s*)$/)!;
    return m[2] ? `${m[1]}${marker}${m[2]}${marker}${m[3]}` : inner();
  };
  switch (el.tagName) {
    case "SCRIPT":
    case "STYLE":
    case "TEMPLATE":
      return "";
    case "BR":
      return "\n";
    case "STRONG":
    case "B":
      return el.style.fontWeight === "normal" ? inner() : wrap("**");
    case "EM":
    case "I":
      return wrap("*");
    case "S":
    case "DEL":
    case "STRIKE":
      return wrap("~~");
    case "CODE": {
      const text = (el.textContent ?? "").replace(/\s+/g, " ");
      const ticks = text.includes("`") ? "``" : "`";
      return ticks.length > 1 ? `${ticks} ${text} ${ticks}` : `${ticks}${text}${ticks}`;
    }
    case "A": {
      const href = el.getAttribute("href") ?? "";
      const text = inner();
      return /^(https?:|mailto:|#)/i.test(href) && text.trim() ? `[${text.trim()}](${href})` : text;
    }
    case "IMG": {
      const src = el.getAttribute("src") ?? "";
      return /^https?:/i.test(src) ? `![${el.getAttribute("alt") ?? ""}](${src})` : (el.getAttribute("alt") ?? "");
    }
    case "P":
    case "DIV":
    case "LI":
    case "TR":
    case "H1":
    case "H2":
    case "H3":
    case "H4":
    case "H5":
    case "H6":
      return `${inner()}\n`;
    default:
      return inner();
  }
}
