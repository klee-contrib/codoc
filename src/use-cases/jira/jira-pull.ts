// `codoc jira pull` : import à sens unique Jira → dépôt. Chaque lot `jira.issues` (requête JQL) donne un .md par
// ticket, `<path>/<PROJET>/<CLÉ>.md`, et ses pièces jointes dans `<path>/<PROJET>/attachments/<CLÉ>/`.
// Incrémental : un premier passage léger (clé + date de mise à jour) repère les tickets à régénérer ; seuls
// ceux-là sont relus en entier.


import path from 'node:path'

import {createJiraClient, JIRA_STANDARD_FIELDS} from '../../clients/jira/jira-client.js'
import {getJiraConfig} from '../../config/codoc-config-jira.js'
import {jiraDecisions} from '../../config/codoc-inputs.js'
import {PROJECT_ROOT} from '../../config/codoc-paths.js'
import {fileExists, readFile, toPosixPath} from '../../services/files-service.js'
import {JIRA_RENDER_VERSION} from '../../services/jira/issue-markdown.js'
import {hashContent, loadPublishState, savePublishState} from '../../services/lock/lock-file.js'
import {loadImageCompressor} from '../../services/jira/attachment-media.js'
import {log} from '../../services/log/logger.js'
import {resolveInputs} from '../../services/resolve-inputs.js'
import type {JiraIssuesEntryConfig} from '../../types/codoc-types.js'
import {entryIdOf, issueSourceFile} from './jira-pull-paths.js'
import type {Found, JiraPullDeps, JiraPullOptions, JiraPullReport} from './jira-pull-types.js'
import {removeIssueFiles, WriteCtx, writeIssue} from './jira-pull-write.js'

export {entryIdOf, issueSourceFile, safeFileName} from './jira-pull-paths.js'
export type {JiraPullClient, JiraPullDeps, JiraPullOptions, JiraPullReport} from './jira-pull-types.js'

/** Lots par paquets de clés relus en entier (limite de longueur de la JQL `key in (…)`). */
const FULL_FETCH_BATCH = 50

/** Point d'entrée de la commande : config, client et lock réels. */
export async function jiraPull(opts: JiraPullOptions = {}): Promise<JiraPullReport> {
  const config = getJiraConfig()
  const compressImage = config.issues.some((e) => e.images) ? await loadImageCompressor() : undefined
  if (config.issues.some((e) => e.images) && !compressImage) {
    log.warning0("Module « sharp » indisponible : images Jira gardées dans leur format d'origine (npm i -g sharp).")
  }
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
      compressImage,
    },
    opts,
  )
}

export async function pullJiraIssues(deps: JiraPullDeps, opts: JiraPullOptions = {}): Promise<JiraPullReport> {
  const {config, client, root, lock} = deps
  const report: JiraPullReport = {
    written: [],
    unchanged: 0,
    deleted: [],
    kept: [],
    linkedAttachments: 0,
    sensitiveAttachments: 0,
    savedBytes: 0,
    restrictedComments: 0,
  }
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
    const ctx: WriteCtx = {client, config, root, sprintFieldId, sourceByKey, report, compressImage: deps.compressImage}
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
  if (r.sensitiveAttachments) {
    log.info0(`${r.sensitiveAttachments} pièce(s) jointe(s) sensible(s) (clés, certificats, .env…) non téléchargée(s), liée(s) vers Jira.`)
  }
  if (r.savedBytes) log.info0(`Images réduites : ${(r.savedBytes / 1024 / 1024).toFixed(1)} Mo économisés.`)
  if (r.restrictedComments) log.info0(`${r.restrictedComments} commentaire(s) à visibilité restreinte non importé(s).`)
}
