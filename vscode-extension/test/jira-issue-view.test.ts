import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { AdfNode } from "../../src/clients/jira/jira-types.js";
import { renderIssueMarkdown } from "../../src/services/jira/issue-markdown.js";
import { guessStatusCategory, isJiraIssueText, parseJiraIssue, priorityLevel, renderJiraIssue, shortDate } from "../src/jira/jira-issue-view.js";

const BASE = "https://x.atlassian.net";
const doc = (...content: AdfNode[]): AdfNode => ({ type: "doc", content });
const para = (text: string): AdfNode => ({ type: "paragraph", content: [{ type: "text", text }] });

// Ticket produit par le vrai générateur de `codoc jira pull` : la vue doit relire exactement ce qu'il écrit.
const text = renderIssueMarkdown({
  issue: {
    id: "1",
    key: "DEP-1",
    fields: {
      summary: "Filtre <b>avancé</b>",
      description: doc(
        para("Le besoin."),
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Liens" }] },
        { type: "codeBlock", content: [{ type: "text", text: "## Commentaires\nx" }] },
        { type: "mediaSingle", content: [{ type: "media", attrs: { id: "u", type: "file", alt: "capture.png" } }] },
      ),
      issuetype: { name: "Story" },
      status: { name: "En cours", statusCategory: { key: "indeterminate" } },
      priority: { name: "High" },
      assignee: { accountId: "a", displayName: "Jean Dupont" },
      labels: ["front", "ux"],
      created: "2026-03-01T10:00:00.000+0100",
      updated: "2026-03-05T14:12:00.000+0100",
      project: { key: "DEP" },
      customfield_16: 5,
      subtasks: [{ key: "DEP-2", fields: { summary: "Fait", status: { name: "Terminé", statusCategory: { key: "done" } } } }],
      issuelinks: [
        { type: { name: "Blocks", inward: "est bloqué par", outward: "bloque" }, outwardIssue: { key: "OPS-9", fields: { summary: "Infra" } } },
        { type: { name: "Relates", inward: "relates to", outward: "relates to" }, inwardIssue: { key: "DEP-3", fields: { summary: "Voisin", status: { name: "Ouvert" } } } },
      ],
    },
  },
  browseUrl: `${BASE}/browse/DEP-1`,
  comments: [
    { id: "c1", author: { accountId: "b", displayName: "Ana Martin" }, body: doc(para("Ok pour moi")), created: "2026-03-02T09:30:00.000+0100" },
    { id: "c2", author: { accountId: "a", displayName: "Jean Dupont" }, body: doc(para("Corrigé")), created: "2026-03-03T09:30:00.000+0100", updated: "2026-03-04T08:00:00.000+0100" },
  ],
  remoteLinks: [
    { id: 1, relationship: "mentioned in", object: { url: `${BASE}/wiki/pages/viewpage.action?pageId=1`, title: "Spec [DEP-1]" } },
    { id: 2, relationship: "mentioned on", object: { url: "https://gitlab.example/g/p/-/merge_requests/12", title: "Merge request - DEP-1 : filtre" } },
    { id: 3, relationship: "mentioned on", object: { url: "https://gitlab.example/g/p/-/commit/0123456789abcdef", title: "Commit - fix filtre" } },
    { id: 4, object: { url: "https://example.com/doc", title: "Doc" } },
  ],
  attachments: [{ attachment: { id: "7", filename: "capture.png", size: 2048 }, href: "attachments/DEP-1/capture.png", local: true }],
  customFields: { storyPoints: "customfield_16" },
  adf: { jiraBaseUrl: BASE, mediaHref: (m) => (m.alt ? `attachments/DEP-1/${m.alt}` : undefined), issueHref: (k) => `${k}.md` },
});

describe("vue Jira : lecture du .md généré", () => {
  it("reconnaît un ticket, pas un .md ordinaire", () => {
    assert.ok(isJiraIssueText(text));
    assert.ok(isJiraIssueText(text.replace(/\n/g, "\r\n")));
    assert.ok(!isJiraIssueText("# Page\n"));
    assert.ok(!isJiraIssueText("---\ntitle: x\n---\n# Page\n"));
    assert.ok(!isJiraIssueText("---\njira:\n  key: [\n---\n"));
  });

  it("découpe front matter, résumé, sections et commentaires", () => {
    const issue = parseJiraIssue(text)!;
    assert.equal(issue.meta.key, "DEP-1");
    assert.equal(issue.meta.status, "En cours");
    assert.deepEqual(issue.meta.fields, { storyPoints: 5 });
    assert.equal(issue.summary, "Filtre \\<b\\>avancé\\</b\\>");
    // Titres de la description décalés (h2 → h4) ; « ## Commentaires » d'un bloc de code ne coupe pas la section.
    assert.match(issue.description, /^Le besoin\.\n\n#### Liens\n\n```\n## Commentaires\nx\n```/);
    assert.match(issue.subtasks, /^- \[x\] \[DEP-2\]\(DEP-2\.md\) Fait — \*Terminé\*$/);
    assert.match(issue.links, /bloque/);
    assert.match(issue.attachments, /capture\.png/);
    assert.deepEqual(
      issue.comments.map((c) => [c.author, c.date, c.edited, c.body]),
      [
        ["Ana Martin", "2026-03-02 09:30", undefined, "Ok pour moi"],
        ["Jean Dupont", "2026-03-03 09:30", "modifié le 2026-03-04 08:00", "Corrigé"],
      ],
    );
  });
});

describe("vue Jira : rendu", () => {
  const now = new Date("2026-03-06T12:00:00+01:00");
  const html = renderJiraIssue(text, { resolveImage: (src) => `vscode-resource:/doc/${src}`, now });

  it("rend en-tête, statut, détails et dates", () => {
    assert.match(html, /<nav class="jira-crumbs"><span>DEP<\/span><span class="jira-sep">\/<\/span><span class="jira-crumb-key"><svg class="jira-icon jira-type-icon"[^]*?<\/svg>DEP-1<\/span><\/nav>/);
    assert.match(html, /<h1 class="jira-summary">Filtre &lt;b&gt;avancé&lt;\/b&gt;<\/h1>/);
    assert.match(html, /<div class="jira-status"><span class="jira-lozenge jira-lozenge-progress">En cours<\/span><\/div>/);
    assert.match(html, /<dt>Responsable<\/dt><dd><span class="jira-person"><span class="jira-avatar" style="--hue:\d+" title="Jean Dupont" aria-hidden="true">JD<\/span>Jean Dupont<\/span><\/dd>/);
    assert.match(html, /<span class="jira-priority jira-priority-high"><svg[^]*?<\/svg>High<\/span>/);
    assert.match(html, /<dt>Story points<\/dt><dd>5<\/dd>/);
    assert.match(html, /<span class="jira-chip">front<\/span><span class="jira-chip">ux<\/span>/);
    // Moins d'une semaine : date relative, date exacte en infobulle.
    assert.match(html, /Mis à jour <time datetime="2026-03-05T14:12:00.000\+0100" title="2026-03-05 14:12">il y a 22 heures<\/time>/);
    assert.match(html, /data-action="jira" href="https:\/\/x\.atlassian\.net\/browse\/DEP-1"/);
    assert.ok(!html.includes("Rapporteur"));
  });

  it("rend sous-tâches, tickets liés groupés, pages, liens web et développement", () => {
    assert.match(html, /<h2>Sous-tâches <span class="jira-count">1<\/span><\/h2>/);
    assert.match(html, /<span style="width:100%"><\/span>/);
    assert.match(html, /<li class="jira-row jira-row-done"><a class="jira-key" href="DEP-2\.md">DEP-2<\/a><a class="jira-row-summary" href="DEP-2\.md">Fait<\/a><span class="jira-lozenge jira-lozenge-done">Terminé<\/span><\/li>/);
    assert.match(html, /<h2>Tickets liés <span class="jira-count">2<\/span><\/h2>/);
    assert.match(html, /<h3>Bloque<\/h3>[^]*OPS-9/);
    assert.match(html, /<h3>Lié à<\/h3>[^]*DEP-3[^]*<span class="jira-lozenge jira-lozenge-todo">Ouvert<\/span>/);
    assert.match(html, /<h2>Pages Confluence <span class="jira-count">1<\/span><\/h2>[^]*Spec \[DEP-1\]/);
    assert.match(html, /<h2>Liens web <span class="jira-count">1<\/span><\/h2>[^]*example\.com/);
    assert.match(html, /<section class="jira-panel jira-dev"><h2>Développement<\/h2>/);
    assert.match(html, /<span class="jira-dev-label">DEP-1 : filtre<\/span><code class="jira-dev-ref">!12<\/code>/);
    // Commits regroupés par le générateur : la commande git remplace la liste.
    assert.match(html, /<span>1 merge request<\/span>[^]*<span>1 commit<\/span><\/summary><ul><li class="jira-dev-item"><code class="jira-dev-command">git log --all --grep=DEP-1<\/code><\/li><\/ul>/);
  });

  it("garde la liste des commits d'un .md antérieur au regroupement", () => {
    const old = text.replace(/- \*\*commits\*\* 1 : `[^`]+`/, "- **mentioned on** [Commit - fix filtre](https://gitlab.example/g/p/-/commit/0123456789abcdef)");
    assert.notEqual(old, text);
    assert.match(renderJiraIssue(old, { now }),/<span class="jira-dev-label">fix filtre<\/span><code class="jira-dev-ref">01234567<\/code>/);
  });

  it("rend pièces jointes, images locales et activité", () => {
    assert.match(html, /<img src="vscode-resource:\/doc\/attachments\/DEP-1\/capture\.png"/);
    assert.match(html, /<a class="jira-attachment" href="attachments\/DEP-1\/capture\.png" title="capture\.png"><span class="jira-thumb"><img src="vscode-resource:\/doc\/attachments\/DEP-1\/capture\.png"/);
    assert.match(html, /<h2>Activité <span class="jira-count">2<\/span><\/h2><button class="jira-btn jira-btn-subtle" data-action="sort-comments"/);
    assert.match(html, /<strong>Ana Martin<\/strong> <span class="jira-muted"><time datetime="2026-03-02 09:30" title="2026-03-02 09:30">il y a 4 jours<\/time><\/span>/);
    assert.match(html, /title="modifié le 2026-03-04 08:00">· modifié/);
  });

  it("dates anciennes et échéance dépassée", () => {
    const old = renderJiraIssue(text.replace("  labels:", '  due: "2026-01-10"\n  labels:'), { now: new Date("2026-12-01T12:00:00") });
    // Heure affichée dans le fuseau de la machine (UTC en CI) : 10:00 à Paris.
    const hour = new Intl.DateTimeFormat("fr", { hour: "2-digit", minute: "2-digit" }).format(new Date("2026-03-01T10:00:00.000+01:00"));
    assert.ok(old.includes(`Créé <time datetime="2026-03-01T10:00:00.000+0100" title="2026-03-01 10:00">1 mars 2026 à ${hour}</time>`));
    assert.match(old, /<span class="jira-overdue" title="Échéance dépassée \(2026-01-10\)">10 janv\. 2026<\/span>/);
  });

  it("signale un fichier qui n'est pas un ticket", () => {
    assert.match(renderJiraIssue("# Page"), /codoc-error/);
    assert.match(renderJiraIssue(text.replace(/## Description[\s\S]*?(?=## Sous-tâches)/, "")), /Aucune description/);
  });

  it("heuristiques : dates, statuts, priorités", () => {
    assert.equal(shortDate("2026-03-05"), "2026-03-05");
    assert.equal(shortDate("2026-03-05 09:30"), "2026-03-05 09:30");
    assert.equal(shortDate(undefined), "");
    assert.equal(guessStatusCategory("Annulé"), "done");
    assert.equal(guessStatusCategory("En recette"), "progress");
    assert.equal(guessStatusCategory("Ouvert"), "todo");
    assert.equal(guessStatusCategory("En recette", true), "done");
    assert.deepEqual(
      ["P1 - BLOQUANT", "P2 - MAJEUR", "P3 - MINEUR", "Highest", "Medium", "Lowest", "P4"].map(priorityLevel),
      ["highest", "high", "low", "highest", "medium", "lowest", "low"],
    );
  });
});
