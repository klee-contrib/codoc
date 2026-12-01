// Sources .drawio écrites par le pull à côté des PNG rendus : relues au publish (macro draw.io republiée)
// et comptées dans l'empreinte du lock (un diagramme modifié seul déclenche le sync).

import path from 'node:path'

import {PROJECT_ROOT} from '../../config/codoc-paths.js'
import {LocalDrawioReader} from '../../services/conversion/markdownToConfluence/diagrams/local-drawio.js'
import {sanitizeAttachmentFilename} from '../../services/conversion/shared/image-attachments.js'
import {fileExists, readFile} from '../../services/files-service.js'
import {hashContent} from '../../services/lock/lock-file.js'

/** Nom local du .drawio voisin d'une image PNG. Ex. `drawioFilenameFor("Archi.png")` → `"Archi.drawio"` */
export function drawioFilenameFor(pngFilename: string): string {
  return sanitizeAttachmentFilename(pngFilename).replace(/\.png$/i, '.drawio')
}

/**
 * Lecteur du .drawio voisin d'une image du dossier d'images.
 * Ex. `localDrawioReader("doc/img")("Archi.png")` → contenu de `doc/img/Archi.drawio`, ou undefined s'il n'existe pas.
 */
export function localDrawioReader(imagesDir: string | undefined): LocalDrawioReader | undefined {
  if (!imagesDir) return undefined
  const absDir = path.resolve(PROJECT_ROOT, imagesDir)
  return (pngFilename) => {
    const filePath = path.join(absDir, drawioFilenameFor(pngFilename))
    return fileExists(filePath) ? readFile(filePath) : undefined
  }
}

/** Cible `.png` d'une image ou d'un lien markdown (`](img/X.png)`) ou d'une balise HTML (`src="img/X.png"`). */
const PNG_REF_RE = /\]\(\s*<?([^\s)>]+\.png)[\s>)]|\bsrc="([^"]+\.png)"/gi

/** Noms (basename) des PNG référencés par le markdown, dans l'ordre, sans doublon. */
function referencedPngs(markdown: string): string[] {
  const hrefs = [...markdown.matchAll(PNG_REF_RE)].map((m) => m[1] ?? m[2])
  return [...new Set(hrefs.map((href) => href.split('/').pop()!))]
}

/** .drawio locaux des images référencées par le markdown. */
function referencedDrawios(markdown: string, imagesDir: string | undefined): Array<{png: string; content: string}> {
  const read = localDrawioReader(imagesDir)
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
export function hashDocSource(markdown: string, imagesDir: string | undefined): string {
  const diagrams = referencedDrawios(markdown, imagesDir).map(({png, content}) => `${png}\n${content}`)
  return hashContent(diagrams.length ? [markdown, ...diagrams].join('\0') : markdown)
}

/** État local d'une doc à mémoriser dans le lock après un publish / pull / sync. */
export interface DocSourceMarks {
  sourceHash: string
  /** Empreinte de chaque .drawio local (nom de fichier → hash), base du merge des diagrammes. Toujours présent
   * (éventuellement undefined) pour écraser la valeur d'une entrée de lock précédente lors d'un spread. */
  drawioHashes: Record<string, string> | undefined
}

/** Ex. `docSourceMarks(md, "doc/img")` → `{sourceHash: "…", drawioHashes: {"Archi.drawio": "…"}}` */
export function docSourceMarks(markdown: string, imagesDir: string | undefined): DocSourceMarks {
  const diagrams = referencedDrawios(markdown, imagesDir)
  return {
    sourceHash: hashDocSource(markdown, imagesDir),
    drawioHashes: diagrams.length
      ? Object.fromEntries(diagrams.map(({png, content}) => [drawioFilenameFor(png), hashContent(content)]))
      : undefined,
  }
}
