// Format des tickets `.md` écrits par `codoc jira pull` : partagé entre l'écriture (CLI, `issue-markdown.ts`) et la
// lecture (extension VS Code / JetBrains, `jira-issue-view.ts`). Module pur, sans dépendance Node : il est aussi
// embarqué dans les pages web des extensions. Le plugin IntelliJ (Java) répète `JIRA_HEAD_RE` dans `JiraIssueFiles`.

/** Clé racine du front matter. */
export const JIRA_FRONT_MATTER_KEY = 'jira'

/** Début d'un ticket généré : front matter dont la première clé est `jira:`. */
export const JIRA_HEAD_RE = /^﻿?---\r?\njira:\r?\n/

/** Front matter `jira:` (seules les valeurs renseignées sont présentes). */
export interface JiraIssueMeta {
  key: string
  url?: string
  project?: string
  type?: string
  status?: string
  statusCategory?: string
  priority?: string
  resolution?: string
  assignee?: string
  reporter?: string
  parent?: string
  sprints?: string[]
  labels?: string[]
  components?: string[]
  fixVersions?: string[]
  affectsVersions?: string[]
  created?: string
  updated?: string
  resolved?: string
  due?: string
  fields?: Record<string, unknown>
}

/** Sections `##` du ticket, dans leur ordre d'écriture. */
export const ISSUE_SECTIONS = ['Description', 'Sous-tâches', 'Liens', 'Pièces jointes', 'Commentaires'] as const
export type IssueSection = (typeof ISSUE_SECTIONS)[number]

/** Suffixe de statut d'un ticket lié (`status` déjà échappé). Ex. `En cours` → ` — *En cours*` */
export const statusSuffix = (status: string | undefined): string => (status ? ` — *${status}*` : '')
/** Ligne terminée par un éventuel suffixe de statut : 1 = début, 2 = statut (échappé). */
export const STATUS_SUFFIX_RE = /^(.*?)(?: — \*((?:\\.|[^*\\])+)\*)?$/

/** Ligne de commits regroupés. Ex. ``- **commits** 12 : `git log --all --grep=DEP-1` `` */
export const commitsLine = (count: number, key: string): string => `- **commits** ${count} : \`git log --all --grep=${key}\``
/** 1 = nombre de commits, 2 = commande git. */
export const COMMITS_LINE_RE = /^- \*\*commits\*\* (\d+) : `([^`]+)`$/

/** Relation des liens vers une merge / pull request. */
export const REVIEW_RELATION = 'merge request'

/** Titre d'un commentaire (`author` déjà échappé). Ex. `### Alice — 2026-03-05 14:12 (modifié le 2026-03-06 09:00)` */
export const commentHeading = (author: string, date: string, editedDate?: string): string =>
  `### ${author} — ${date}${editedDate ? ` (modifié le ${editedDate})` : ''}`
/** Titre d'un commentaire, sans `### ` : 1 = auteur, 2 = date, 3 = « modifié le … » éventuel. */
export const COMMENT_TITLE_RE = /^(.*) — (\d{4}-\d{2}-\d{2} \d{2}:\d{2})(?: \((modifié le [^)]*)\))?$/

/** URL d'un commit (GitLab, GitHub, Bitbucket). 1 = hash. */
export const COMMIT_URL_RE = /\/commits?\/([0-9a-f]{7,40})(?:[/?#]|$)/i
/** URL d'une merge / pull request (GitLab, GitHub, Bitbucket). 1 = numéro. */
export const REVIEW_URL_RE = /\/(?:merge_requests|pull|pull-requests)\/(\d+)(?:[/?#]|$)/
