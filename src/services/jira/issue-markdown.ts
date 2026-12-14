// Ticket Jira → fichier .md : front matter `jira:` (champs) puis description, sous-tâches, liens, pièces jointes
// et commentaires. Lu tel quel dans le dépôt, et par l'éditeur de ticket de l'extension.

import yaml from 'js-yaml'

import type {
  AdfNode,
  JiraAttachment,
  JiraComment,
  JiraIssue,
  JiraIssueRef,
  JiraNamed,
  JiraRemoteLink,
  JiraUser,
} from '../../clients/jira/jira-types.js'
import {adfToMarkdown, AdfToMarkdownContext, escapeText} from '../conversion/adfToMarkdown/index.js'
import {
  commentHeading,
  commitsLine,
  COMMIT_URL_RE,
  type IssueSection,
  type JiraIssueMeta,
  JIRA_FRONT_MATTER_KEY,
  REVIEW_RELATION,
  REVIEW_URL_RE,
  statusSuffix,
} from './issue-format.js'

/**
 * Version du format produit : un changement de rendu l'incrémente, ce qui régénère tous les tickets au prochain
 * `codoc jira pull` (sans attendre qu'ils changent dans Jira).
 */
export const JIRA_RENDER_VERSION = 2

export const GENERATED_NOTICE =
  '<!-- Généré par `codoc jira pull` depuis Jira : toute modification locale sera écrasée au prochain import. -->'

/** Pièce jointe telle que le .md la référence : fichier téléchargé (chemin relatif au .md) ou lien Jira. */
export interface RenderedAttachment {
  attachment: JiraAttachment
  href: string
  /** Vrai si `href` pointe un fichier du dépôt. */
  local: boolean
}

export interface IssueRenderInput {
  issue: JiraIssue
  browseUrl: string
  comments: JiraComment[]
  remoteLinks: JiraRemoteLink[]
  attachments: RenderedAttachment[]
  /** Id du champ sprint, s'il existe sur le site. */
  sprintFieldId?: string
  /** Champs personnalisés à exporter : nom dans le front matter → id Jira. Ex. `{storyPoints: "customfield_10016"}` */
  customFields?: Record<string, string>
  /** Contexte de conversion ADF : liens vers les autres tickets et médias. */
  adf: AdfToMarkdownContext
}

/** Ticket complet en Markdown (fins de ligne `\n`, terminé par un saut de ligne). */
export function renderIssueMarkdown(input: IssueRenderInput): string {
  const {issue, adf} = input
  const f = issue.fields
  const issueLink = (ref: JiraIssueRef) => `[${ref.key}](${adf.issueHref?.(ref.key) ?? `${baseOf(input.browseUrl)}/browse/${ref.key}`})`

  const sections: string[] = [
    `---\n${yaml.dump({[JIRA_FRONT_MATTER_KEY]: frontMatter(input)}, {lineWidth: -1, noRefs: true, quotingType: '"'})}---`,
    GENERATED_NOTICE,
    `# [${issue.key}] ${escapeText(f.summary ?? '')}`.trimEnd(),
  ]
  const section = (title: IssueSection, body: string) => body && sections.push(`## ${title}\n\n${body}`)

  // Titres décalés sous ceux du ticket (`##` sections, `###` commentaires) : le .md reste découpable sans ambiguïté.
  section('Description', adfToMarkdown(f.description, {...adf, headingOffset: 2}))

  const refLine = (ref: JiraIssueRef) => {
    const rf = ref.fields ?? {}
    return `${issueLink(ref)} ${escapeText(rf.summary ?? '')}`.trimEnd() + statusSuffix(rf.status?.name && escapeText(rf.status.name))
  }
  section(
    'Sous-tâches',
    (f.subtasks ?? [])
      .map((s) => `- [${s.fields?.status?.statusCategory?.key === 'done' ? 'x' : ' '}] ${refLine(s)}`)
      .join('\n'),
  )

  const links = (f.issuelinks ?? []).flatMap((l) => {
    if (l.outwardIssue) return [`- **${escapeText(l.type.outward)}** ${refLine(l.outwardIssue)}`]
    if (l.inwardIssue) return [`- **${escapeText(l.type.inward)}** ${refLine(l.inwardIssue)}`]
    return []
  })
  links.push(...remoteLinkLines(issue.key, input.remoteLinks))
  section('Liens', links.join('\n'))

  section(
    'Pièces jointes',
    input.attachments
      .map(({attachment: a, href, local}) => `- [${escapeText(a.filename)}](${encodeHref(href)}) — ${formatSize(a.size)}${local ? '' : ' (dans Jira)'}`)
      .join('\n'),
  )

  section('Commentaires', input.comments.map((c) => renderComment(c, adf, input.browseUrl)).join('\n\n'))

  return sections.join('\n\n') + '\n'
}

/** Préfixe ajouté par l'intégration GitLab / GitHub au titre. Ex. `Merge request - DEP-1: Titre` → `DEP-1: Titre` */
const REVIEW_TITLE_PREFIX_RE = /^(?:merge|pull) request\s*-\s*/i

/**
 * Liens distants, sans doublon (commits : un dépôt de code par ticket en compte des dizaines, un compteur et la
 * commande git suffisent) : merge requests et autres liens (Confluence…) gardés un par un, commits regroupés
 * en une ligne. Ex. 12 commits → ``- **commits** 12 : `git log --all --grep=DEP-1` ``
 */
function remoteLinkLines(key: string, remoteLinks: JiraRemoteLink[]): string[] {
  const lines: string[] = []
  const seen = new Set<string>()
  let commits = 0
  for (const r of remoteLinks) {
    const url = r.object.url
    if (seen.has(url)) continue
    seen.add(url)
    const title = r.object.title || url
    if (COMMIT_URL_RE.test(url) || /^commit\s*-/i.test(title)) {
      commits++
    } else if (REVIEW_URL_RE.test(url)) {
      lines.push(`- **${REVIEW_RELATION}** [${escapeText(title.replace(REVIEW_TITLE_PREFIX_RE, ''))}](${url})`)
    } else {
      lines.push(`- **${escapeText(r.relationship || 'lien')}** [${escapeText(title)}](${url})`)
    }
  }
  if (commits) lines.push(commitsLine(commits, key))
  return lines
}

/** Blocs de code (logs, traces) des commentaires tronqués au-delà de ce nombre de lignes. */
const COMMENT_CODE_MAX_LINES = 30

function renderComment(c: JiraComment, adf: AdfToMarkdownContext, browseUrl: string): string {
  const edited = c.updated && c.updated !== c.created ? formatDateTime(c.updated) : undefined
  const truncateCode = {maxLines: COMMENT_CODE_MAX_LINES, url: `${browseUrl}?focusedCommentId=${c.id}`}
  const body = adfToMarkdown(c.body, {...adf, headingOffset: 3, truncateCode}) || '*(vide)*'
  return `${commentHeading(escapeText(userName(c.author) ?? 'Anonyme'), formatDateTime(c.created), edited)}\n\n${body}`
}

/** Champs du ticket, sans valeur vide (le front matter ne garde que ce qui est renseigné). */
function frontMatter(input: IssueRenderInput): Record<string, unknown> {
  const f = input.issue.fields
  const names = (list?: JiraNamed[]) => list?.map((x) => x.name)
  const sprintValue = input.sprintFieldId ? f[input.sprintFieldId] : undefined
  const sprints = Array.isArray(sprintValue) ? sprintValue.map((s) => (s as {name?: string})?.name).filter(Boolean) : []
  const custom = Object.fromEntries(
    Object.entries(input.customFields ?? {}).flatMap(([name, id]) => {
      const v = fieldValue(f[id], input.adf)
      return v === undefined ? [] : [[name, v]]
    }),
  )
  return compact({
    key: input.issue.key,
    url: input.browseUrl,
    project: f.project?.key,
    type: f.issuetype?.name,
    status: f.status?.name,
    statusCategory: f.status?.statusCategory?.key,
    priority: f.priority?.name,
    resolution: f.resolution?.name,
    assignee: userName(f.assignee),
    reporter: userName(f.reporter),
    parent: f.parent?.key,
    sprints,
    labels: f.labels,
    components: names(f.components),
    fixVersions: names(f.fixVersions),
    affectsVersions: names(f.versions),
    created: f.created,
    updated: f.updated,
    resolved: f.resolutiondate,
    due: f.duedate,
    fields: custom,
  } satisfies {[K in keyof JiraIssueMeta]-?: unknown})
}

/**
 * Valeur d'un champ personnalisé pour le front matter : texte, nombre ou booléen tel quel ; option, utilisateur
 * ou version par son libellé ; texte riche (ADF) en Markdown ; liste élément par élément. `undefined` si vide.
 */
export function fieldValue(v: unknown, adf: AdfToMarkdownContext = {}): unknown {
  if (v === null || v === undefined || v === '') return undefined
  if (Array.isArray(v)) {
    const out = v.map((x) => fieldValue(x, adf)).filter((x) => x !== undefined)
    return out.length ? out : undefined
  }
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>
    if (o.type === 'doc') return adfToMarkdown(o as unknown as AdfNode, adf) || undefined
    for (const k of ['displayName', 'value', 'name', 'key']) if (typeof o[k] === 'string') return o[k]
    return undefined
  }
  return v
}

function compact(o: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(o).filter(([, v]) => {
      if (v === null || v === undefined || v === '') return false
      if (Array.isArray(v)) return v.length > 0
      if (typeof v === 'object') return Object.keys(v).length > 0
      return true
    }),
  )
}

function userName(u?: JiraUser | null): string | undefined {
  return u ? (u.displayName ?? u.accountId) : undefined
}

function baseOf(browseUrl: string): string {
  return browseUrl.replace(/\/browse\/[^/]+$/, '')
}

/** Date Jira → `AAAA-MM-JJ HH:mm`, dans le fuseau donné par Jira. Ex. `2026-03-05T14:12:00.000+0100` → `2026-03-05 14:12` */
export function formatDateTime(iso: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(iso)
  return m ? `${m[1]} ${m[2]}` : iso
}

/** Ex. `512` → `512 o`, `1536` → `1,5 Ko`, `5242880` → `5 Mo` */
export function formatSize(bytes: number): string {
  const units = ['o', 'Ko', 'Mo', 'Go']
  let v = bytes
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  return `${Number.isInteger(v) ? v : v.toFixed(1).replace('.', ',').replace(/,0$/, '')} ${units[i]}`
}

/** Chemin relatif → destination de lien Markdown (espaces et parenthèses encodés). */
function encodeHref(href: string): string {
  return /^[a-z]+:\/\//i.test(href) ? href : href.split('/').map(encodeURIComponent).join('/')
}
