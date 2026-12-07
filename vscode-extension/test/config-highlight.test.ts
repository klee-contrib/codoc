import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { hoverAt } from "../src/config/config-assist.js";
import { configHighlights, TextSpan } from "../src/config/config-highlight.js";
import { codocJsonSchema, markdownToHtml } from "../src/config/json-schema.js";

const texts = (src: string, spans: TextSpan[]) => {
  const lines = src.split("\n");
  return spans.map((s) => lines[s.line].slice(s.start, s.end));
};

describe("configHighlights", () => {
  it("liste en ligne, scalaire, codocId, path, commentaire", () => {
    const src = `docs:
  - codocId: a1b2 # id
    path: doc/a.md
    keywords: ["installation", 'mise en place', recette] # routage
  - codocId: c3
    path: doc/b.md
    keywords: déploiement`;
    const h = configHighlights(src);
    assert.deepEqual(texts(src, h.keywords), ['"installation"', "'mise en place'", "recette", "déploiement"]);
    assert.deepEqual(texts(src, h.codocIds), ["a1b2", "c3"]);
    assert.deepEqual(texts(src, h.paths), ["doc/a.md", "doc/b.md"]);
    assert.deepEqual(texts(src, h.keywordKeys), ["keywords", "keywords"]);
  });

  it("liste en ligne sur plusieurs lignes", () => {
    const src = `    keywords: [
      "a", "b",
      c]
    env: prod`;
    assert.deepEqual(texts(src, configHighlights(src).keywords), ['"a"', '"b"', "c"]);
  });

  it("liste en blocs, keywordOverrides", () => {
    const src = `  - codocId: x
    keywords:
      - un
      # commentaire
      - "deux"
    keywordOverrides:
      - path: doc/api
        keywords:
          - trois
    env: prod`;
    const h = configHighlights(src);
    assert.deepEqual(texts(src, h.keywords), ["un", '"deux"', "trois"]);
    assert.deepEqual(texts(src, h.keywordKeys), ["keywords", "keywordOverrides", "keywords"]);
    assert.deepEqual(texts(src, h.paths), ["doc/api"]);
  });
});

describe("documentation des champs", () => {
  it("le survol donne le défaut et un exemple", () => {
    const src = "docs:\n  - codocId: a\n    path: a.md\n    imagesDir: img\n";
    const hover = hoverAt(src, 3, 6)?.markdown ?? "";
    assert.match(hover, /\*Absent :\* aucun/);
    assert.match(hover, /```yaml\nimagesDir: doc\/img\n```/);
  });

  it("schéma JSON : obligatoires, enum, description HTML", () => {
    const schema = codocJsonSchema() as any;
    assert.deepEqual(schema.required, ["atlassian", "docs"]);
    const entry = schema.properties.docs.items;
    assert.deepEqual(entry.required, ["codocId", "path"]);
    assert.deepEqual(entry.properties.maintainedIn.enum, ["both", "code", "confluence"]);
    assert.equal(entry.additionalProperties, false);
    assert.match(entry.properties.imagesDir["x-intellij-html-description"], /<pre>imagesDir: doc\/img<\/pre>/);
    assert.equal(schema.properties.jira.additionalProperties, undefined); // section partagée
    assert.equal(markdownToHtml("a `b` <c>\n\n- **d**"), "<p>a <code>b</code> &lt;c&gt;</p><ul><li><b>d</b></li></ul>");
  });
});
