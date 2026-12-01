// Upload des pièces jointes d'une page Confluence (images disque + drawio en mémoire). Mutualisé sync/publish.

import {readFile} from 'node:fs/promises'
import path from 'node:path'

import {ConfluenceClient} from '../../clients/confluence/confluence-client.js'
import {PROJECT_ROOT} from '../../config/codoc-paths.js'
import {uploadAttachmentBuffer} from '../../services/confluence/attachments.js'
import {decodeAttachmentFilename, sanitizeAttachmentFilename} from '../../services/conversion/shared/image-attachments.js'
import {log} from '../../services/log/logger.js'
import {fileExists} from '../../services/files-service.js'

/** `<ri:attachment>` d'une autre page (contient un `<ri:page>`/`<ri:blog-post>`) : la pièce jointe n'est pas à téléverser ici. */
const OTHER_PAGE_ATTACHMENT_RE = /<ri:attachment\b[^>]*(?<!\/)>\s*<ri:(?:page|blog-post)\b[\s\S]*?<\/ri:attachment>/g

/** Filenames `<ri:filename="…"/>` (décodés) des pièces jointes de la page, dans un XML Confluence Storage Format. */
function extractAttachmentFilenames(xml: string): string[] {
  const ownXml = xml.replace(OTHER_PAGE_ATTACHMENT_RE, '')
  return [...new Set([...ownXml.matchAll(/ri:filename="([^"]+)"/g)].map((m) => decodeAttachmentFilename(m[1])))]
}

/** Upload chaque image référencée dans `xml` depuis `<imagesDir>/` ; warn si le fichier local est absent. */
async function uploadImagesFromXml(
  client: ConfluenceClient,
  pageId: string,
  xml: string,
  imagesDir: string,
): Promise<void> {
  const absDir = path.resolve(PROJECT_ROOT, imagesDir)
  for (const filename of extractAttachmentFilenames(xml)) {
    // Fichier local sous le nom assaini du pull, téléversé sous le nom d'origine référencé par la page.
    const filePath = path.join(absDir, sanitizeAttachmentFilename(filename))
    if (fileExists(filePath)) {
      await uploadAttachmentBuffer(client.attachments, pageId, filename, await readFile(filePath))
      log.success4(`[CREATED] Pièce jointe : ${filename}`)
    } else {
      log.warning4(`Image introuvable : ${filePath}`)
    }
  }
}

/** Téléverse en une passe les images du XML (si imagesDir) et les diagrammes en mémoire (attachments). */
export async function uploadPageAttachments(
  client: ConfluenceClient,
  pageId: string,
  xml: string,
  imagesDir: string | undefined,
  attachments: Array<{filename: string; content: string}>,
): Promise<void> {
  if (imagesDir) await uploadImagesFromXml(client, pageId, xml, imagesDir)
  for (const {filename, content} of attachments) {
    await client.attachments.upload(pageId, filename, new Blob([content]))
    log.success4(`[CREATED] Pièce jointe : ${filename}`)
  }
}
