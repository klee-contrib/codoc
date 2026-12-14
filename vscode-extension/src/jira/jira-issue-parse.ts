// Lecture du .md d'un ticket généré par `codoc jira pull` : front matter `jira:` et sections connues.
import yaml from "js-yaml";

import {
  COMMENT_TITLE_RE,
  ISSUE_SECTIONS,
  type IssueSection,
  JIRA_FRONT_MATTER_KEY,
  JIRA_HEAD_RE,
  type JiraIssueMeta,
} from "../../../src/services/jira/issue-format.js";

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

const FRONT_MATTER_RE = /^﻿?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;
const FENCE_RE = /^ {0,3}(`{3,}|~{3,})/;

/** Vrai si le texte est un ticket généré par `codoc jira pull` (front matter avec `jira.key`). */
export function isJiraIssueText(text: string): boolean {
  return JIRA_HEAD_RE.test(text) && parseFrontMatter(text) !== undefined;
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
  const jira = (data as Record<string, JiraIssueMeta | undefined> | null)?.[JIRA_FRONT_MATTER_KEY];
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
    const i = ISSUE_SECTIONS.indexOf(title as IssueSection, next);
    if (i < 0) return false;
    next = i + 1;
    return true;
  });
  const section = (title: IssueSection) => trimBlock(parts.find((p) => p.title === title)?.lines ?? []);

  // Préambule : avis de génération et `# [CLÉ] résumé`.
  const head = parts[0].lines.filter((l) => !/^<!--.*-->$/.test(l.trim()));
  const titleLine = head.find((l) => l.startsWith("# ")) ?? "";
  const summary = titleLine.replace(/^# /, "").replace(/^\[[^\]]*\]\s*/, "").trim();

  const comments = splitOnHeadings(section("Commentaires").split("\n"), "### ", () => true)
    .filter((p) => p.title !== undefined)
    .map((p): JiraComment => {
      const m = COMMENT_TITLE_RE.exec(p.title!);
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
