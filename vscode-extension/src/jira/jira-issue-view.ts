// Vue « Jira » d'un ticket importé par `codoc jira pull` : lecture du .md généré (front matter `jira:` + sections) et
// rendu HTML façon Jira (en-tête, colonne principale, panneau Détails). Sans dépendance à l'éditeur hôte : tourne
// côté extension (VS Code) ou dans la page (IntelliJ). Lecture seule.
import yaml from "js-yaml";
import MarkdownIt from "markdown-it";

import { codocMarkdownIt } from "../preview/codoc-markdown-it.js";

/** Front matter `jira:` écrit par `codoc jira pull` (seules les valeurs renseignées sont présentes). */
export interface JiraIssueMeta {
  key: string;
  url?: string;
  project?: string;
  type?: string;
  status?: string;
  statusCategory?: string;
  priority?: string;
  resolution?: string;
  assignee?: string;
  reporter?: string;
  parent?: string;
  sprints?: string[];
  labels?: string[];
  components?: string[];
  fixVersions?: string[];
  affectsVersions?: string[];
  created?: string;
  updated?: string;
  resolved?: string;
  due?: string;
  fields?: Record<string, unknown>;
}

export interface JiraComment {
  author: string;
  date: string;
  /** « (modifié le …) », s'il y a lieu. */
  edited?: string;
  body: string;
}

export interface JiraIssueDoc {
  meta: JiraIssueMeta;
  /** Résumé du ticket (Markdown en ligne). */
  summary: string;
  description: string;
  subtasks: string;
  links: string;
  attachments: string;
  comments: JiraComment[];
}

/** Sections écrites par `renderIssueMarkdown`, dans leur ordre. */
const SECTIONS = ["Description", "Sous-tâches", "Liens", "Pièces jointes", "Commentaires"] as const;
type SectionTitle = (typeof SECTIONS)[number];

const FRONT_MATTER_RE = /^﻿?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;
const FENCE_RE = /^ {0,3}(`{3,}|~{3,})/;

/** Vrai si le texte est un ticket généré par `codoc jira pull` (front matter avec `jira.key`). */
export function isJiraIssueText(text: string): boolean {
  return /^﻿?---\r?\njira:\r?\n/.test(text) && parseFrontMatter(text) !== undefined;
}

function parseFrontMatter(text: string): { meta: JiraIssueMeta; rest: string } | undefined {
  const m = FRONT_MATTER_RE.exec(text);
  if (!m) return undefined;
  let data: unknown;
  try {
    data = yaml.load(m[1]);
  } catch {
    return undefined;
  }
  const jira = (data as { jira?: JiraIssueMeta } | null)?.jira;
  if (!jira || typeof jira !== "object" || typeof jira.key !== "string") return undefined;
  return { meta: jira, rest: text.slice(m[0].length) };
}

/** Découpe les lignes en blocs sur les titres `prefix titre` hors blocs de code ; `accept` filtre les titres. */
function splitOnHeadings(lines: string[], prefix: string, accept: (title: string) => boolean): { title?: string; lines: string[] }[] {
  const parts: { title?: string; lines: string[] }[] = [{ lines: [] }];
  let fence: string | undefined;
  for (const line of lines) {
    const f = FENCE_RE.exec(line)?.[1];
    if (f && (!fence || f.startsWith(fence))) fence = fence ? undefined : f[0].repeat(3);
    if (!fence && !f && line.startsWith(prefix) && accept(line.slice(prefix.length).trim())) {
      parts.push({ title: line.slice(prefix.length).trim(), lines: [] });
      continue;
    }
    parts.at(-1)!.lines.push(line);
  }
  return parts;
}

const trimBlock = (lines: string[]) => lines.join("\n").trim();

/** Lit un ticket généré ; `undefined` si le texte n'en est pas un. */
export function parseJiraIssue(text: string): JiraIssueDoc | undefined {
  const fm = parseFrontMatter(text);
  if (!fm) return undefined;
  const lines = fm.rest.replace(/\r\n/g, "\n").split("\n");

  // Sections connues, dans l'ordre : un titre « ## Liens » dans la description ne coupe pas avant « Description ».
  let next = 0;
  const parts = splitOnHeadings(lines, "## ", (title) => {
    const i = SECTIONS.indexOf(title as SectionTitle, next);
    if (i < 0) return false;
    next = i + 1;
    return true;
  });
  const section = (title: SectionTitle) => trimBlock(parts.find((p) => p.title === title)?.lines ?? []);

  // Préambule : avis de génération et `# [CLÉ] résumé`.
  const head = parts[0].lines.filter((l) => !/^<!--.*-->$/.test(l.trim()));
  const titleLine = head.find((l) => l.startsWith("# ")) ?? "";
  const summary = titleLine.replace(/^# /, "").replace(/^\[[^\]]*\]\s*/, "").trim();

  const comments = splitOnHeadings(section("Commentaires").split("\n"), "### ", () => true)
    .filter((p) => p.title !== undefined)
    .map((p): JiraComment => {
      const m = /^(.*) — (\d{4}-\d{2}-\d{2} \d{2}:\d{2})(?: \((modifié le [^)]*)\))?$/.exec(p.title!);
      return { author: m?.[1] ?? p.title!, date: m?.[2] ?? "", edited: m?.[3], body: trimBlock(p.lines) };
    });

  return {
    meta: fm.meta,
    summary,
    description: section("Description"),
    subtasks: section("Sous-tâches"),
    links: section("Liens"),
    attachments: section("Pièces jointes"),
    comments,
  };
}

// ─── Rendu ───────────────────────────────────────────────────────────────────

export interface JiraRenderOptions {
  /** Traduit un chemin relatif d'image (pièce jointe) en URL chargeable par la page. */
  resolveImage?: (src: string) => string | undefined;
}

const md = new MarkdownIt({ html: true, linkify: true }).use(codocMarkdownIt);
const esc = md.utils.escapeHtml;

const defaultImage = md.renderer.rules.image!;
md.renderer.rules.image = (tokens, idx, options, env: JiraRenderOptions, self) => {
  const src = tokens[idx].attrGet("src");
  const resolved = src && !/^[a-z][\w+.-]*:|^\/\/|^#/i.test(src) ? env.resolveImage?.(src) : undefined;
  if (resolved) tokens[idx].attrSet("src", resolved);
  return defaultImage(tokens, idx, options, env, self);
};

const renderMd = (text: string, env: JiraRenderOptions) => md.render(text, env);

/** Catégorie de statut Jira → couleur de pastille. */
const LOZENGE: Record<string, string> = { new: "todo", indeterminate: "progress", done: "done" };

/** `2026-03-05T14:12:00.000+0100` → `2026-03-05 14:12` (heure du site Jira, sans conversion). */
export function shortDate(iso: string | undefined): string {
  if (!iso) return "";
  const m = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?/.exec(iso);
  return m ? (m[2] ? `${m[1]} ${m[2]}` : m[1]) : iso;
}

function initials(name: string): string {
  const words = name.split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? "?") + (words.length > 1 ? words.at(-1)![0] : "")).toUpperCase();
}

/** Teinte stable dérivée du nom (avatars). */
function hue(name: string): number {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

const avatar = (name: string) => `<span class="jira-avatar" style="--hue:${hue(name)}" aria-hidden="true">${esc(initials(name))}</span>`;
const person = (name?: string) => (name ? `<span class="jira-person">${avatar(name)}${esc(name)}</span>` : `<span class="jira-none">Non assigné</span>`);
const chips = (values?: string[]) => (values?.length ? values.map((v) => `<span class="jira-chip">${esc(v)}</span>`).join("") : "");

function fieldText(value: unknown): string {
  if (value === null || value === undefined || value === "") return "";
  if (Array.isArray(value)) return value.map(fieldText).filter(Boolean).join(", ");
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

/** `storyPoints` → `Story points`. */
const fieldLabel = (name: string) => {
  const words = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

function detailRows(meta: JiraIssueMeta): string {
  const rows: [string, string][] = [
    ["Responsable", person(meta.assignee)],
    ["Rapporteur", meta.reporter ? person(meta.reporter) : ""],
    ["Priorité", meta.priority ? `<span class="jira-priority jira-priority-${esc(meta.priority.toLowerCase())}">${esc(meta.priority)}</span>` : ""],
    ["Type", meta.type ? esc(meta.type) : ""],
    ["Résolution", meta.resolution ? esc(meta.resolution) : ""],
    ["Parent", meta.parent ? `<span class="jira-key">${esc(meta.parent)}</span>` : ""],
    ["Sprint", esc((meta.sprints ?? []).join(", "))],
    ["Étiquettes", chips(meta.labels)],
    ["Composants", chips(meta.components)],
    ["Versions corrigées", chips(meta.fixVersions)],
    ["Versions affectées", chips(meta.affectsVersions)],
    ["Échéance", esc(shortDate(meta.due))],
    ...Object.entries(meta.fields ?? {}).map(([k, v]): [string, string] => [fieldLabel(k), esc(fieldText(v))]),
  ];
  return rows
    .filter(([, value]) => value)
    .map(([label, value]) => `<div class="jira-field"><dt>${esc(label)}</dt><dd>${value}</dd></div>`)
    .join("");
}

function datesBlock(meta: JiraIssueMeta): string {
  const dates = [
    ["Créé", meta.created],
    ["Mis à jour", meta.updated],
    ["Résolu", meta.resolved],
  ].filter(([, d]) => d);
  return dates.map(([label, d]) => `<div>${esc(label!)} : <time datetime="${esc(d!)}">${esc(shortDate(d))}</time></div>`).join("");
}

function sectionHtml(title: string, body: string, className: string): string {
  return body ? `<section class="jira-section ${className}"><h2>${esc(title)}</h2>${body}</section>` : "";
}

function commentHtml(c: JiraComment, env: JiraRenderOptions): string {
  const edited = c.edited ? ` <span class="jira-muted">· ${esc(c.edited)}</span>` : "";
  return `<article class="jira-comment">${avatar(c.author)}<div class="jira-comment-main">
<header><strong>${esc(c.author)}</strong> <span class="jira-muted">${esc(c.date)}</span>${edited}</header>
<div class="jira-comment-body">${renderMd(c.body, env)}</div></div></article>`;
}

/**
 * Rendu HTML (contenu de `<main>`) d'un ticket généré ; texte qui n'en est pas un → message d'erreur.
 * Liens : `<a href>` tels quels (relatifs au .md), à intercepter par la page ; boutons `data-action` :
 * `source` (ouvrir le Markdown), `jira` (ouvrir dans Jira, via le lien `href`).
 */
export function renderJiraIssue(text: string, options: JiraRenderOptions = {}): string {
  const issue = parseJiraIssue(text);
  if (!issue) return `<div class="codoc-error">Ce fichier n'est pas un ticket importé par <code>codoc jira pull</code>.</div>`;
  const { meta } = issue;
  const env: JiraRenderOptions = { ...options };
  const status = meta.status
    ? `<span class="jira-lozenge jira-lozenge-${LOZENGE[meta.statusCategory ?? ""] ?? "todo"}">${esc(meta.status)}</span>`
    : "";
  const crumbs = [meta.project, meta.parent, meta.key].filter(Boolean).map((c) => `<span>${esc(c!)}</span>`).join('<span class="jira-sep">/</span>');
  const jiraButton = meta.url
    ? `<a class="jira-btn" data-action="jira" href="${esc(meta.url)}" title="Ouvrir le ticket dans Jira">Ouvrir dans Jira ↗</a>`
    : "";

  const comments = issue.comments.length
    ? `<section class="jira-section jira-activity"><h2>Activité <span class="jira-count">${issue.comments.length}</span></h2>${issue.comments
        .map((c) => commentHtml(c, env))
        .join("")}</section>`
    : "";

  return `<div class="jira-issue">
<header class="jira-header">
<nav class="jira-crumbs">${crumbs}</nav>
<div class="jira-actions"><button class="jira-btn" data-action="source" title="Ouvrir le Markdown généré">Source</button>${jiraButton}</div>
<h1 class="jira-summary">${md.renderInline(issue.summary)}</h1>
</header>
<div class="jira-layout">
<div class="jira-main">
${sectionHtml("Description", issue.description ? renderMd(issue.description, env) : '<p class="jira-none">Aucune description</p>', "jira-description")}
${sectionHtml("Sous-tâches", issue.subtasks && renderMd(issue.subtasks, env), "jira-subtasks")}
${sectionHtml("Tickets liés", issue.links && renderMd(issue.links, env), "jira-links")}
${sectionHtml("Pièces jointes", issue.attachments && renderMd(issue.attachments, env), "jira-attachments")}
${comments}
</div>
<aside class="jira-side">
<div class="jira-status">${status}</div>
<section class="jira-details"><h2>Détails</h2><dl>${detailRows(meta)}</dl></section>
<div class="jira-dates jira-muted">${datesBlock(meta)}</div>
<p class="jira-readonly jira-muted">Importé de Jira par <code>codoc jira pull</code> : lecture seule, Jira fait foi.</p>
</aside>
</div>
</div>`;
}
