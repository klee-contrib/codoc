import assert from "node:assert/strict";
import { describe, it } from "node:test";

import MarkdownIt from "markdown-it";

import { applyHtmlTableOp, coverRect, domIndex, gfmToHtml, locateCell, parseHtmlTable, serializeHtmlTable } from "../src/editor/html-table-model.js";
import { alignText, writeText } from "../src/editor/inline-text.js";
import { computeEdit, EditorSession, renderDocument, updateToc } from "../src/editor/engine.js";
import type { HostMessage } from "../src/editor/protocol.js";
import { diffLines, insertBlock, moveBlock, setMediaSize } from "../src/editor/line-edits.js";
import { sourceMap } from "../src/editor/source-map.js";
import { parseTable } from "../src/editor/table-model.js";
import { applyTableOps } from "../src/editor/table-ops.js";
import { codocMarkdownIt } from "../src/preview/codoc-markdown-it.js";

const md = new MarkdownIt({ html: true }).use(codocMarkdownIt).use(sourceMap);
const TABLE = [
  "<table>",
  "<tr><td>a</td><td>b</td><td>c</td></tr>",
  "<tr><td>d</td><td>e</td><td>f</td></tr>",
  "<tr><td>g</td><td>h</td><td>i</td></tr>",
  "</table>",
];

describe("tableaux HTML", () => {
  it("fusionne puis divise des cellules", () => {
    const table = parseHtmlTable(TABLE)!;
    assert.equal(table.grid.length, 3);
    const merged = applyHtmlTableOp(table, { op: "merge", rect: { top: 0, left: 0, bottom: 1, right: 1 } })!;
    const out = serializeHtmlTable(merged).join("\n");
    assert.match(out, /colspan="2"/);
    assert.match(out, /rowspan="2"/);
    assert.match(out, /a<br>b<br>d<br>e/);
    const again = parseHtmlTable(serializeHtmlTable(merged))!;
    assert.deepEqual(locateCell(again, 1, 0), { row: 1, col: 2 });
    assert.equal(domIndex(again, 1, 2), 0);
    assert.deepEqual(coverRect(again.grid, { row: 0, col: 1 }, { row: 0, col: 2 }), { top: 0, left: 0, bottom: 1, right: 2 });
    const split = applyHtmlTableOp(again, { op: "split", row: 1, col: 1 })!;
    assert.ok(!/span=/.test(serializeHtmlTable(split).join("\n")));
    assert.equal(split.grid[1].length, 3);
  });

  it("refuse une fusion qui coupe une cellule fusionnée", () => {
    const merged = applyHtmlTableOp(parseHtmlTable(TABLE)!, { op: "merge", rect: { top: 0, left: 0, bottom: 1, right: 0 } })!;
    assert.equal(applyHtmlTableOp(merged, { op: "merge", rect: { top: 1, left: 0, bottom: 2, right: 0 } }), undefined);
  });

  it("insère et supprime lignes et colonnes", () => {
    const table = parseHtmlTable(TABLE)!;
    const t1 = applyHtmlTableOp(table, { op: "deleteCol", col: 1 })!;
    assert.match(serializeHtmlTable(t1).join("\n"), /<td>a<\/td><td>c<\/td>/);
    const t2 = applyHtmlTableOp(t1, { op: "insertRow", at: 1 })!;
    assert.equal(t2.grid.length, 4);
    const t3 = applyHtmlTableOp(t2, { op: "deleteRow", row: 0 })!;
    assert.equal(t3.grid.length, 3);
  });

  it("forme compacte : data-widths suit les colonnes, data-bg rendu puis retiré", () => {
    const table = parseHtmlTable(['<table data-widths="100 200 50.5">', ...TABLE.slice(1)])!;
    assert.equal(applyHtmlTableOp(table, { op: "insertCol", at: 1 })!.open, '<table data-widths="100 100 200 50.5">');
    assert.equal(applyHtmlTableOp(table, { op: "deleteCol", col: 2 })!.open, '<table data-widths="100 200">');
    const html = md.render('<table data-widths="100 50.5">\n<tr><td data-bg="surface #FFFFFF">a</td><td>b</td></tr>\n</table>\n');
    assert.match(html, /<colgroup data-codoc-view><col style="width:100px"><col style="width:50.5px"><\/colgroup>/);
    assert.match(html, /<td data-bg="surface #FFFFFF" style="background-color:#FFFFFF" data-codoc-view>a<\/td>/);
  });

  it("EditorSession : refuse une version périmée, rouvre le bloc modifié au rendu suivant", () => {
    const posted: HostMessage[] = [];
    let stale = 0;
    const session = new EditorSession({
      text: () => "# T\n\npara\n",
      version: () => 2,
      base: () => "file:///doc/",
      resolveRelative: (src) => `file:///doc/${src}`,
      post: (m) => posted.push(m),
      onStale: () => stale++,
    });
    assert.equal(session.edit({ type: "insert", version: 1, line: 2, text: "x" }), undefined);
    assert.equal(stale, 1);
    assert.equal(posted.at(-1)?.type, "render");
    const edit = session.edit({ type: "insert", version: 2, line: 3, text: "x" });
    assert.ok(edit && session.focusPending);
    session.render();
    const render = posted.at(-1);
    assert.ok(render?.type === "render" && render.focusLine === edit.focusLine && !session.focusPending);
  });

  it("EditorSession.ready : la palette porte l'aperçu HTML de chaque composant", () => {
    const posted: HostMessage[] = [];
    const session = new EditorSession({ text: () => "", version: () => 1, base: () => "", resolveRelative: (s) => s, post: (m) => posted.push(m), onStale: () => {} });
    session.ready();
    const palette = posted.find((m) => m.type === "palette");
    assert.ok(palette?.type === "palette" && palette.items.every((i) => i.html?.trim()));
    assert.match(palette.items.find((i) => i.id === "panel-warning")!.html!, /codoc-panel-warning/);
  });

  it("applyTableOps : une fusion fait passer le tableau GFM en HTML, les ops GFM seules restent en Markdown", () => {
    const model = parseTable(["| a | b |", "|-|-|", "| 1 | 2 |"])!;
    const render = (s: string) => new MarkdownIt().renderInline(s);
    const gfm = applyTableOps({ kind: "gfm", model }, [{ op: "set", row: 1, col: 0, value: "x" }, { op: "align", col: 1, align: "right" }], render)!;
    assert.match(gfm[2], /^\| x +\| 2 +\|$/);
    assert.match(gfm[1], /-:/);
    const merged = applyTableOps({ kind: "gfm", model }, [{ op: "merge", rect: { top: 1, left: 0, bottom: 1, right: 1 } }], render)!.join("\n");
    assert.match(merged, /<td colspan="2">/);
    assert.equal(applyTableOps({ kind: "gfm", model }, [{ op: "split", row: 1, col: 0 }], render), undefined);
    const table = parseHtmlTable(merged.split("\n"))!;
    assert.match(applyTableOps({ kind: "html", table }, [{ op: "align", col: 0, align: "left" }], render)!.join("\n"), /text-align: ?left/);
  });

  it("convertit un tableau Markdown en HTML", () => {
    const model = parseTable(["| a | **b** |", "|:-|-|", "| 1 | 2 |"])!;
    const html = serializeHtmlTable(gfmToHtml(model, (s) => new MarkdownIt().renderInline(s))).join("\n");
    assert.match(html, /<th[^>]*text-align: left[^>]*>a<\/th>/);
    assert.match(html, /<strong>b<\/strong>/);
    assert.match(html, /<td[^>]*>1<\/td>/);
  });

  it("regroupe un tableau HTML coupé par des lignes vides", () => {
    const html = md.render("<table>\n<tr><td>\n\n**x**\n\n</td></tr>\n</table>\n\nfin\n");
    assert.match(html, /data-html-table="0-7"/);
    assert.match(html, /<p data-block="8-9" data-text="8-9">fin<\/p>/);
  });
});

describe("édition en place", () => {
  it("retrouve et réécrit un élément de liste citée", () => {
    const lines = ["> - un", ">   deux", "suite"];
    const slot = alignText(lines, 0, 2, "un\ndeux", false)!;
    assert.deepEqual(slot.prefixes, ["> - ", ">   "]);
    assert.deepEqual(writeText(slot, "un\ndeux\ntrois"), ["> - un", ">   deux", ">   trois"]);
  });

  it("garde le marqueur de panneau et les # d'un titre", () => {
    assert.equal(alignText(["> [info]", "> Corps"], 0, 2, "Corps", false)?.start, 1);
    const slot = alignText(["## Titre ##"], 0, 1, "Titre", true)!;
    assert.deepEqual(writeText(slot, "Nouveau"), ["## Nouveau ##"]);
  });

  it("refuse un texte introuvable", () => {
    assert.equal(alignText(["a *b*"], 0, 1, "a **b**", false), undefined);
  });

  it("conserve les échappements et la cible des liens dans le rendu", () => {
    const html = md.render('a \\* [l](https://x.y "t") **b**');
    assert.match(html, /class="codoc-esc" data-md="\\\*"/);
    assert.match(html, /data-href="https:\/\/x.y"/);
    assert.match(html, /data-title="t"/);
    assert.match(html, /<strong data-md="\*\*">b<\/strong>/);
  });
});

describe("déplacement et médias", () => {
  it("déplace un bloc", () => {
    const lines = ["A", "", "B", "", "C"];
    const edit = moveBlock(lines, 0, 1, 5)!;
    const next = [...lines.slice(0, edit.start), ...edit.lines, ...lines.slice(edit.end)];
    assert.deepEqual(next.filter(Boolean), ["B", "C", "A"]);
    assert.equal(moveBlock(lines, 0, 3, 2), undefined);
  });

  it("colle une liste à côté d'une liste comme une liste distincte", () => {
    const lines = ["- [ ] a", "- [x] b", "", "Fin"];
    assert.deepEqual(insertBlock(lines, 2, "- [ ] a\n- [x] b").lines, ["", "* [ ] a", "* [x] b"]);
    assert.deepEqual(insertBlock(["1. a"], 1, "1. a\n2. b").lines, ["", "1) a", "2) b"]);
    assert.deepEqual(insertBlock(["> - a"], 1, "> - b").lines, ["", "> * b"]);
    assert.deepEqual(insertBlock(["Para"], 1, "- b").lines, ["", "- b"]);
    assert.deepEqual(insertBlock(["- a", "", "* c"], 2, "- b").lines, ["+ b", ""]);
  });

  it("calcule une différence minimale", () => {
    assert.deepEqual(diffLines(["a", "b", "c"], ["a", "x", "c"]), { start: 1, end: 2, lines: ["x"] });
  });

  it("dimensionne une image Markdown puis HTML", () => {
    const e1 = setMediaSize(['![chat](img/a.png "t")'], 0, 1, "img/a.png", 300, "center")!;
    assert.deepEqual(e1.lines, ['<img src="img/a.png" alt="chat" title="t" width="300" data-layout="center">']);
    const e2 = setMediaSize(e1.lines, 0, 1, "img/a.png", 200, undefined)!;
    assert.deepEqual(e2.lines, ['<img src="img/a.png" alt="chat" title="t" width="200">']);
    const e3 = setMediaSize(['<video src="v.mp4" width="10" height="5"></video>'], 0, 1, "v.mp4", 400, "wide")!;
    assert.match(e3.lines[0], /width="400"/);
    assert.ok(!/height=/.test(e3.lines[0]));
  });

  it("dimensionne une image dont la source est normalisée par markdown-it (espaces, accents) et échappe les attributs", () => {
    const e1 = setMediaSize(['![a "b"](<img/mon image é.png> "t<")'], 0, 1, "img/mon%20image%20%C3%A9.png", 300, undefined);
    assert.ok(e1, "image retrouvée malgré l'encodage de la source");
    assert.deepEqual(e1.lines, ['<img src="img/mon image é.png" alt="a &quot;b&quot;" title="t&lt;" width="300">']);
    const e2 = setMediaSize(['<img src="img/x&amp;y.png" width="10">'], 0, 1, "img/x&y.png", 50, undefined)!;
    assert.deepEqual(e2.lines, ['<img src="img/x&amp;y.png" width="50">']);
  });
});

describe("sommaire", () => {
  const doc = ["# Page", "", "Intro", "", "## A", "", "### B", ""];
  const run = (lines: string[], edit: { start: number; end: number; lines: string[] } | undefined) =>
    edit ? [...lines.slice(0, edit.start), ...edit.lines, ...lines.slice(edit.end)] : lines;

  it("insère puis actualise le sommaire", () => {
    const once = run(doc, updateToc(doc, 0));
    assert.equal(once.indexOf("<!-- toc maxLevel=3 -->"), 2);
    assert.ok(once.includes("- [A](#a)"));
    assert.ok(once.some((l) => /^\s+- \[B\]\(#b\)$/.test(l)));
    assert.equal(updateToc(once, 0), undefined);
    const renamed = once.map((l) => (l === "## A" ? "## Alpha" : l));
    assert.ok(run(renamed, updateToc(renamed, 0)).includes("- [Alpha](#alpha)"));
  });

  it("remplit le composant Sommaire inséré depuis la palette", () => {
    const out = run(doc, computeEdit(doc, { type: "insert", version: 1, line: 4, text: "<!-- toc maxLevel=3 -->\n\n<!-- /toc -->" }));
    assert.ok(out.includes("- [A](#a)"));
    const html = renderDocument(out.join("\n"));
    assert.match(html, /class="codoc-toc"/);
  });

  it("le sommaire est un seul bloc, marqueurs compris (sélection, suppression)", () => {
    const lines = run(doc, updateToc(doc, 0));
    const start = lines.indexOf("<!-- toc maxLevel=3 -->");
    const end = lines.indexOf("<!-- /toc -->") + 1;
    const html = renderDocument(lines.join("\n"));
    assert.match(html, new RegExp(`<div class="codoc-toc-block" data-block="${start}-${end}">\\s*<div class="codoc-toc">`));
    const inside = html.slice(html.indexOf("codoc-toc-block"), html.indexOf("</div>\n</div>"));
    assert.match(inside, /<a href="#a">A<\/a>/);
    assert.equal((inside.match(/data-block=/g) ?? []).length, 1);
    assert.doesNotMatch(inside, /data-text=/);
    const empty = renderDocument("# Page\n\n<!-- toc -->\n<!-- /toc -->\n");
    assert.match(empty, /<div class="codoc-toc-block" data-block="2-4">/);
    const removed = run(lines, computeEdit(lines, { type: "delete", version: 1, start, end }));
    assert.ok(!removed.some((l) => /toc/.test(l)));
  });
});
