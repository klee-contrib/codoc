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

/**
 * Version du format produit : un changement de rendu l'incrémente, ce qui régénère tous les tickets au prochain
 * `codoc jira pull` (sans attendre qu'ils changent dans Jira).
 */
export const JIRA_RENDER_VERSION = 1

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
    `---\n${yaml.dump({jira: frontMatter(input)}, {lineWidth: -1, noRefs: true, quotingType: '"'})}---`,
    GENERATED_NOTICE,
    `# [${issue.key}] ${escapeText(f.summary ?? '')}`.trimEnd(),
  ]
  const section = (title: string, body: string) => body && sections.push(`## ${title}\n\n${body}`)

  // Titres décalés sous ceux du ticket (`##` sections, `###` commentaires) : le .md reste découpable sans ambiguïté.
  section('Description', adfToMarkdown(f.description, {...adf, headingOffset: 2}))

  const refLine = (ref: JiraIssueRef) => {
    const rf = ref.fields ?? {}
    const status = rf.status?.name ? ` — *${escapeText(rf.status.name)}*` : ''
    return `${issueLink(ref)} ${escapeText(rf.summary ?? '')}`.trimEnd() + status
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
  for (const r of input.remoteLinks) {
    const label = escapeText(r.object.title || r.object.url)
    links.push(`- **${escapeText(r.relationship || 'lien')}** [${label}](${r.object.url})`)
  }
  section('Liens', links.join('\n'))

  section(
    'Pièces jointes',
    input.attachments
      .map(({attachment: a, href, local}) => `- [${escapeText(a.filename)}](${encodeHref(href)}) — ${formatSize(a.size)}${local ? '' : ' (dans Jira)'}`)
      .join('\n'),
  )

  section('Commentaires', input.comments.map((c) => renderComment(c, adf)).join('\n\n'))

  return sections.join('\n\n') + '\n'
}

function renderComment(c: JiraComment, adf: AdfToMarkdownContext): string {
  const edited = c.updated && c.updated !== c.created ? ` (modifié le ${formatDateTime(c.updated)})` : ''
  const body = adfToMarkdown(c.body, {...adf, headingOffset: 3}) || '*(vide)*'
  return `### ${escapeText(userName(c.author) ?? 'Anonyme')} — ${formatDateTime(c.created)}${edited}\n\n${body}`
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
  })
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
