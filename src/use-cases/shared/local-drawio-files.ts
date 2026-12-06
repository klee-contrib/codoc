// Sources .drawio écrites par le pull à côté des PNG rendus : relues au publish (macro draw.io republiée)
// et comptées dans l'empreinte du lock (un diagramme modifié seul déclenche le sync).

import path from 'node:path'

import {PROJECT_ROOT} from '../../config/codoc-paths.js'
import {LocalDrawioReader} from '../../services/conversion/markdownToConfluence/diagrams/local-drawio.js'
import {sanitizeAttachmentFilename} from '../../services/conversion/shared/image-attachments.js'
import fs from 'node:fs'

import {fileExists, readFile} from '../../services/files-service.js'
import {hashBinary, hashContent} from '../../services/lock/lock-file.js'
import {localFilesByName, localRefs} from '../sync/attachment-upload.js'

/** Nom local du .drawio voisin d'une image PNG. Ex. `drawioFilenameFor("Archi.png")` → `"Archi.drawio"` */
export function drawioFilenameFor(pngFilename: string): string {
  return sanitizeAttachmentFilename(pngFilename).replace(/\.png$/i, '.drawio')
}

/**
 * Lecteur du .drawio voisin d'une image : à côté du PNG pointé par le .md (`source`, ex. sous-dossier miroir d'un
 * pull de dossier), sinon dans le dossier d'images.
 * Ex. `localDrawioReader("doc/img")("Archi.png")` → contenu de `doc/img/Archi.drawio`, ou undefined s'il n'existe pas.
 */
export function localDrawioReader(
  imagesDir: string | undefined,
  source?: {markdown: string; sourceFile: string},
): LocalDrawioReader | undefined {
  const pngs = source ? localFilesByName(source.markdown, source.sourceFile) : undefined
  if (!imagesDir && !pngs) return undefined
  const absDir = imagesDir ? path.resolve(PROJECT_ROOT, imagesDir) : undefined
  return (pngFilename) => {
    const pngPath = pngs?.get(pngFilename) ?? pngs?.get(sanitizeAttachmentFilename(pngFilename))
    const dir = pngPath ? path.dirname(pngPath) : absDir
    if (!dir) return undefined
    const filePath = path.join(dir, drawioFilenameFor(pngFilename))
    return fileExists(filePath) ? readFile(filePath) : undefined
  }
}

/** Cible `.png` d'une image ou d'un lien markdown (`](img/X.png)`) ou d'une balise HTML (`src="img/X.png"`). */
const PNG_REF_RE = /\]\(\s*(?:<([^>]+\.png)>|([^\s)<>]+\.png)[\s)])|\bsrc="([^"]+\.png)"/gi

/** Noms (basename) des PNG référencés par le markdown, dans l'ordre, sans doublon. */
function referencedPngs(markdown: string): string[] {
  const hrefs = [...markdown.matchAll(PNG_REF_RE)].map((m) => m[1] ?? m[2] ?? m[3])
  return [...new Set(hrefs.map((href) => href.split('/').pop()!))]
}

/** .drawio locaux des images référencées par le markdown. */
function referencedDrawios(
  markdown: string,
  imagesDir: string | undefined,
  sourceFile?: string,
): Array<{png: string; content: string}> {
  const read = localDrawioReader(imagesDir, sourceFile ? {markdown, sourceFile} : undefined)
  if (!read) return []
  return referencedPngs(markdown).flatMap((png) => {
    const content = read(png)
    return content === undefined ? [] : [{png, content}]
  })
}

/**
 * Empreinte d'une doc locale pour le lock : le .md, plus le .drawio local de chaque image qu'il référence.
 * Sans .drawio, identique à `hashContent(markdown)` (locks existants inchangés).
 */
export function hashDocSource(markdown: string, imagesDir: string | undefined, sourceFile: string): string {
  const diagrams = referencedDrawios(markdown, imagesDir, sourceFile).map(({png, content}) => `${png}\n${content}`)
  return hashContent(diagrams.length ? [markdown, ...diagrams].join('\0') : markdown)
}

/**
 * Pièces jointes locales référencées par le markdown, hors diagrammes draw.io (.drawio et PNG voisin, suivis par
 * `drawioHashes`) : nom local → chemin absolu. Résolues depuis le .md (`sourceFile`), sinon dans `imagesDir`.
 * Ex. `referencedMedia("![](img/photo.jpg)", "doc/img")` → `Map{"photo.jpg" => "<racine>/doc/img/photo.jpg"}`
 */
export function referencedMedia(
  markdown: string,
  imagesDir: string | undefined,
  sourceFile?: string,
): Map<string, string> {
  const byName = sourceFile ? localFilesByName(markdown, sourceFile) : new Map<string, string>()
  const absDir = imagesDir ? path.resolve(PROJECT_ROOT, imagesDir) : undefined
  const media = new Map<string, string>()
  for (const ref of localRefs(markdown)) {
    const name = ref.split('/').pop()!
    if (media.has(name) || /\.drawio$/i.test(name)) continue
    const candidate = byName.get(name) ?? (absDir ? path.join(absDir, name) : undefined)
    if (!candidate || !fileExists(candidate) || !fs.statSync(candidate).isFile()) continue
    if (/\.png$/i.test(name) && fileExists(path.join(path.dirname(candidate), drawioFilenameFor(name)))) continue
    media.set(name, candidate)
  }
  return media
}

/** Empreintes des médias locaux référencés (nom → hash), undefined s'il n'y en a pas. */
export function mediaHashesOf(
  markdown: string,
  imagesDir: string | undefined,
  sourceFile?: string,
): Record<string, string> | undefined {
  const media = referencedMedia(markdown, imagesDir, sourceFile)
  if (!media.size) return undefined
  return Object.fromEntries([...media].map(([name, file]) => [name, hashBinary(fs.readFileSync(file))]))
}

/** État local d'une doc à mémoriser dans le lock après un publish / pull / sync. */
export interface DocSourceMarks {
  sourceHash: string
  /** Empreinte de chaque .drawio local (nom de fichier → hash), base du merge des diagrammes. Toujours présent
   * (éventuellement undefined) pour écraser la valeur d'une entrée de lock précédente lors d'un spread. */
  drawioHashes: Record<string, string> | undefined
  /** Empreinte de chaque autre média local référencé (cf. `referencedMedia`), base du merge des médias. */
  mediaHashes: Record<string, string> | undefined
}

/**
 * `sourceFile` (convention du lock) obligatoire : sans lui, les images relatives au .md sont ignorées et l'empreinte
 * diffère d'un appel à l'autre (faux changements locaux).
 * Ex. `docSourceMarks(md, "doc/img", "doc/a.md")` → `{sourceHash: "…", drawioHashes: {"Archi.drawio": "…"}}`
 */
export function docSourceMarks(markdown: string, imagesDir: string | undefined, sourceFile: string): DocSourceMarks {
  const diagrams = referencedDrawios(markdown, imagesDir, sourceFile)
  return {
    sourceHash: hashDocSource(markdown, imagesDir, sourceFile),
    drawioHashes: diagrams.length
      ? Object.fromEntries(diagrams.map(({png, content}) => [drawioFilenameFor(png), hashContent(content)]))
      : undefined,
    mediaHashes: mediaHashesOf(markdown, imagesDir, sourceFile),
  }
}
