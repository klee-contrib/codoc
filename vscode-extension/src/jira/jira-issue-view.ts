// Vue « Jira » d'un ticket importé par `codoc jira pull` : lecture du .md généré (front matter `jira:` + sections) et
// rendu HTML façon Jira (en-tête, colonne principale, panneau Détails). Sans dépendance à l'éditeur hôte : tourne
// côté extension (VS Code) ou dans la page (IntelliJ). Lecture seule.
import type { JiraIssueMeta } from "../../../src/services/jira/issue-format.js";
import {
  attachmentsHtml,
  classifyLinks,
  count,
  devPanel,
  issueLinksHtml,
  parseItems,
  rowsList,
  sectionHtml,
  subtasksHtml,
} from "./jira-lists.js";
import {
  avatar,
  browseUrl,
  chips,
  DAY_FORMAT,
  fieldLabel,
  fieldText,
  parseDate,
  person,
  shortDate,
  timeHtml,
} from "./jira-format.js";
import {
  guessStatusCategory,
  ICONS,
  LOZENGE,
  lozenge,
  priorityHtml,
  type StatusCategory,
  typeIcon,
} from "./jira-icons.js";
import { esc, inline, type JiraRenderOptions, renderMd } from "./jira-markdown.js";
import { type JiraComment, parseJiraIssue } from "./jira-issue-parse.js";

// API publique historique : ce module reste le point d'entrée de la vue.
export type { JiraIssueMeta };
export type { JiraComment, JiraIssueDoc } from "./jira-issue-parse.js";
export { isJiraIssueText, parseJiraIssue } from "./jira-issue-parse.js";
export { relativeDate, shortDate } from "./jira-format.js";
export { guessStatusCategory, priorityLevel } from "./jira-icons.js";
export type { JiraRenderOptions } from "./jira-markdown.js";

/** Lien vers le ticket parent (`<a>` si son URL Jira se déduit de celle du ticket, sinon `<span>`) ; vide sans parent. */
function parentLink(meta: JiraIssueMeta, className?: string): string {
  if (!meta.parent) return "";
  const cls = className ? ` class="${className}"` : "";
  const url = browseUrl(meta, meta.parent);
  return url ? `<a${cls} href="${esc(url)}">${esc(meta.parent)}</a>` : `<span${cls}>${esc(meta.parent)}</span>`;
}

function dueHtml(meta: JiraIssueMeta, category: StatusCategory, now: Date): string {
  if (!meta.due) return "";
  const due = parseDate(meta.due);
  const overdue = due !== undefined && category !== "done" && due.getTime() + 86400_000 <= now.getTime();
  const shown = esc(due ? DAY_FORMAT.format(due) : shortDate(meta.due));
  return overdue ? `<span class="jira-overdue" title="Échéance dépassée (${esc(shortDate(meta.due))})">${shown}</span>` : shown;
}

function detailRows(meta: JiraIssueMeta, category: StatusCategory, now: Date): string {
  const rows: [string, string][] = [
    ["Responsable", person(meta.assignee)],
    ["Rapporteur", meta.reporter ? person(meta.reporter) : ""],
    ["Priorité", meta.priority ? priorityHtml(meta.priority) : ""],
    ["Type", meta.type ? `<span class="jira-type">${typeIcon(meta.type)}${esc(meta.type)}</span>` : ""],
    ["Parent", parentLink(meta, "jira-key")],
    ["Sprint", chips(meta.sprints)],
    ["Étiquettes", chips(meta.labels)],
    ["Composants", chips(meta.components)],
    ["Versions corrigées", chips(meta.fixVersions)],
    ["Versions affectées", chips(meta.affectsVersions)],
    ["Échéance", dueHtml(meta, category, now)],
    ...Object.entries(meta.fields ?? {}).map(([k, v]): [string, string] => [fieldLabel(k), esc(fieldText(v))]),
  ];
  return rows
    .filter(([, value]) => value)
    .map(([label, value]) => `<div class="jira-field"><dt>${esc(label)}</dt><dd>${value}</dd></div>`)
    .join("");
}

function datesBlock(meta: JiraIssueMeta, now: Date): string {
  const dates = [
    ["Créé", meta.created],
    ["Mis à jour", meta.updated],
    ["Résolu", meta.resolved],
  ].filter(([, d]) => d);
  return dates.map(([label, d]) => `<div>${esc(label!)} ${timeHtml(d!, now)}</div>`).join("");
}

function commentHtml(c: JiraComment, env: JiraRenderOptions, now: Date): string {
  const edited = c.edited ? ` <span class="jira-muted" title="${esc(c.edited)}">· modifié</span>` : "";
  const date = c.date ? timeHtml(c.date, now) : "";
  return `<article class="jira-comment">${avatar(c.author)}<div class="jira-comment-main">
<header><strong>${esc(c.author)}</strong> <span class="jira-muted">${date}</span>${edited}</header>
<div class="jira-comment-body">${renderMd(c.body, env)}</div></div></article>`;
}

/**
 * Rendu HTML (contenu de `<main>`) d'un ticket généré ; texte qui n'en est pas un → message d'erreur.
 * Liens : `<a href>` tels quels (relatifs au .md), à intercepter par la page ; boutons `data-action` :
 * `source` (ouvrir le Markdown), `jira` (ouvrir dans Jira, via le lien `href`), `sort-comments` (ordre de l'activité,
 * géré dans la page).
 */
export function renderJiraIssue(text: string, options: JiraRenderOptions = {}): string {
  const issue = parseJiraIssue(text);
  if (!issue) return `<div class="codoc-error">Ce fichier n'est pas un ticket importé par <code>codoc jira pull</code>.</div>`;
  const { meta } = issue;
  const env: JiraRenderOptions = { ...options };
  const now = options.now ?? new Date();
  const category = LOZENGE[meta.statusCategory ?? ""] ?? guessStatusCategory(meta.status);

  const crumbs = [
    meta.project ? `<span>${esc(meta.project)}</span>` : "",
    parentLink(meta),
    `<span class="jira-crumb-key">${typeIcon(meta.type)}${esc(meta.key)}</span>`,
  ]
    .filter(Boolean)
    .join('<span class="jira-sep">/</span>');
  const jiraButton = meta.url
    ? `<a class="jira-btn jira-btn-primary" data-action="jira" href="${esc(meta.url)}" title="Ouvrir le ticket dans Jira">Ouvrir dans Jira ${ICONS.external}</a>`
    : "";
  const status = meta.status
    ? `<div class="jira-status">${lozenge(meta.status, category)}${meta.resolution ? `<span class="jira-resolution">${esc(meta.resolution)}</span>` : ""}</div>`
    : "";

  const linkItems = issue.links ? parseItems(issue.links) : [];
  const links = linkItems && classifyLinks(linkItems);
  const linkSections = links
    ? issueLinksHtml(links.issues) +
      sectionHtml(`Pages Confluence ${count(links.pages.length)}`, links.pages.length ? rowsList(links.pages) : "", "jira-pages") +
      sectionHtml(`Liens web ${count(links.web.length)}`, links.web.length ? rowsList(links.web) : "", "jira-weblinks")
    : sectionHtml("Liens", renderMd(issue.links, env), "jira-links");

  const comments = issue.comments.length
    ? sectionHtml(
        `Activité ${count(issue.comments.length)}`,
        `<div class="jira-comments">${issue.comments.map((c) => commentHtml(c, env, now)).join("")}</div>`,
        "jira-activity",
        issue.comments.length > 1 ? `<button class="jira-btn jira-btn-subtle" data-action="sort-comments" title="Inverser l'ordre des commentaires">Plus récents d'abord</button>` : "",
      )
    : "";

  return `<div class="jira-issue">
<header class="jira-header">
<nav class="jira-crumbs">${crumbs}</nav>
<div class="jira-actions"><button class="jira-btn" data-action="source" title="Ouvrir le Markdown généré">Source</button>${jiraButton}</div>
<h1 class="jira-summary">${inline(issue.summary)}</h1>
</header>
<div class="jira-layout">
<div class="jira-main">
${sectionHtml("Description", issue.description ? renderMd(issue.description, env) : '<p class="jira-none">Aucune description</p>', "jira-description")}
${subtasksHtml(issue.subtasks, env)}
${linkSections}
${attachmentsHtml(issue.attachments, env)}
${comments}
</div>
<aside class="jira-side">
${status}
<section class="jira-panel jira-details"><h2>Détails</h2><dl class="jira-panel-body">${detailRows(meta, category, now)}</dl></section>
${links ? devPanel(links.dev, links.commits) : ""}
<div class="jira-dates jira-muted">${datesBlock(meta, now)}</div>
<p class="jira-readonly jira-muted">Importé de Jira par <code>codoc jira pull</code> : lecture seule, Jira fait foi.</p>
</aside>
</div>
</div>`;
}
