import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseConflicts } from "../../src/services/merge/conflict-hunks.js";
import { renderMergeList } from "../src/merge/merge-list-view.js";
import { renderMergeView } from "../src/merge/merge-view.js";

describe("renderMergeList", () => {
  it("affiche une ligne par doc, sélectionnable et ouvrable", () => {
    const html = renderMergeList([
      { doc: "guide/installation.md", title: "Installation <v2>", total: 3, resolved: 1 },
      { doc: "faq.md", total: 1, resolved: 1 },
    ]);
    assert.equal(html.match(/<tr class="merge-list-row/g)?.length, 2);
    assert.match(html, /data-index="0" tabindex="0">.*Installation &#60;v2&#62;.*guide\/installation\.md.*1\/3.*2 conflits à résoudre/s);
    assert.match(html, /merge-list-row resolved" data-index="1".*faq\.md.*1\/1.*résolu/s);
    assert.match(html, /2 docs en conflit/);
    assert.match(html, /2\/4 conflits résolus/);
    assert.match(html, /data-action="open"/);
    assert.match(html, /data-action="finish"/);
  });

  it("signale un fichier de merge absent", () => {
    const html = renderMergeList([{ doc: "a.md", total: 2, resolved: 0, missing: true }]);
    assert.match(html, /fichier absent/);
    assert.doesNotMatch(html, /merge-list-row resolved/);
  });

  it("sans doc, « Terminer » reprend le sync", () => {
    assert.match(renderMergeList([]), /Aucune doc en conflit/);
  });
});

describe("renderMergeView depuis la liste", () => {
  it("« Terminer » devient « Retour à la liste »", () => {
    const segments = parseConflicts("<<<<<<< local\na\n=======\nb\n>>>>>>> confluence\n");
    assert.match(renderMergeView(segments, { mode: "markdown", fromList: true }), /data-action="finish"[^>]*>Retour à la liste</);
    assert.match(renderMergeView(segments, { mode: "markdown" }), /data-action="finish"[^>]*>Terminer</);
  });
});
