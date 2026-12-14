import assert from "node:assert/strict";
import { describe, it } from "node:test";

import MarkdownIt from "markdown-it";

import { applyHtmlTableOp, htmlHeaders, parseHtmlTable, serializeHtmlTable } from "../src/editor/html-table-model.js";
import { deleteBlocks, type LineEdit, moveBlocks, outerRanges } from "../src/editor/line-edits.js";
import { parseTable } from "../src/editor/table-model.js";
import { applyTableOps, needsHtml } from "../src/editor/table-ops.js";

const applyEdit = (lines: readonly string[], edit: LineEdit | undefined): string[] => {
  assert.ok(edit);
  return [...lines.slice(0, edit.start), ...edit.lines, ...lines.slice(edit.end)];
};
const render = (s: string) => new MarkdownIt().renderInline(s);
const TABLE = [
  "<table>",
  "<tr><td>a</td><td>b</td><td>c</td></tr>",
  "<tr><td>d</td><td>e</td><td>f</td></tr>",
  "<tr><td>g</td><td>h</td><td>i</td></tr>",
  "</table>",
];
const html = (lines: readonly string[] = TABLE) => parseHtmlTable(lines)!;
const out = (lines: readonly string[] = TABLE, ...ops: Parameters<typeof applyHtmlTableOp>[1][]) => {
  let table = html(lines);
  for (const op of ops) table = applyHtmlTableOp(table, op)!;
  return serializeHtmlTable(table).join("\n");
};

describe("multi-sélection de blocs", () => {
  const DOC = ["# A", "", "p1", "", "p2", "", "p3", "", "- x", "  - y"];

  it("outerRanges trie, dédoublonne et ignore les blocs inclus", () => {
    assert.deepEqual(outerRanges([[8, 10], [2, 3], [9, 10], [2, 3]]), [[2, 3], [8, 10]]);
  });

  it("deleteBlocks supprime plusieurs blocs et les lignes vides en trop", () => {
    const next = applyEdit(DOC, deleteBlocks(DOC, [[2, 3], [6, 7]]));
    assert.deepEqual(next, ["# A", "", "p2", "", "- x", "  - y"]);
    assert.equal(deleteBlocks(DOC, []), undefined);
  });

  it("moveBlocks regroupe les blocs à la cible, dans l'ordre du document", () => {
    const next = applyEdit(DOC, moveBlocks(DOC, [[6, 7], [2, 3]], 0));
    assert.deepEqual(next.slice(0, 4), ["p1", "", "p3", ""]);
    assert.equal(next.filter((l) => l === "p1" || l === "p3").length, 2);
    assert.ok(next.includes("p2"));
  });
});

describe("tableaux GFM", () => {
  const GFM = ["| a | b | c |", "|-|:-:|-|", "| 1 | 2 | 3 |"];

  it("déplace une colonne avec son alignement", () => {
    const lines = applyTableOps({ kind: "gfm", model: parseTable(GFM)! }, [{ op: "moveCol", col: 1, to: 0 }], render)!;
    assert.match(lines[0], /^\| b +\| a +\| c +\|$/);
    assert.match(lines[1], /^\| *:-+: *\|/);
    assert.match(lines[2], /^\| 2 +\| 1 +\| 3 +\|$/);
  });

  it("en-têtes : la ligne reste en Markdown, la colonne fait passer en HTML", () => {
    assert.equal(needsHtml({ op: "header", axis: "row", on: true }), false);
    assert.equal(needsHtml({ op: "header", axis: "row", on: false }), true);
    assert.equal(needsHtml({ op: "header", axis: "col", on: true }), true);
    assert.equal(needsHtml({ op: "widths", widths: [100] }), true);
    const kept = applyTableOps({ kind: "gfm", model: parseTable(GFM)! }, [{ op: "header", axis: "row", on: true }], render)!;
    assert.match(kept[0], /^\| a/);
    const col = applyTableOps({ kind: "gfm", model: parseTable(GFM)! }, [{ op: "header", axis: "col", on: true }], render)!.join("\n");
    assert.match(col, /<table/);
    assert.match(col, /<th[^>]*>1<\/th>/);
    const table = parseHtmlTable(col.split("\n"))!;
    assert.deepEqual(htmlHeaders(table), { row: true, col: true });
  });

  it("fond et largeurs font passer en HTML", () => {
    const bg = applyTableOps({ kind: "gfm", model: parseTable(GFM)! }, [{ op: "bg", rect: { top: 1, left: 0, bottom: 1, right: 0 }, color: "#fffae6" }], render)!.join("\n");
    assert.match(bg, /data-bg="#fffae6"[^>]*>1</);
    const widths = applyTableOps({ kind: "gfm", model: parseTable(GFM)! }, [{ op: "widths", widths: [120, 80, 60] }], render)!.join("\n");
    assert.match(widths, /<table[^>]*data-widths="120 80 60"/);
  });
});

describe("tableaux HTML", () => {
  it("htmlHeaders détecte ligne et colonne d'en-tête", () => {
    assert.deepEqual(htmlHeaders(html()), { row: false, col: false });
    const row = out(TABLE, { op: "header", axis: "row", on: true });
    assert.match(row, /<th>a<\/th><th>b<\/th><th>c<\/th>/);
    assert.deepEqual(htmlHeaders(html(row.split("\n"))), { row: true, col: false });
    const both = out(row.split("\n"), { op: "header", axis: "col", on: true });
    assert.match(both, /<th>d<\/th><td>e<\/td>/);
    const none = out(both.split("\n"), { op: "header", axis: "row", on: false }, { op: "header", axis: "col", on: false });
    assert.doesNotMatch(none, /<th/);
  });

  it("aligne une colonne", () => {
    const aligned = out(TABLE, { op: "align", col: 1, align: "center" });
    assert.equal((aligned.match(/text-align: ?center/g) ?? []).length, 3);
    assert.doesNotMatch(out(aligned.split("\n"), { op: "align", col: 1, align: null }), /text-align/);
  });

  it("déplace lignes et colonnes, refuse de couper une fusion", () => {
    assert.match(out(TABLE, { op: "moveCol", col: 2, to: 0 }), /<td>c<\/td><td>a<\/td><td>b<\/td>/);
    const moved = out(TABLE, { op: "moveRow", row: 2, to: 0 });
    assert.ok(moved.indexOf(">g<") < moved.indexOf(">a<"));
    const merged = applyHtmlTableOp(html(), { op: "merge", rect: { top: 0, left: 0, bottom: 1, right: 0 } })!;
    assert.equal(applyHtmlTableOp(merged, { op: "moveRow", row: 2, to: 1 }), undefined);
    const wide = applyHtmlTableOp(html(), { op: "merge", rect: { top: 0, left: 0, bottom: 0, right: 1 } })!;
    assert.equal(applyHtmlTableOp(wide, { op: "moveCol", col: 2, to: 1 }), undefined);
  });

  it("largeurs : data-widths posé, déplacé avec la colonne, puis retiré", () => {
    const sized = out(TABLE, { op: "widths", widths: [100, 50.4, 10] });
    assert.match(sized, /data-widths="100 50 20"/);
    assert.match(out(sized.split("\n"), { op: "moveCol", col: 0, to: 2 }), /data-widths="50 20 100"/);
    assert.doesNotMatch(out(sized.split("\n"), { op: "widths", widths: undefined }), /data-widths/);
  });

  it("fond de cellules posé puis retiré", () => {
    const colored = out(TABLE, { op: "bg", rect: { top: 0, left: 0, bottom: 1, right: 1 }, color: "#deebff" });
    assert.equal((colored.match(/data-bg="#deebff"/g) ?? []).length, 4);
    assert.doesNotMatch(out(colored.split("\n"), { op: "bg", rect: { top: 0, left: 0, bottom: 2, right: 2 }, color: undefined }), /data-bg/);
  });
});
