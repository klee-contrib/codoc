import assert from "node:assert/strict";
import { describe, it } from "node:test";

import MarkdownIt from "markdown-it";

import { deleteBlock, insertBlock, replaceBlock, swapBlocks, toggleTask } from "../src/editor/line-edits.js";
import { paletteItems } from "../src/editor/palette.js";
import { sourceMap } from "../src/editor/source-map.js";
import { applyTableOp, parseTable, serializeTable, splitRow, toCell } from "../src/editor/table-model.js";
import { codocMarkdownIt } from "../src/preview/codoc-markdown-it.js";

const md = new MarkdownIt({ html: true }).use(codocMarkdownIt).use(sourceMap);

describe("source map", () => {
  it("annote les blocs de premier niveau, tableaux et éléments de liste", () => {
    const html = md.render("# Titre\n\n> [warning]\n> Corps\n\n- [ ] tâche\n\n| a | b |\n|---|---|\n| 1 | 2 |\n");
    assert.match(html, /<h1 data-block="0-1" data-text="0-1">/);
    assert.match(html, /class="codoc-panel codoc-panel-warning" data-block="2-4"|data-block="2-4"[^>]*codoc-panel-warning/);
    assert.match(html, /<li[^>]*data-line="5"/);
    assert.match(html, /<table data-block="7-10" data-table="7-10">/);
  });

  it("enveloppe le code mais pas les commentaires de colonnes", () => {
    const html = md.render("```ts\nx\n```\n\n<!-- layout two_equal -->\n<!-- column -->\n\nA\n\n<!-- /layout -->\n");
    assert.match(html, /<div class="codoc-raw-block" data-block="0-3"><pre><code class="language-ts">/);
    assert.ok(!/codoc-raw-block" data-block="4/.test(html));
    assert.match(html, /<p data-block="7-8" data-text="7-8">A<\/p>/);
  });

  it("résout les images relatives via env", () => {
    const html = md.render("![x](img/a.png)", { codocResolveImage: (s: string) => `res://${s}` });
    assert.match(html, /src="res:\/\/img\/a.png"/);
  });
});

describe("tableaux", () => {
  const source = ["> | A | B \\| c |", "> |:--|--:|", "> | 1 | 2 |"];

  it("lit préfixe, alignements et cellules échappées", () => {
    const model = parseTable(source)!;
    assert.equal(model.prefix, "> ");
    assert.deepEqual(model.aligns, ["left", "right"]);
    assert.deepEqual(model.rows, [["A", "B \\| c"], ["1", "2"]]);
    assert.deepEqual(splitRow("a|b"), ["a", "b"]);
  });

  it("réécrit aligné, avec le préfixe", () => {
    assert.deepEqual(serializeTable(parseTable(source)!), ["> | A    | B \\| c |", "> | :--- | -----: |", "> | 1    | 2      |"]);
  });

  it("modifie cellules, lignes et colonnes", () => {
    let model = parseTable(source)!;
    model = applyTableOp(model, { op: "set", row: 1, col: 0, value: "x|y\nz" })!;
    assert.equal(model.rows[1][0], "x\\|y<br>z");
    model = applyTableOp(model, { op: "insertRow", at: 2 })!;
    model = applyTableOp(model, { op: "insertCol", at: 1 })!;
    assert.deepEqual(model.rows.map((r) => r.length), [3, 3, 3]);
    assert.equal(model.aligns[1], null);
    model = applyTableOp(model, { op: "deleteCol", col: 1 })!;
    assert.equal(applyTableOp(model, { op: "deleteRow", row: 0 }), undefined);
    assert.equal(toCell(" a | b "), "a \\| b");
  });
});

describe("modifications de lignes", () => {
  const lines = ["# T", "", "Para", "", "Fin"];

  it("insère un bloc entouré de lignes vides", () => {
    assert.deepEqual(insertBlock(lines, 3, "Nouveau"), { start: 3, end: 3, lines: ["", "Nouveau"], focusLine: 4 });
    assert.deepEqual(insertBlock(lines, 5, "X"), { start: 5, end: 5, lines: ["", "X"], focusLine: 6 });
  });

  it("supprime un bloc et sa ligne vide", () => {
    assert.deepEqual(deleteBlock(lines, 2, 3), { start: 2, end: 4, lines: [] });
    assert.deepEqual(replaceBlock(lines, 2, 3, "  "), { start: 2, end: 4, lines: [] });
  });

  it("échange deux blocs", () => {
    assert.deepEqual(swapBlocks(lines, [2, 3], [4, 5])?.lines, ["Fin", "", "Para"]);
  });

  it("coche une tâche", () => {
    assert.deepEqual(toggleTask(["> - [ ] a"], 0)?.lines, ["> - [x] a"]);
    assert.deepEqual(toggleTask(["1. [x] a"], 0)?.lines, ["1. [ ] a"]);
  });
});

describe("palette", () => {
  it("développe les snippets du catalogue", () => {
    const items = paletteItems(new Date(2026, 0, 5));
    const warning = items.find((i) => i.id === "panel-warning")!;
    assert.ok(!warning.text.includes("$"));
    assert.ok(items.some((i) => i.id === "table" && i.block));
    assert.ok(items.some((i) => !i.block));
  });

  it("propose le swagger (bloc ```openapi développé, sans placeholder)", () => {
    const swagger = paletteItems().find((i) => i.id === "openapi")!;
    assert.ok(swagger.block);
    assert.match(swagger.text, /^```openapi\nopenapi: 3\.0\.3\n[\s\S]*description: OK\n```$/);
    assert.ok(!swagger.text.includes("$"));
  });
});
