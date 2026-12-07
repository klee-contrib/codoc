// `codoc jira pull` : import à sens unique Jira → dépôt. Chaque lot `jira.issues` (requête JQL) donne un .md par
// ticket, `<path>/<PROJET>/<CLÉ>.md`, et ses pièces jointes dans `<path>/<PROJET>/attachments/<CLÉ>/`.
// Incrémental : un premier passage léger (clé + date de mise à jour) repère les tickets à régénérer ; seuls
// ceux-là sont relus en entier.

import path from 'node:path'

import {createJiraClient, JIRA_STANDARD_FIELDS, JiraIssuesClient} from '../../clients/jira/jira-client.js'
import type {JiraAttachment, JiraComment, JiraIssue, JiraRemoteLink} from '../../clients/jira/jira-types.js'
import {getJiraConfig} from '../../config/codoc-config-jira.js'
import {jiraDecisions} from '../../config/codoc-inputs.js'
import {PROJECT_ROOT} from '../../config/codoc-paths.js'
import {fileExists, readFile, removePath, toPosixPath, writeBinaryFile, writeFile} from '../../services/files-service.js'
import {
  JIRA_RENDER_VERSION,
  RenderedAttachment,
  renderIssueMarkdown,
} from '../../services/jira/issue-markdown.js'
import {
  hashContent,
  JiraIssueState,
  loadPublishState,
  savePublishState,
  toSourceFile,
} from '../../services/lock/lock-file.js'
import {log} from '../../services/log/logger.js'
import {ConfirmInput, resolveInputs} from '../../services/resolve-inputs.js'
import type {JiraConfig, JiraIssuesEntryConfig} from '../../types/codoc-types.js'

export interface JiraPullOptions {
  /** Ne traite que ce lot (codocId ou path). Par défaut : tous. */
  entry?: string
  /** Régénère tous les tickets, même inchangés. */
  full?: boolean
  /** Affiche ce qui serait fait, sans rien écrire. */
  dryRun?: boolean
  /** Réponse automatique aux suppressions : true = accepte, false = refuse, undefined = demande. */
  confirm?: boolean
}

export type JiraPullClient = Pick<
  JiraIssuesClient,
  'baseUrl' | 'browseUrl' | 'searchIssues' | 'getAllComments' | 'getRemoteLinks' | 'findSprintFieldId' | 'downloadAttachment'
>

export interface JiraPullDeps {
  config: JiraConfig
  client: JiraPullClient
  /** Racine du projet : chemins `path` et `sourceFile` relatifs à elle. */
  root: string
  /** Tickets du lock (modifié sur place). */
  lock: Record<string, JiraIssueState>
  /** Enregistre le lock (appelé après chaque ticket : une interruption ne perd rien). */
  save: (lock: Record<string, JiraIssueState>) => void
  confirm: (decision: ConfirmInput) => Promise<boolean>
}

export interface JiraPullReport {
  /** Tickets écrits (ou à écrire en --dry-run). */
  written: string[]
  unchanged: number
  /** Tickets supprimés (ou à supprimer en --dry-run). */
  deleted: string[]
  /** Tickets sortis de leur lot, gardés sur refus. */
  kept: string[]
  /** Pièces jointes non téléchargées (désactivées ou trop lourdes), liées vers Jira. */
  linkedAttachments: number
  /** Commentaires à visibilité restreinte, non importés. */
  restrictedComments: number
}

/** Ticket repéré par le passage léger. */
interface Found {
  key: string
  updated: string
  entryId: string
  entry: JiraIssuesEntryConfig
  sourceFile: string
}

/** Lots par paquets de clés relus en entier (limite de longueur de la JQL `key in (…)`). */
const FULL_FETCH_BATCH = 50

/** Identifiant stable d'un lot dans le lock : son codocId, sinon son chemin. */
export function entryIdOf(e: Pick<JiraIssuesEntryConfig, 'codocId' | 'path'>): string {
  return e.codocId ?? toPosixPath(e.path)
}

/** `.md` d'un ticket. Ex. `issueSourceFile("doc/jira", "DEP-918")` → `doc/jira/DEP/DEP-918.md` */
export function issueSourceFile(entryPath: string, key: string, root: string = PROJECT_ROOT): string {
  return path.posix.join(toSourceFile(entryPath, root), key.split('-')[0], `${key}.md`)
}

/** Nom de fichier sûr sur tous les OS. Ex. `a/b:c?.png` → `a_b_c_.png` */
export function safeFileName(name: string): string {
  // oxlint-disable-next-line no-control-regex -- caractères interdits dans un nom de fichier
  const cleaned = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^[.\s]+|[.\s]+$/g, '')
  return cleaned || 'fichier'
}

/** Point d'entrée de la commande : config, client et lock réels. */
export async function jiraPull(opts: JiraPullOptions = {}): Promise<JiraPullReport> {
  const config = getJiraConfig()
  const state = loadPublishState()
  const lock = {...state.jiraIssues}
  return pullJiraIssues(
    {
      config,
      client: createJiraClient(config),
      root: PROJECT_ROOT,
      lock,
      save: (issues) => savePublishState({...loadPublishState(), jiraIssues: sortKeys(issues)}),
      confirm: async (decision) =>
        (await resolveInputs({decision}, {decision: {flag: opts.confirm, suggested: false}})).decision,
    },
    opts,
  )
}

export async function pullJiraIssues(deps: JiraPullDeps, opts: JiraPullOptions = {}): Promise<JiraPullReport> {
  const {config, client, root, lock} = deps
  const report: JiraPullReport = {written: [], unchanged: 0, deleted: [], kept: [], linkedAttachments: 0, restrictedComments: 0}
  const entries = selectEntries(config.issues, opts.entry)
  const scopeIds = new Set(entries.map(entryIdOf))
  const allIds = new Set(config.issues.map(entryIdOf))

  log.startProcess(opts.dryRun ? 'Import des tickets Jira (simulation)...' : 'Import des tickets Jira...')

  // 1. Passage léger : clés et dates de mise à jour de chaque lot.
  const found = new Map<string, Found>()
  for (const entry of entries) {
    const entryId = entryIdOf(entry)
    log.step0(`Lot "${entryId}" : ${entry.jql}`)
    let count = 0
    for await (const issue of client.searchIssues(entry.jql, ['updated'])) {
      count++
      const other = found.get(issue.key)
      if (other) {
        log.warning1(`${issue.key} déjà importé par le lot "${other.entryId}" : ignoré ici.`)
        continue
      }
      const sourceFile = issueSourceFile(entry.path, issue.key, root)
      found.set(issue.key, {key: issue.key, updated: issue.fields.updated ?? '', entryId, entry, sourceFile})
    }
    log.info1(`${count} ticket(s).`)
  }

  // Liens entre tickets : vers le .md local quand le ticket est importé, sinon vers Jira.
  const sourceByKey = new Map<string, string>(Object.entries(lock).map(([k, s]) => [k, s.sourceFile]))
  for (const f of found.values()) sourceByKey.set(f.key, f.sourceFile)

  // 2. Tickets à régénérer.
  const toWrite = [...found.values()].filter((f) => {
    const prev = lock[f.key]
    if (opts.full || !prev) return true
    if (prev.updated !== f.updated || prev.format !== JIRA_RENDER_VERSION || prev.sourceFile !== f.sourceFile) return true
    if (prev.entry !== f.entryId) return true
    const abs = path.join(root, f.sourceFile)
    if (!fileExists(abs)) return true
    if (hashContent(readFile(abs)) !== prev.hash) {
      log.warning1(`${f.sourceFile} modifié localement : régénéré depuis Jira (l'import est à sens unique).`)
      return true
    }
    return false
  })
  report.unchanged = found.size - toWrite.length

  if (opts.dryRun) {
    for (const f of toWrite) log.info1(`à écrire : ${f.key} → ${f.sourceFile}`)
    report.written = toWrite.map((f) => f.key)
  } else if (toWrite.length) {
    const sprintFieldId = await client.findSprintFieldId().catch(() => undefined)
    const fields = [...JIRA_STANDARD_FIELDS, ...(sprintFieldId ? [sprintFieldId] : []), ...Object.values(config.fields)]
    const ctx = {client, config, root, sprintFieldId, sourceByKey, report}
    for (let i = 0; i < toWrite.length; i += FULL_FETCH_BATCH) {
      const batch = toWrite.slice(i, i + FULL_FETCH_BATCH)
      const byKey = new Map(batch.map((f) => [f.key, f]))
      const jql = `key in (${batch.map((f) => f.key).join(',')})`
      for await (const issue of client.searchIssues(jql, fields)) {
        const f = byKey.get(issue.key)
        if (!f) continue
        byKey.delete(issue.key)
        lock[issue.key] = await writeIssue(ctx, f, issue, lock[issue.key])
        report.written.push(issue.key)
        log.success1(`${issue.key} → ${f.sourceFile}`)
        deps.save(lock)
      }
      for (const key of byKey.keys()) log.warning1(`${key} introuvable à la relecture (supprimé entre-temps ?) : ignoré.`)
    }
  }

  // 3. Tickets importés qui ne sortent plus de leur lot (ou dont le lot a disparu de codoc.yaml).
  const goneByEntry = new Map<string, string[]>()
  for (const [key, s] of Object.entries(lock)) {
    if (found.has(key)) continue
    const inScope = scopeIds.has(s.entry) || (!opts.entry && !allIds.has(s.entry))
    if (!inScope) continue
    goneByEntry.set(s.entry, [...(goneByEntry.get(s.entry) ?? []), key])
  }
  for (const [entryId, keys] of goneByEntry) {
    keys.sort()
    if (opts.dryRun) {
      for (const key of keys) log.info1(`à supprimer : ${key} → ${lock[key].sourceFile}`)
      report.deleted.push(...keys)
      continue
    }
    if (!(await deps.confirm(jiraDecisions.deleteGoneIssues(entryId, keys)))) {
      report.kept.push(...keys)
      continue
    }
    for (const key of keys) {
      removeIssueFiles(root, lock[key])
      delete lock[key]
      report.deleted.push(key)
      log.itemCleaned(`Ticket supprimé : ${key}`)
    }
    deps.save(lock)
  }

  printReport(report, Boolean(opts.dryRun))
  return report
}

function selectEntries(all: JiraIssuesEntryConfig[], wanted?: string): JiraIssuesEntryConfig[] {
  if (!wanted) return all
  const match = all.filter((e) => e.codocId === wanted || toPosixPath(e.path) === toPosixPath(wanted))
  if (!match.length) {
    throw new Error(`Lot Jira "${wanted}" introuvable. Lots déclarés : ${all.map(entryIdOf).join(', ')}.`)
  }
  return match
}

interface WriteCtx {
  client: JiraPullClient
  config: JiraConfig
  root: string
  sprintFieldId?: string
  sourceByKey: Map<string, string>
  report: JiraPullReport
}

async function writeIssue(ctx: WriteCtx, f: Found, issue: JiraIssue, prev?: JiraIssueState): Promise<JiraIssueState> {
  const {client, root} = ctx
  const mdDir = path.posix.dirname(f.sourceFile)

  // Ticket déplacé (autre lot, autre chemin) : l'ancien .md et ses pièces jointes partent.
  if (prev && prev.sourceFile !== f.sourceFile) removeIssueFiles(root, prev)

  const [comments, remoteLinks] = await Promise.all([
    client.getAllComments(issue),
    client.getRemoteLinks(issue.key).catch((): JiraRemoteLink[] => []),
  ])
  const publicComments = comments.filter((c: JiraComment) => !c.visibility)
  ctx.report.restrictedComments += comments.length - publicComments.length

  const {rendered, files} = await syncAttachments(ctx, f, issue.fields.attachment ?? [], prev)

  const relFromMd = (target: string) => path.posix.relative(mdDir, target)
  const byName = new Map<string, RenderedAttachment>()
  for (const r of rendered) if (!byName.has(r.attachment.filename)) byName.set(r.attachment.filename, r)

  const markdown = renderIssueMarkdown({
    issue,
    browseUrl: client.browseUrl(issue.key),
    comments: publicComments,
    remoteLinks,
    attachments: rendered,
    sprintFieldId: ctx.sprintFieldId,
    customFields: ctx.config.fields,
    adf: {
      jiraBaseUrl: client.baseUrl,
      issueHref: (key) => {
        const target = ctx.sourceByKey.get(key)
        return target ? relFromMd(target) : undefined
      },
      mediaHref: (attrs) => (attrs.alt ? byName.get(attrs.alt)?.href : undefined),
    },
  })
  writeFile(path.join(root, f.sourceFile), markdown)

  return {
    entry: f.entryId,
    sourceFile: f.sourceFile,
    updated: f.updated,
    hash: hashContent(markdown),
    format: JIRA_RENDER_VERSION,
    ...(Object.keys(files).length ? {attachments: files} : {}),
  }
}

/**
 * Télécharge les pièces jointes retenues (activées, sous la taille maximale), ne retélécharge que les nouvelles
 * ou celles dont le fichier a disparu, et supprime celles retirées du ticket. Les autres sont liées vers Jira.
 */
async function syncAttachments(
  ctx: WriteCtx,
  f: Found,
  attachments: JiraAttachment[],
  prev?: JiraIssueState,
): Promise<{rendered: RenderedAttachment[]; files: Record<string, string>}> {
  const {client, root} = ctx
  const mdDir = path.posix.dirname(f.sourceFile)
  const dir = path.posix.join(mdDir, 'attachments', f.key)
  const previous = prev?.sourceFile === f.sourceFile ? (prev.attachments ?? {}) : {}
  const files: Record<string, string> = {}
  const rendered: RenderedAttachment[] = []
  const usedNames = new Set<string>()

  for (const a of [...attachments].sort((x, y) => Number(x.id) - Number(y.id))) {
    const jiraHref = a.content ?? `${client.baseUrl}/rest/api/3/attachment/content/${a.id}`
    if (!f.entry.attachments || a.size > f.entry.maxAttachmentBytes) {
      rendered.push({attachment: a, href: jiraHref, local: false})
      ctx.report.linkedAttachments++
      continue
    }
    const local = uniqueName(safeFileName(a.filename), a.id, usedNames)
    const sourceFile = path.posix.join(dir, local)
    const abs = path.join(root, sourceFile)
    if (previous[sourceFile] !== a.id || !fileExists(abs)) {
      writeBinaryFile(abs, Buffer.from(await client.downloadAttachment(a.id)))
    }
    files[sourceFile] = a.id
    rendered.push({attachment: a, href: path.posix.relative(mdDir, sourceFile), local: true})
  }

  for (const old of Object.keys(previous)) if (!(old in files)) removePath(path.join(root, old))
  return {rendered, files}
}

/** Ex. deux `capture.png` → `capture.png`, puis `capture-10002.png` */
function uniqueName(name: string, id: string, used: Set<string>): string {
  let out = name
  if (used.has(out.toLowerCase())) {
    const ext = path.posix.extname(name)
    out = `${name.slice(0, name.length - ext.length)}-${id}${ext}`
  }
  used.add(out.toLowerCase())
  return out
}

function removeIssueFiles(root: string, s: JiraIssueState): void {
  removePath(path.join(root, s.sourceFile))
  for (const file of Object.keys(s.attachments ?? {})) removePath(path.join(root, file))
  const key = path.posix.basename(s.sourceFile, '.md')
  removePath(path.join(root, path.posix.dirname(s.sourceFile), 'attachments', key))
}

function sortKeys<T>(o: Record<string, T>): Record<string, T> {
  return Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b, 'en', {numeric: true})))
}

function printReport(r: JiraPullReport, dryRun: boolean): void {
  const verb = dryRun ? 'à écrire' : 'écrit(s)'
  const parts = [`${r.written.length} ${verb}`, `${r.unchanged} inchangé(s)`]
  if (r.deleted.length) parts.push(`${r.deleted.length} ${dryRun ? 'à supprimer' : 'supprimé(s)'}`)
  if (r.kept.length) parts.push(`${r.kept.length} gardé(s) hors requête`)
  log.endProcess(`Tickets Jira : ${parts.join(', ')}.`)
  if (r.linkedAttachments) log.info0(`${r.linkedAttachments} pièce(s) jointe(s) laissée(s) dans Jira (désactivées ou trop lourdes).`)
  if (r.restrictedComments) log.info0(`${r.restrictedComments} commentaire(s) à visibilité restreinte non importé(s).`)
}
