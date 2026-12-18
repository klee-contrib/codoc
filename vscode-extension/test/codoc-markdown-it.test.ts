import assert from "node:assert/strict";
import { describe, it } from "node:test";

import MarkdownIt from "markdown-it";

import { codocMarkdownIt, openapiInfo } from "../src/preview/codoc-markdown-it.js";
import { swaggerConfig } from "../src/editor/swagger-config.js";

const md = new MarkdownIt({ html: true }).use(codocMarkdownIt);
const render = (src: string) => md.render(src);
const has = (html: string, ...fragments: string[]) => {
  for (const f of fragments) assert.ok(html.includes(f), `${f} absent de :\n${html}`);
};

describe("panneaux", () => {
  it("rend chaque type avec son titre, sans le marqueur", () => {
    const html = render("> [warning **Attention**]\n> Corps du panneau");
    has(html, 'class="codoc-panel codoc-panel-warning"', '<p class="codoc-panel-title"><strong>Attention</strong></p>', "<p>Corps du panneau</p>");
    assert.ok(!html.includes("[warning]"));
  });

  it("gère alias, absence de titre, citation, dépliable et imbrication", () => {
    has(render("> [tip]\n> ok"), "codoc-panel-success");
    has(render("> [note] corps sur la ligne"), "codoc-panel-note", "<p>corps sur la ligne</p>");
    assert.ok(!render("> [info]\n> ok").includes("codoc-panel-title"));
    has(render("> [quote]\n> cité"), "<blockquote>", "<p>cité</p>");
    has(render("> [expand Détails]\n> caché"), '<details class="codoc-expand" open><summary>Détails</summary>', "<p>caché</p>", "</details>");
    const nested = render("> [info]\n> a\n> > [error b]\n> > c");
    has(nested, "codoc-panel-info", "codoc-panel-error");
    assert.equal(nested.match(/<\/div><\/div>/g)?.length, 2);
  });

  it("masque le suffixe de largeur ; `--- {wide 760}` est un séparateur", () => {
    const html = render("> [info T] {wide 1800}\n> corps\n\n--- {wide 760}");
    has(html, "codoc-panel-info", "<p>corps</p>", "<hr>");
    assert.ok(!html.includes("{wide"));
  });

  it("signale un blockquote sans marqueur (publié en panneau Info)", () => {
    has(render("> texte"), "codoc-panel-info codoc-implicit");
  });
});

describe("commentaires codoc", () => {
  it("rend les colonnes", () => {
    const html = render("<!-- layout three_equal wide -->\n<!-- column -->\nA\n<!-- column -->\nB\n<!-- column -->\nC\n<!-- /layout -->");
    has(html, 'class="codoc-layout codoc-layout-three_equal codoc-mode-wide" data-codoc-columns="3"');
    assert.equal(html.match(/class="codoc-column"/g)?.length, 3);
    assert.equal(html.match(/<div/g)?.length, html.match(/<\/div>/g)?.length);
  });

  it("rend sommaire, extrait et masque les marqueurs d'aperçu", () => {
    has(render("<!-- toc maxLevel=2 -->\n- [A](#a)\n<!-- /toc -->"), '<div class="codoc-toc">', "Sommaire", '<a href="#a">A</a>');
    has(render("<!-- excerpt:resume -->\nTexte\n<!-- /excerpt -->"), '<div class="codoc-excerpt">', "Extrait « resume »");
    assert.equal(render("<!-- jira-chart-preview -->").trim(), "");
    has(render("<!-- autre -->"), "<!-- autre -->");
  });

  it("nomme une macro non gérée", () => {
    const b64 = Buffer.from('<ac:structured-macro ac:name="roadmap"/>').toString("base64");
    has(render(`<div data-confluence-macro="${b64}"></div>`), 'class="codoc-unhandled" data-codoc-macro="roadmap"');
  });
});

describe("graphiques", () => {
  it("affiche les paramètres ou signale un JSON invalide", () => {
    has(render('```jira-chart\n{"jql": "project = DEP", "daysprevious": 90}\n```'), "codoc-card-jira-chart", "Graphique Jira", "<dt>jql</dt><dd>project = DEP</dd>", "<dd>90</dd>");
    has(render("```eazybi-report\n{oups\n```"), "Rapport eazyBI", "JSON invalide");
    has(render("```ts\nconst a = 1\n```"), '<code class="language-ts">');
  });
});

describe("swagger (OpenAPI)", () => {
  const yaml = "openapi: 3.0.3\ninfo:\n  title: 'Mon API'\n  version: 1.2.0\npaths: {}";

  it("carte : titre, version, réglages et définition repliée", () => {
    const html = render(`\`\`\`openapi doc-expansion=list {wide}\n${yaml}\n\`\`\``);
    has(html, 'class="codoc-card codoc-openapi"', "Swagger (OpenAPI) · Mon API <code>1.2.0</code>", "<dt>doc-expansion</dt><dd>list</dd>");
    has(html, 'data-openapi-options="{&quot;doc-expansion&quot;:&quot;list&quot;}"', '<details class="codoc-openapi-source">', '<code class="language-openapi">');
    has(render(`\`\`\`swagger\n${yaml}\n\`\`\``), "codoc-openapi");
  });

  it("titre et version lus en YAML ou JSON", () => {
    assert.deepEqual(openapiInfo(yaml), { title: "Mon API", version: "1.2.0" });
    assert.deepEqual(openapiInfo('{"openapi": "3.0.3", "info": {"title": "API JSON", "version": "2"}}'), { title: "API JSON", version: "2" });
    assert.deepEqual(openapiInfo("paths: {}"), { title: undefined, version: undefined });
  });

  it("réglages Confluence → configuration Swagger UI, hors ligne", () => {
    const config = swaggerConfig({ "doc-expansion": "full", "display-operation-id": "true", "default-model-expand-depth": "3", "operations-sorter": "alpha", filter: "client" });
    assert.equal(config.docExpansion, "full");
    assert.equal(config.displayOperationId, true);
    assert.equal(config.defaultModelExpandDepth, 3);
    assert.equal(config.operationsSorter, "alpha");
    assert.equal(config.filter, "client");
    assert.deepEqual(config.supportedSubmitMethods, []);
    assert.equal(config.validatorUrl, null);
    assert.equal("url" in config, false);
    assert.equal(swaggerConfig({}).docExpansion, "none");
    assert.equal(swaggerConfig({ "tags-sorter": "default" }).tagsSorter, undefined);
  });
});

describe("contenu en ligne", () => {
  it("rend mentions, liens de page, tickets, smart links et pièces jointes", () => {
    has(render("[@Jean Dupont](user:abc123)"), '<span class="codoc-mention" title="Mention d\'utilisateur Confluence">@Jean Dupont</span>');
    has(render("[spec](<confluence-page://EP/Spécification#Règles>)"), 'class="codoc-page-link" title="Page Confluence : EP › Spécification # Règles">spec</span>');
    has(render("[DEP-12](https://jira.exemple.fr/browse/DEP-12)"), 'class="codoc-jira-issue"');
    has(render("<https://exemple.fr/doc>"), 'class="codoc-smart-link"');
    has(render("[plan](img/plan.pdf)"), 'class="codoc-attachment"');
    assert.ok(!render("![x](img/x.png) [y](img/y.png)").includes("codoc-attachment"));
  });

  it("rend dates, émoticônes Atlassian et cases à cocher", () => {
    has(render("Livré le 📅 2026-12-15"), '<time class="codoc-date" datetime="2026-12-15">15 déc. 2026</time>');
    assert.ok(!render("📅 2026-02-31").includes("<time"));
    has(render("OK :check_mark: :inconnu:"), 'title=":check_mark:">✅</span>', ":inconnu:");
    assert.ok(!render("`:check_mark:`").includes("codoc-emoji"));
    has(render("- [x]\n- [ ] a"), 'class="codoc-task" disabled checked>');
    const tasks = render("- [ ] à faire\n- [x] fait");
    has(tasks, '<li class="codoc-task-item"><input type="checkbox" class="codoc-task" disabled> à faire', "disabled checked> fait");
  });

  it("laisse les statuts au CSS", () => {
    has(render('<span data-confluence-status="Green">OK</span>'), 'data-confluence-status="Green"');
  });
});
