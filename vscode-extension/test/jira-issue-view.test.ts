import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { AdfNode } from "../../src/clients/jira/jira-types.js";
import { renderIssueMarkdown } from "../../src/services/jira/issue-markdown.js";
import { isJiraIssueText, parseJiraIssue, renderJiraIssue, shortDate } from "../src/jira/jira-issue-view.js";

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
      issuelinks: [{ type: { name: "Blocks", inward: "est bloqué par", outward: "bloque" }, outwardIssue: { key: "OPS-9", fields: { summary: "Infra" } } }],
    },
  },
  browseUrl: `${BASE}/browse/DEP-1`,
  comments: [
    { id: "c1", author: { accountId: "b", displayName: "Ana Martin" }, body: doc(para("Ok pour moi")), created: "2026-03-02T09:30:00.000+0100" },
    { id: "c2", author: { accountId: "a", displayName: "Jean Dupont" }, body: doc(para("Corrigé")), created: "2026-03-03T09:30:00.000+0100", updated: "2026-03-04T08:00:00.000+0100" },
  ],
  remoteLinks: [],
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
  const html = renderJiraIssue(text, { resolveImage: (src) => `vscode-resource:/doc/${src}` });

  it("rend en-tête, statut, détails et dates", () => {
    assert.match(html, /<nav class="jira-crumbs"><span>DEP<\/span><span class="jira-sep">\/<\/span><span>DEP-1<\/span><\/nav>/);
    assert.match(html, /<h1 class="jira-summary">Filtre &lt;b&gt;avancé&lt;\/b&gt;<\/h1>/);
    assert.match(html, /<span class="jira-lozenge jira-lozenge-progress">En cours<\/span>/);
    assert.match(html, /<dt>Responsable<\/dt><dd><span class="jira-person"><span class="jira-avatar" style="--hue:\d+" aria-hidden="true">JD<\/span>Jean Dupont<\/span><\/dd>/);
    assert.match(html, /<dt>Story points<\/dt><dd>5<\/dd>/);
    assert.match(html, /<span class="jira-chip">front<\/span><span class="jira-chip">ux<\/span>/);
    assert.match(html, /Mis à jour : <time datetime="2026-03-05T14:12:00.000\+0100">2026-03-05 14:12<\/time>/);
    assert.match(html, /data-action="jira" href="https:\/\/x\.atlassian\.net\/browse\/DEP-1"/);
    assert.ok(!html.includes("Rapporteur"));
  });

  it("rend sections, images locales et activité", () => {
    assert.match(html, /<img src="vscode-resource:\/doc\/attachments\/DEP-1\/capture\.png"/);
    assert.match(html, /<h2>Tickets liés<\/h2>/);
    assert.match(html, /<a href="DEP-2\.md">DEP-2<\/a>/);
    assert.match(html, /<h2>Activité <span class="jira-count">2<\/span><\/h2>/);
    assert.match(html, /<strong>Ana Martin<\/strong> <span class="jira-muted">2026-03-02 09:30<\/span>/);
    assert.match(html, /· modifié le 2026-03-04 08:00/);
  });

  it("signale un fichier qui n'est pas un ticket", () => {
    assert.match(renderJiraIssue("# Page"), /codoc-error/);
    assert.match(renderJiraIssue(text.replace(/## Description[\s\S]*?(?=## Sous-tâches)/, "")), /Aucune description/);
  });

  it("shortDate", () => {
    assert.equal(shortDate("2026-03-05"), "2026-03-05");
    assert.equal(shortDate(undefined), "");
  });
});
