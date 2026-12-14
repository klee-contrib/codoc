// Écriture d'un ticket importé par `codoc jira pull` : .md, pièces jointes (téléchargement, réduction des images) et
// suppression des fichiers d'un ticket.

import {readFileSync} from 'node:fs'
import path from 'node:path'

import type {JiraAttachment, JiraComment, JiraIssue, JiraRemoteLink} from '../../clients/jira/jira-types.js'
import {fileExists, removePath, writeBinaryFile, writeFile} from '../../services/files-service.js'
import {
  attachmentStamp,
  ImageCompressor,
  isCompressibleImage,
  isSensitiveAttachment,
  webpName,
} from '../../services/jira/attachment-media.js'
import {JIRA_RENDER_VERSION, RenderedAttachment, renderIssueMarkdown} from '../../services/jira/issue-markdown.js'
import {hashContent, JiraIssueState} from '../../services/lock/lock-file.js'
import type {JiraConfig} from '../../types/codoc-types.js'
import {safeFileName} from './jira-pull-paths.js'
import type {Found, JiraPullClient, JiraPullReport} from './jira-pull-types.js'

export interface WriteCtx {
  client: JiraPullClient
  config: JiraConfig
  root: string
  sprintFieldId?: string
  sourceByKey: Map<string, string>
  report: JiraPullReport
  compressImage?: ImageCompressor
}

export async function writeIssue(
  ctx: WriteCtx,
  f: Found,
  issue: JiraIssue,
  prev?: JiraIssueState,
): Promise<JiraIssueState> {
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
      plainMentions: true,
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
 * Télécharge les pièces jointes retenues (activées, non sensibles, sous la taille maximale), réduit les images
 * si le lot le demande, ne retraite que les nouvelles (ou celles dont le fichier a disparu ou dont les réglages de
 * réduction ont changé) et supprime celles retirées du ticket. Les autres sont liées vers Jira.
 * Lock : `{chemin local: marque}`, marque = id Jira, suffixée des réglages de réduction (cf. `attachmentStamp`).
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
  const previousByStamp = new Map(Object.entries(previous).map(([file, stamp]) => [stamp, file]))
  const files: Record<string, string> = {}
  const rendered: RenderedAttachment[] = []
  const usedNames = new Set<string>()

  for (const a of [...attachments].sort((x, y) => Number(x.id) - Number(y.id))) {
    const jiraHref = a.content ?? `${client.baseUrl}/rest/api/3/attachment/content/${a.id}`
    const sensitive = isSensitiveAttachment(a.filename)
    if (!f.entry.attachments || sensitive || a.size > f.entry.maxAttachmentBytes) {
      rendered.push({attachment: a, href: jiraHref, local: false})
      if (sensitive && f.entry.attachments) ctx.report.sensitiveAttachments++
      else ctx.report.linkedAttachments++
      continue
    }
    const images = ctx.compressImage && isCompressibleImage(a.filename) ? f.entry.images : undefined
    const stamp = attachmentStamp(a.id, images)

    // Déjà là avec les mêmes réglages : rien à faire.
    const kept = previousByStamp.get(stamp)
    const keptName = kept && path.posix.basename(kept)
    if (kept && keptName && !usedNames.has(keptName.toLowerCase()) && fileExists(path.join(root, kept))) {
      usedNames.add(keptName.toLowerCase())
      files[kept] = stamp
      rendered.push({attachment: a, href: path.posix.relative(mdDir, kept), local: true})
      continue
    }

    // Original déjà présent (import sans réduction) : réutilisé plutôt que retéléchargé.
    const original = previousByStamp.get(a.id)
    const bytes =
      original && fileExists(path.join(root, original))
        ? new Uint8Array(readFileSync(path.join(root, original)))
        : new Uint8Array(await client.downloadAttachment(a.id))
    const reduced = images ? await ctx.compressImage!(bytes, images) : undefined
    if (reduced) ctx.report.savedBytes += bytes.length - reduced.length

    const name = safeFileName(reduced ? webpName(a.filename) : a.filename)
    const sourceFile = path.posix.join(dir, uniqueName(name, a.id, usedNames))
    writeBinaryFile(path.join(root, sourceFile), Buffer.from(reduced ?? bytes))
    files[sourceFile] = stamp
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

export function removeIssueFiles(root: string, s: JiraIssueState): void {
  removePath(path.join(root, s.sourceFile))
  for (const file of Object.keys(s.attachments ?? {})) removePath(path.join(root, file))
  const key = path.posix.basename(s.sourceFile, '.md')
  removePath(path.join(root, path.posix.dirname(s.sourceFile), 'attachments', key))
}
