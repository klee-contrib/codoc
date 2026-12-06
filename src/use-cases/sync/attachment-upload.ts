// Upload des pièces jointes d'une page Confluence (images disque + drawio en mémoire). Mutualisé sync/publish.

import {readFile} from 'node:fs/promises'
import path from 'node:path'

import {ConfluenceClient} from '../../clients/confluence/confluence-client.js'
import {PROJECT_ROOT} from '../../config/codoc-paths.js'
import {uploadAttachmentBuffer} from '../../services/confluence/attachments.js'
import {
  decodeAttachmentFilename,
  localAttachmentNames,
} from '../../services/conversion/shared/image-attachments.js'
import {decodeHtmlEntities} from '../../services/conversion/shared/xml-escaping.js'
import {log} from '../../services/log/logger.js'
import {fileExists} from '../../services/files-service.js'

/** `<ri:attachment>` d'une autre page (contient un `<ri:page>`/`<ri:blog-post>`) : la pièce jointe n'est pas à téléverser ici. */
const OTHER_PAGE_ATTACHMENT_RE = /<ri:attachment\b[^>]*(?<!\/)>\s*<ri:(?:page|blog-post)\b[\s\S]*?<\/ri:attachment>/g

/** Filenames `<ri:filename="…"/>` (décodés) des pièces jointes de la page, dans un XML Confluence Storage Format. */
function extractAttachmentFilenames(xml: string): string[] {
  const ownXml = xml.replace(OTHER_PAGE_ATTACHMENT_RE, '')
  return [...new Set([...ownXml.matchAll(/ri:filename="([^"]+)"/g)].map((m) => decodeAttachmentFilename(m[1])))]
}

/** Cible locale (`src="…"`, `href="…"`, `](…)`) : ni URL, ni ancre, ni chemin absolu, ni autre .md. */
// Attribut HTML : espaces permis (dossiers tirés au titre Confluence) ; markdown : `](chemin)` ou `](<chemin>)`.
const LOCAL_REF_RE = /(?:\b(?:src|href)="|\]\(<?)(?![a-z][\w+.-]*:|[#/])((?<=")[^"]+|(?<=<)[^>]+|[^)\s]+)/gi

// Nom de pièce jointe (tel que le rendu le dérive : dernier segment du chemin) → fichier local, relatif au .md.
// Ex. `localFilesByName("<img src=\"../img/a/x.png\">", "doc/f/p.md")` → `Map{"x.png" => "<racine>/doc/img/a/x.png"}`
export function localFilesByName(markdown: string, sourceFile: string): Map<string, string> {
  return new Map([...localFilesWithName(markdown, sourceFile)].map(([name, [first]]) => [name, first]))
}

/** Nom de pièce jointe → fichiers locaux distincts qui le portent (le premier référencé d'abord). */
function localFilesWithName(markdown: string, sourceFile: string): Map<string, string[]> {
  const mdDir = path.dirname(path.resolve(PROJECT_ROOT, sourceFile))
  const files = new Map<string, string[]>()
  for (const ref of localRefs(markdown)) {
    const name = ref.split('/').pop()!
    const decoded = safeDecodeUri(ref)
    const filePath = [ref, decoded].map((r) => path.resolve(mdDir, r)).find((p) => fileExists(p))
    if (!filePath) continue
    const same = files.get(name) ?? []
    if (!same.includes(filePath)) files.set(name, [...same, filePath])
  }
  return files
}

/**
 * Fichiers locaux distincts qui partagent un nom : les pièces jointes Confluence sont à plat par page, seul le
 * premier référencé est publié (les autres liens pointeraient sur lui).
 * Ex. `attachmentNameCollisions("![](a/x.png) ![](b/x.png)", "doc/p.md")` → `[["x.png", ["<racine>/doc/a/x.png", "<racine>/doc/b/x.png"]]]`
 */
export function attachmentNameCollisions(markdown: string, sourceFile: string): Array<[string, string[]]> {
  return [...localFilesWithName(markdown, sourceFile)].filter(([, paths]) => paths.length > 1)
}

/** Cibles locales (hors .md) référencées par le markdown, dans l'ordre. Ex. `localRefs("![](img/a.png)")` → `["img/a.png"]` */
export function localRefs(markdown: string): string[] {
  return [...markdown.matchAll(LOCAL_REF_RE)]
    .map(([, raw]) => decodeHtmlEntities(raw))
    .filter((ref) => !/\.md(?:#|$)/i.test(ref))
}

function safeDecodeUri(s: string): string {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

/**
 * Upload chaque image référencée dans `xml` : fichier pointé par le .md (relatif à lui), sinon `<imagesDir>/<nom>` ;
 * warn si introuvable.
 */
async function uploadImagesFromXml(
  client: ConfluenceClient,
  pageId: string,
  xml: string,
  imagesDir: string | undefined,
  source: {markdown: string; sourceFile: string} | undefined,
): Promise<void> {
  const filenames = extractAttachmentFilenames(xml)
  if (!filenames.length) return
  const byName = source ? localFilesByName(source.markdown, source.sourceFile) : new Map<string, string>()
  for (const [name, paths] of source ? attachmentNameCollisions(source.markdown, source.sourceFile) : []) {
    const rel = paths.map((p) => path.relative(PROJECT_ROOT, p))
    log.warning4(`Pièce jointe « ${name} » : ${rel.join(', ')} portent le même nom ; seul ${rel[0]} est publié (renomme les autres).`)
  }
  for (const filename of filenames) {
    // Fichier local sous le nom assaini du pull, téléversé sous le nom d'origine référencé par la page.
    // Media card : nom local suffixé `.png` au pull ; nom tronqué selon la limite actuelle ou l'ancienne.
    const localNames = localAttachmentNames(filename)
    const inImagesDir = imagesDir ? localNames.map((n) => path.resolve(PROJECT_ROOT, imagesDir, n)) : []
    const fallback = inImagesDir.find((p) => fileExists(p)) ?? inImagesDir[0]
    const filePath = [filename, ...localNames].map((n) => byName.get(n)).find(Boolean) ?? fallback
    if (filePath && fileExists(filePath)) {
      await uploadAttachmentBuffer(client.attachments, pageId, filename, await readFile(filePath))
      log.success4(`[CREATED] Pièce jointe : ${filename}`)
    } else {
      log.warning4(`Image introuvable : ${filePath ?? filename}`)
    }
  }
}

/** Type MIME des diagrammes draw.io (celui que pose l'app draw.io : sans lui, elle ne reconnaît pas le fichier). */
const DRAWIO_MIME = 'application/vnd.jgraph.mxfile'

/**
 * Téléverse en une passe les images du XML et les diagrammes en mémoire (attachments).
 * Retourne la version de chaque diagramme téléversé (nom → version), à reporter dans sa macro draw.io.
 */
export async function uploadPageAttachments(
  client: ConfluenceClient,
  pageId: string,
  xml: string,
  imagesDir: string | undefined,
  attachments: Array<{filename: string; content: string}>,
  source?: {markdown: string; sourceFile: string},
): Promise<Map<string, number>> {
  await uploadImagesFromXml(client, pageId, xml, imagesDir, source)
  const versions = new Map<string, number>()
  for (const {filename, content} of attachments) {
    const version = await client.attachments.upload(pageId, filename, new Blob([content], {type: DRAWIO_MIME}))
    if (version !== undefined) versions.set(filename, version)
    log.success4(`[CREATED] Pièce jointe : ${filename}`)
  }
  return versions
}
