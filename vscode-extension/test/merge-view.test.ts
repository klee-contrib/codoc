import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseConflicts } from "../../src/services/merge/conflict-hunks.js";
import { commonLines, conflictStats, fragmentContext, renderMergeView } from "../src/merge/merge-view.js";

const conflict = (local: string, remote: string) => `<<<<<<< local\n${local}=======\n${remote}>>>>>>> confluence\n`;

describe("fragmentContext", () => {
  it("rouvre un bloc de code ouvert", () => {
    assert.deepEqual(fragmentContext("Texte\n\n````js\nconst a = 1\n", "b\n"), { prefix: "````js\n", suffix: "\n````\n" });
  });

  it("ignore un bloc de code fermé", () => {
    assert.deepEqual(fragmentContext("```\nx\n```\n\n", "b\n"), { prefix: "", suffix: "" });
  });

  it("rouvre un tableau HTML ouvert", () => {
    const ctx = fragmentContext('<table data-widths="200 300">\n<tr><td>a</td></tr>\n', "<tr><td>b</td></tr>\n");
    assert.deepEqual(ctx, { prefix: '<table data-widths="200 300">\n', suffix: "\n</table>\n" });
  });

  it("reprend l'en-tête d'un tableau Markdown pour des lignes", () => {
    const before = "Intro\n\n| A | B |\n|---|:-:|\n| 1 | 2 |\n";
    assert.deepEqual(fragmentContext(before, "| 3 | 4 |\n"), { prefix: "| A | B |\n|---|:-:|\n", suffix: "" });
    assert.deepEqual(fragmentContext(before, "Paragraphe\n"), { prefix: "", suffix: "" });
    assert.deepEqual(fragmentContext("Intro\n\n", "| 3 | 4 |\n"), { prefix: "", suffix: "" });
  });
});

describe("commonLines", () => {
  it("trouve les lignes inchangées des deux côtés", () => {
    const same = commonLines(["a", "b", "c"], ["a", "x", "c", "d"]);
    assert.deepEqual([...same.a], [0, 2]);
    assert.deepEqual([...same.b], [0, 2]);
  });
});

describe("renderMergeView", () => {
  const text = `# Titre\n\n${conflict("Texte **local**\n", "Texte **distant**\n")}\nFin\n`;

  it("rend les deux versions comme dans Confluence, résultat au milieu", () => {
    const html = renderMergeView(parseConflicts(text), { mode: "confluence" });
    assert.match(html, /<div class="merge-cell local">.*<div class="merge-cell result">.*<div class="merge-cell remote">/s);
    assert.match(html, /data-action="local"[^>]*>»</);
    assert.match(html, /data-action="remote"[^>]*>«</);
    assert.match(html, /<strong>local<\/strong>/s);
    assert.match(html, /<strong>distant<\/strong>/);
    assert.match(html, /0\/1 conflit résolu/);
    assert.match(html, /data-index="1"/);
  });

  it("montre la source Markdown avec les lignes différentes", () => {
    const html = renderMergeView(parseConflicts(text), { mode: "markdown" });
    assert.match(html, /<div class="merge-line removed">Texte \*\*local\*\*<\/div>/);
    assert.match(html, /<div class="merge-line added">Texte \*\*distant\*\*<\/div>/);
  });

  it("affiche le résultat d'un conflit résolu", () => {
    const segments = parseConflicts(text);
    const s = segments[1];
    assert.equal(s.kind, "conflict");
    if (s.kind === "conflict") s.choice = "remote";
    const html = renderMergeView(segments, { mode: "confluence" });
    assert.match(html, /1\/1 conflit résolu/);
    assert.match(html, /Confluence gardé/);
    assert.match(html, /<div class="merge-cell remote taken">/);
    assert.match(html, /<div class="merge-cell result">.*<strong>distant<\/strong>.*<div class="merge-cell remote/s);
    assert.doesNotMatch(html, /<div class="merge-cell result">(?:(?!merge-cell remote).)*<strong>local<\/strong>/s);
    assert.deepEqual(conflictStats(segments), { total: 1, resolved: 1 });
  });

  it("rend des lignes de tableau en conflit dans leur tableau", () => {
    const table = `| A | B |\n|---|---|\n| 1 | 2 |\n${conflict("| 3 | 4 |\n", "| 3 | 5 |\n")}`;
    const html = renderMergeView(parseConflicts(table), { mode: "confluence" });
    // Partie commune dans les trois colonnes, puis les deux versions du conflit.
    assert.equal(html.match(/<table>/g)?.length, 5);
    assert.match(html, /<td>5<\/td>/);
  });

  it("traduit les images relatives", () => {
    const html = renderMergeView(parseConflicts(conflict("![a](img/a.png)\n", "![b](img/b.png)\n")), {
      mode: "confluence",
      resolveImage: (src) => `vscode-resource:/${src}`,
    });
    assert.match(html, /src="vscode-resource:\/img\/a.png"/);
    assert.match(html, /src="vscode-resource:\/img\/b.png"/);
  });

  it("propose la version commune (diff3)", () => {
    const merged = "a\n<<<<<<< local\nB local\n||||||| base\nb\n=======\nB distant\n>>>>>>> confluence\nc\n";
    const html = renderMergeView(parseConflicts(merged), { mode: "markdown" });
    assert.match(html, /Version commune/);
    assert.match(html, /B local/);
    assert.match(html, /B distant/);
  });
});
