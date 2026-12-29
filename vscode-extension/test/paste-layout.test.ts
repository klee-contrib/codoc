import assert from "node:assert/strict";
import { describe, it } from "node:test";

import MarkdownIt from "markdown-it";

import { relayout } from "../src/editor/layout-ops.js";
import { markdownRows, markdownTable, parseDelimited, textRows } from "../src/editor/paste-table.js";
import { sourceMap } from "../src/editor/source-map.js";
import { codocMarkdownIt } from "../src/preview/codoc-markdown-it.js";

describe("collage de tableaux", () => {
  it("TSV de tableur, cellule multiligne entre guillemets", () => {
    assert.deepEqual(textRows('Nom\tÂge\n"Ada\nLovelace"\t36\n'), [["Nom", "Âge"], ["Ada\nLovelace", "36"]]);
  });
  it("CSV `;` ou `,`, guillemets échappés", () => {
    assert.deepEqual(textRows("a;b\n1;2"), [["a", "b"], ["1", "2"]]);
    assert.deepEqual(textRows('a,"b, ""c"""\n1,2'), [["a", 'b, "c"'], ["1", "2"]]);
  });
  it("prose, listes et texte d'une ligne : pas un tableau", () => {
    assert.equal(textRows("Bonjour, le monde.\nSuite de la phrase, avec deux, virgules."), undefined);
    assert.equal(textRows("- a, b\n- c, d"), undefined);
    assert.equal(textRows("a;b"), undefined);
    assert.deepEqual(textRows("a\tb", true), [["a", "b"]]);
  });
  it("guillemet non fermé : rejeté", () => {
    assert.equal(parseDelimited('a,"b\n1,2', ","), undefined);
  });
  it("tableau Markdown reconnu", () => {
    assert.deepEqual(markdownRows("| a | b |\n|---|:-:|\n| 1 | 2 |"), [["a", "b"], ["1", "2"]]);
    assert.equal(markdownRows("| a | b |\n| 1 | 2 |"), undefined);
  });
  it("tableau GFM aligné, `|` échappés, sauts de ligne en <br>", () => {
    assert.equal(markdownTable([["a", "b|c"], ["x\ny"]]), "| a      | b\\|c |\n| ------ | ---- |\n| x<br>y |      |");
  });
});

describe("colonnes (layout)", () => {
  const two = ["<!-- layout two_equal -->", "", "<!-- column -->", "", "A", "", "<!-- column -->", "", "B", "", "<!-- /layout -->"];
  it("passe de 2 à 3 colonnes", () => {
    const out = relayout(two, { type: "three_equal" })!;
    assert.equal(out[0], "<!-- layout three_equal -->");
    assert.equal(out.filter((l) => l === "<!-- column -->").length, 3);
    assert.equal(out.at(-1), "<!-- /layout -->");
  });
  it("passe de 2 à 1 colonne", () => {
    const out = relayout(two, { type: "single" })!;
    assert.equal(out.filter((l) => l === "<!-- column -->").length, 1);
  });
  it("le rendu enveloppe le layout dans un bloc sélectionnable", () => {
    const html = new MarkdownIt({ html: true }).use(codocMarkdownIt).use(sourceMap).render(two.join("\n"));
    assert.match(html, /<div class="codoc-layout-block" data-block="0-11">/);
  });
});
