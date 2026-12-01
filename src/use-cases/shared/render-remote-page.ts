import path from 'path'

import {ConfluencePage} from '../../clients/confluence/clients/pages-client.js'
import {ConfluenceClient} from '../../clients/confluence/confluence-client.js'
import {isAttachmentDownload} from '../../clients/confluence/utils/confluence-util.js'
import {PROJECT_ROOT} from '../../config/codoc-paths.js'
import {fetchAttachmentBinary, fetchAttachmentText} from '../../services/confluence/attachments.js'
import {renderMarkdown} from '../../services/conversion/confluenceToMarkdown/index.js'
import {
  crossPageAttachments,
  embeddedAttachmentFilenames,
  sanitizeAttachmentFilename,
} from '../../services/conversion/shared/image-attachments.js'
import {formatPageHref, PageLinkRef} from '../../services/conversion/shared/page-link-ref.js'
import {log} from '../../services/log/logger.js'
import {fileExists, toPosixPath, writeBinaryFile, writeFile} from '../../services/files-service.js'

// Chemin du .md + imagesDir → chemin relatif d'imagesDir vu depuis le .md.
// Ex. `imgRelPathFor("doc/p.md", "doc/img")` → `"img"`
export function imgRelPathFor(localPath: string, imagesDir?: string): string | undefined {
  return imagesDir ? path.posix.relative(path.posix.dirname(toPosixPath(localPath)), toPosixPath(imagesDir)) : undefined
}

/** Format lisible d'une taille en octets (KiB / MiB). */
function humanBytes(n: number): string {
  if (n < 1024) return `${n} o`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} Kio`
  return `${(n / (1024 * 1024)).toFixed(1)} Mio`
}

/** Pièce jointe à télécharger : de la page elle-même, ou d'une autre page (image référencée via `<ri:page>`). */
interface AttachmentToDownload {
  filename: string
  sourcePage?: PageLinkRef
}

async function downloadPageImages(
  client: ConfluenceClient,
  page: ConfluencePage,
  absImagesDir: string,
): Promise<{ok: number; failed: number}> {
  const files: AttachmentToDownload[] = [
    ...embeddedAttachmentFilenames(page.storageXml).map((filename) => ({filename})),
    ...crossPageAttachments(page.storageXml).map(({filename, page: sourcePage}) => ({filename, sourcePage})),
  ]
  if (!files.length) return {ok: 0, failed: 0}

  log.info4(`${files.length} pièce(s) jointe(s) à télécharger vers ${absImagesDir}`)
  let ok = 0
  let skipped = 0
  let failed = 0
  // Id des pages sources, résolu une fois par page (titre + espace, espace de la configuration par défaut).
  const sourceIds = new Map<string, Promise<string | undefined>>()
  const sourcePageId = (ref: PageLinkRef): Promise<string | undefined> => {
    const key = formatPageHref(ref)
    if (!sourceIds.has(key)) sourceIds.set(key, client.pages.findByTitle(ref.title, ref.spaceKey).then((p) => p?.id))
    return sourceIds.get(key)!
  }
  for (const {filename, sourcePage} of files) {
    // Doit rester identique au nom utilisé côté lien markdown (preprocess.ts), sinon lien mort.
    const localFilename = sanitizeAttachmentFilename(filename)
    const absPath = path.resolve(absImagesDir, localFilename)
    if (fileExists(absPath)) {
      log.info4(`${localFilename}  (déjà présente)`)
      skipped++
      continue
    }
    const pageId = sourcePage ? await sourcePageId(sourcePage) : page.id
    if (!pageId) {
      log.warning4(`${localFilename}  → page source introuvable : ${sourcePage?.title}`)
      failed++
      continue
    }
    const result = await fetchAttachmentBinary(client.attachments, pageId, filename)
    if (isAttachmentDownload(result)) {
      writeBinaryFile(absPath, result.data)
      log.success4(`[PULL] ${localFilename}  (${humanBytes(result.bytes)} via ${result.via})`)
      ok++
    } else if (result.notFound) {
      log.warning4(`${localFilename}  → pièce jointe introuvable sur la page`)
      failed++
    } else {
      log.error4(`${localFilename}  → v1: ${result.v1Error ?? '-'}  |  v2: ${result.v2Error ?? '-'}`)
      failed++
    }
  }
  const parts = [`${ok} téléchargée(s)`]
  if (skipped) parts.push(`${skipped} déjà présente(s)`)
  if (failed) parts.push(`${failed} échec(s)`)
  log.info4(`Total : ${parts.join(', ')}`)
  return {ok, failed}
}

/**
 * Convertit une page Confluence en markdown sans écrire le .md (sert au merge 3-way du `sync`).
 * `writeImagesDir` : dossier où déposer les PNG draw.io générés (peut différer d'`imagesDir`, ex. dossier
 * temporaire pour la base du merge) ; les liens markdown pointent toujours vers `imagesDir`.
 */
export async function renderRemotePageMarkdown(
  client: ConfluenceClient,
  page: ConfluencePage,
  localPath: string,
  imagesDir?: string,
  writeImagesDir?: string,
): Promise<string> {
  const absImagesDir = imagesDir ? path.resolve(PROJECT_ROOT, writeImagesDir ?? imagesDir) : undefined
  return renderMarkdown(page.storageXml, {
    fetchAttachment: (filename) => fetchAttachmentText(client.attachments, page.id, filename),
    fetchUserName: (accountId) => client.users.getDisplayName(accountId),
    imagesDir: absImagesDir,
    imgRelPath: imgRelPathFor(localPath, imagesDir),
    baseUrl: client.configuration.baseUrl,
  })
}

/** Télécharge les pièces jointes images de la page dans `imagesDir` (ignore celles déjà présentes). */
export async function downloadRemotePageImages(
  client: ConfluenceClient,
  page: ConfluencePage,
  imagesDir?: string,
): Promise<void> {
  if (imagesDir) await downloadPageImages(client, page, path.resolve(PROJECT_ROOT, imagesDir))
}

/** Écrit la page en .md local (+ images) et renvoie le markdown écrit. */
export async function renderRemotePageToLocal(
  client: ConfluenceClient,
  page: ConfluencePage,
  localPath: string,
  imagesDir?: string,
): Promise<string> {
  const markdown = await renderRemotePageMarkdown(client, page, localPath, imagesDir)
  writeFile(path.resolve(PROJECT_ROOT, localPath), markdown)
  await downloadRemotePageImages(client, page, imagesDir)
  return markdown
}
