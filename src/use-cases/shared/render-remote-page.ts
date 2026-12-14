import path from 'path'

import {ConfluencePage} from '../../clients/confluence/clients/pages-client.js'
import {ConfluenceClient} from '../../clients/confluence/confluence-client.js'
import {isAttachmentDownload} from '../../clients/confluence/utils/confluence-util.js'
import {PROJECT_ROOT} from '../../config/codoc-paths.js'
import {fetchAttachmentBinary, fetchAttachmentText} from '../../services/confluence/attachments.js'
import {renderMarkdown} from '../../services/conversion/confluenceToMarkdown/index.js'
import {
  crossPageAttachments,
  embeddedAttachments,
  GIT_MAX_PATH,
  localAttachmentFilename,
} from '../../services/conversion/shared/image-attachments.js'
import {formatPageHref, PageLinkRef} from '../../services/conversion/shared/page-link-ref.js'
import {withH1} from '../../services/conversion/shared/page-title.js'
import {refreshToc} from '../../services/conversion/shared/toc.js'
import {withPageWidth} from '../../services/conversion/shared/page-width.js'
import {withPageEmoji} from '../../services/conversion/shared/page-emoji.js'
import {log} from '../../services/log/logger.js'
import {pageLinksToUrlsVia} from './page-link-urls.js'
import {fileExists, toPosixPath, writeBinaryFile, writeFile} from '../../services/files-service.js'

// Chemin du .md + imagesDir → chemin relatif d'imagesDir vu depuis le .md.
// Ex. `imgRelPathFor("doc/p.md", "doc/img")` → `"img"`
export function imgRelPathFor(localPath: string, imagesDir?: string): string | undefined {
  return imagesDir ? path.posix.relative(path.posix.dirname(toPosixPath(localPath)), toPosixPath(imagesDir)) : undefined
}

/** Avertit si le chemin dépasse la limite de Git for Windows (MAX_PATH, sans `core.longpaths`) : le commit échouerait. */
function warnIfTooLongForGit(absPath: string): void {
  if (absPath.length <= GIT_MAX_PATH) return
  log.warning4(
    `Chemin de ${absPath.length} caractères (> ${GIT_MAX_PATH}) : git sous Windows le refusera sans ` +
      `\`git config core.longpaths true\`. Raccourcir le dossier ou le titre de la page : ${absPath}`,
  )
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
  localFilename: string
  sourcePage?: PageLinkRef
}

async function downloadPageImages(
  client: ConfluenceClient,
  page: ConfluencePage,
  absImagesDir: string,
): Promise<{ok: number; failed: number}> {
  const files: AttachmentToDownload[] = [
    ...embeddedAttachments(page.storageXml),
    ...crossPageAttachments(page.storageXml).map(({filename, page: sourcePage}) => ({
      filename,
      localFilename: localAttachmentFilename(filename, true),
      sourcePage,
    })),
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
  // Nom local identique à celui du lien markdown (preprocess.ts), sinon lien mort.
  for (const {filename, localFilename, sourcePage} of files) {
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
      warnIfTooLongForGit(absPath)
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
 * Pièce jointe draw.io : sur la page, sinon sur la page d'origine du diagramme (page copiée : la macro garde le
 * `pageId` de l'original, la pièce jointe n'a pas été dupliquée). Page d'origine supprimée ou inaccessible → undefined.
 */
async function fetchDrawioText(
  client: ConfluenceClient,
  pageId: string,
  filename: string,
  sourcePageId: string | undefined,
): Promise<string | undefined> {
  const own = await fetchAttachmentText(client.attachments, pageId, filename)
  if (own !== undefined || !sourcePageId || sourcePageId === pageId) return own
  try {
    return await fetchAttachmentText(client.attachments, sourcePageId, filename)
  } catch {
    return undefined
  }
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
  // Liens de page → URL classiques : le .md n'a pas de lien propre à Confluence (cf. page-link-url.ts).
  const storageXml = await pageLinksToUrlsVia(client, page.storageXml, page.spaceKey)
  const body = await renderMarkdown(storageXml, {
    fetchAttachment: (filename, sourcePageId) => fetchDrawioText(client, page.id, filename, sourcePageId),
    fetchUserName: (accountId) => client.users.getDisplayName(accountId),
    imagesDir: absImagesDir,
    imgRelPath: imgRelPathFor(localPath, imagesDir),
    baseUrl: client.configuration.baseUrl,
  })
  // Titre de la page en H1 de tête : le publish le relit comme titre (cf. page-title.ts).
  // Sommaires remplis après ajout du H1 (exclu de la liste, comme dans la macro Confluence).
  return withPageEmoji(withPageWidth(refreshToc(withH1(page.title, body)), page.appearance), page.titleEmoji)
}

/** Télécharge les pièces jointes images de la page dans `imagesDir` (ignore celles déjà présentes). */
export async function downloadRemotePageImages(
  client: ConfluenceClient,
  page: ConfluencePage,
  imagesDir?: string,
): Promise<void> {
  if (imagesDir) await downloadPageImages(client, page, path.resolve(PROJECT_ROOT, imagesDir))
}

/**
 * Pièces jointes de la page parmi `names` (noms locaux), téléchargées en mémoire. Une pièce jointe absente ou en
 * échec est omise.
 */
export async function fetchPageMedia(
  client: ConfluenceClient,
  page: ConfluencePage,
  names: Iterable<string>,
): Promise<Map<string, Buffer>> {
  const wanted = new Set(names)
  const media = new Map<string, Buffer>()
  for (const {filename, localFilename} of embeddedAttachments(page.storageXml)) {
    if (!wanted.has(localFilename) || media.has(localFilename)) continue
    const result = await fetchAttachmentBinary(client.attachments, page.id, filename)
    if (isAttachmentDownload(result)) media.set(localFilename, result.data)
  }
  return media
}

/** Écrit la page en .md local (+ images) et renvoie le markdown écrit. */
export async function renderRemotePageToLocal(
  client: ConfluenceClient,
  page: ConfluencePage,
  localPath: string,
  imagesDir?: string,
): Promise<string> {
  const markdown = await renderRemotePageMarkdown(client, page, localPath, imagesDir)
  const absPath = path.resolve(PROJECT_ROOT, localPath)
  warnIfTooLongForGit(absPath)
  writeFile(absPath, markdown)
  await downloadRemotePageImages(client, page, imagesDir)
  return markdown
}
