import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { completionsAt, hoverAt, validate } from "../src/config/config-assist.js";
import { containerAt, parseOutline } from "../src/config/yaml-outline.js";

const VALID = `atlassian:
  environments:
    prod:
      baseUrl: https://exemple.atlassian.net
      spaceKey: DA
docs:
  - codocId: a1
    path: doc/a.md
    maintainedIn: code
`;

const messages = (text: string, ctx = {}) => validate(text, ctx).map((d) => `${d.severity}@${d.line}: ${d.message}`);

describe("yaml-outline", () => {
  it("donne le chemin de chaque clé, élément de liste compris", () => {
    const o = parseOutline(VALID);
    assert.deepEqual(o.find((l) => l.line === 4)?.keyPath, ["atlassian", "environments", "prod", "spaceKey"]);
    assert.deepEqual(o.find((l) => l.line === 7)?.keyPath, ["docs", 0, "path"]);
    assert.deepEqual(o.find((l) => l.line === 6)?.itemPath, ["docs", 0]);
  });

  it("trouve le conteneur d'une clé en cours de frappe", () => {
    const text = `${VALID}    `;
    assert.deepEqual(containerAt(text, 9, 4, false), ["docs", 0]);
    assert.deepEqual(containerAt(`${VALID}  - `, 9, 4, true), ["docs", 1]);
    assert.deepEqual(containerAt(`${VALID}`, 9, 0, false), []);
  });
});

describe("diagnostics", () => {
  it("n'émet rien pour une config valide", () => {
    assert.deepEqual(messages(VALID, { exists: () => true }), []);
  });

  it("signale le YAML invalide", () => {
    const d = validate("docs:\n  - path: [a\n");
    assert.equal(d.length, 1);
    assert.match(d[0].message, /YAML invalide/);
  });

  it("signale les champs obligatoires manquants", () => {
    const m = messages("docs:\n  - path: a.md\n");
    assert.ok(m.some((s) => /atlassian/.test(s)));
    assert.ok(m.some((s) => s.startsWith("error@1") && /docs\[\]\.codocId/.test(s)));
  });

  it("signale types, valeurs, clés inconnues et incohérences", () => {
    const text = `atlassian:
  environments:
    prod:
      baseUrl: pas-une-url
      spaceKey: DA
    recette:
      baseUrl: https://r.atlassian.net
      spaceKey: DA
docs:
  - codocId: a1
    path: doc/a.md
    maintainedIn: partout
    env: prod
  - codocId: a1
    path: doc/b.md
    env: dev
    pth: x
  - codocId: b2
    path: doc/c.md
autoUpdate: oui
`;
    const m = messages(text);
    const has = (re: RegExp, line: number, sev = "error") => assert.ok(m.some((s) => s.startsWith(`${sev}@${line}:`) && re.test(s)), `${re} @${line} absent de\n${m.join("\n")}`);
    has(/URL invalide/, 3);
    has(/partout.*inconnue/, 11);
    has(/déjà utilisé/, 13);
    has(/dev.*inconnu/, 15);
    has(/pth.*Vouliez-vous dire `path`/, 16, "warning");
    has(/env obligatoire/, 17);
    has(/true.*false/, 19);
  });

  it("vérifie l'existence des fichiers maintenus dans le code", () => {
    assert.ok(messages(VALID, { exists: () => false }).some((s) => /introuvable.*doc\/a\.md/.test(s)));
  });
});

describe("complétion", () => {
  const labels = (text: string, line: number, ch: number, ctx = {}) => completionsAt(text, line, ch, ctx).map((c) => c.label);

  it("propose les clés absentes du conteneur", () => {
    const text = `${VALID}    `;
    const l = labels(text, 9, 4);
    assert.ok(l.includes("env") && l.includes("confluence"));
    assert.ok(!l.includes("path") && !l.includes("codocId"));
    assert.deepEqual(labels("", 0, 0).slice(0, 2).sort(), ["atlassian", "docs"]);
  });

  it("propose les valeurs : enum, environnements, fichiers", () => {
    assert.deepEqual(labels(VALID.replace("maintainedIn: code", "maintainedIn: "), 8, 18), ["both", "code", "confluence"]);
    const withEnv = `${VALID}    env: `;
    assert.deepEqual(labels(withEnv, 9, 9), ["prod"]);
    const withPath = `${VALID}  - path: `;
    assert.deepEqual(labels(withPath, 9, 10, { markdownFiles: ["doc/x.md"] }), ["doc/x.md", "doc/**"]);
  });

  it("crée une entrée docs pour un .md non déclaré", () => {
    const c = completionsAt(`${VALID}  - `, 9, 4, { markdownFiles: ["doc/a.md", "doc/b.md"], newCodocId: () => "abcd1234" });
    const doc = c.filter((x) => x.kind === "file");
    assert.deepEqual(doc.map((x) => x.label), ["doc/b.md"]);
    assert.match(doc[0].insert, /codocId: \$\{1:abcd1234\}\n {2}path: doc\/b\.md/);
  });
});

describe("survol", () => {
  it("documente clés et valeurs", () => {
    assert.match(hoverAt(VALID, 6, 5)!.markdown, /docs\[\]\.codocId.*obligatoire/);
    assert.match(hoverAt(VALID, 8, 20)!.markdown, /`code` : Le `.md` du dépôt fait foi/);
    assert.match(hoverAt(VALID, 2, 5)!.markdown, /atlassian\.environments\.<clé>/);
    assert.match(hoverAt(`${VALID}    env: prod`, 9, 10)!.markdown, /Environnement \*\*prod\*\*[\s\S]*spaceKey/);
  });
});
