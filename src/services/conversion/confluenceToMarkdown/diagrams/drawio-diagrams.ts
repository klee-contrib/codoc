import path from 'path'

import {sanitizeAttachmentFilename} from '../../shared/image-attachments.js'
import {ensureDir, writeBinaryFile} from '../../../files-service.js'
import {log} from '../../../log/logger.js'
import {macroParam, macroRegex} from '../../shared/read-storage-format.js'
import {escapeXml} from '../../shared/xml-escaping.js'
import {unknownMacroSpans} from '../preprocess/preprocess.js'
import {extractGraphModel, renderDrawioToPng} from './drawio-to-image.js'

interface DrawioBlock {
  /** Le fragment XML complet du bloc (macro classique ou extension ADF). */
  full: string
  /** Nom de la pièce jointe .drawio à télécharger. */
  fileName: string
  /** Position de `full` dans le xml d'origine - pour la substitution en une seule passe. */
  start: number
  /** Page qui porte la pièce jointe (`pageId` de la macro) : une autre page quand la page a été copiée. */
  sourcePageId?: string
}

/** Repère les blocs draw.io (macro classique + extension ADF), avec nom de pièce jointe. */
function findDrawioBlocks(xml: string): DrawioBlock[] {
  const out: DrawioBlock[] = []

  for (const m of xml.matchAll(macroRegex('drawio'))) {
    const block = m[0]
    const name = macroParam(block, 'attachment') ?? macroParam(block, 'diagramName')
    if (name) out.push({full: block, fileName: name, start: m.index ?? 0, sourcePageId: macroParam(block, 'pageId')})
  }

  for (const m of xml.matchAll(/<ac:adf-extension>[\s\S]*?<\/ac:adf-extension>/g)) {
    const block = m[0]
    if (!/drawio/i.test(block)) continue
    const name = block.match(/key="diagram-name">([^<]+)<\/ac:adf-parameter>/)?.[1]
    if (name) out.push({full: block, fileName: name.trim(), start: m.index ?? 0})
  }

  // Bloc dans une macro inconnue : laissé tel quel, la macro entière est préservée (cf. preserveUnknownMacros).
  const unknown = unknownMacroSpans(xml)
  const preserved = (b: DrawioBlock) => unknown.some(([s, e]) => b.start >= s && b.start < e)
  // Les deux passes (macro classique / extension ADF) peuvent revenir dans le désordre -
  // trié par position pour permettre la reconstruction en une seule passe ci-dessous.
  return out.filter((b) => !preserved(b)).sort((a, b) => a.start - b.start)
}

/** Nom de pièce jointe draw.io → nom de fichier local stable (même diagramme = même nom au fil des pulls). */
function localFilenameFor(fileName: string, ext: 'png' | 'drawio'): string {
  const withoutExt = fileName.replace(/\.drawio$/i, '')
  return `${sanitizeAttachmentFilename(withoutExt)}.${ext}`
}

const pngFilenameFor = (fileName: string): string => localFilenameFor(fileName, 'png')

/** Noms des PNG qu'un pull génère pour les blocs draw.io du xml (chacun accompagné de son .drawio). */
export function drawioPngFilenames(xml: string): string[] {
  return findDrawioBlocks(xml).map((b) => pngFilenameFor(b.fileName))
}

/** Diagrammes draw.io du xml : nom de la pièce jointe Confluence et nom du .drawio local qu'un pull en écrit. */
export function drawioAttachments(xml: string): Array<{attachment: string; localDrawio: string}> {
  return findDrawioBlocks(xml).map((b) => ({
    attachment: b.fileName,
    localDrawio: localFilenameFor(b.fileName, 'drawio'),
  }))
}

// alt = nom du PNG, comme pour toute image (cf. renderAttachmentTag) : le publish l'envoie en pièce jointe sous ce nom,
// donc un re-pull redonne le même alt.
function imgTag(localFilename: string, imgRelPath: string | undefined): string {
  const href = imgRelPath ? `${imgRelPath}/${localFilename}` : localFilename
  return `<img src="${href}" alt="${escapeXml(localFilename)}">`
}

/**
 * Simulation hors réseau de `convertDrawioBlocksToImages` (audit de conversion) : chaque bloc draw.io
 * devient le `<img>` qu'écrirait un vrai pull, sans télécharger ni rendre le PNG.
 * Ex. `simulateDrawioBlocksAsImages('<ac:structured-macro ac:name="drawio"><ac:parameter ac:name="diagramName">Archi</ac:parameter></ac:structured-macro>', "img")` → `'<img src="img/Archi.png" alt="Archi.png">'`
 */
export function simulateDrawioBlocksAsImages(xml: string, imgRelPath: string | undefined): string {
  const parts: string[] = []
  let last = 0
  for (const {full, fileName, start} of findDrawioBlocks(xml)) {
    parts.push(xml.slice(last, start), imgTag(pngFilenameFor(fileName), imgRelPath))
    last = start + full.length
  }
  parts.push(xml.slice(last))
  return parts.join('')
}

/**
 * Télécharge le contenu texte d'une pièce jointe .drawio par son nom : sur la page tirée, sinon sur `sourcePageId`
 * (page d'origine d'un diagramme copié avec la page, dont la pièce jointe n'a pas suivi).
 */
export type DrawioAttachmentFetcher = (filename: string, sourcePageId?: string) => Promise<string | undefined>

/**
 * Blocs draw.io → image PNG rendue par le vrai moteur draw.io (fidèle, icônes/pochoirs inclus),
 * enregistrée dans `imagesDir` et référencée par un `<img>` classique dans le xml (repris ensuite
 * par le pipeline HTML → Markdown, comme n'importe quelle autre image Confluence). La pièce jointe
 * .drawio est écrite à côté (`Archi.png` + `Archi.drawio`) : c'est elle que le publish republie.
 *
 * Sans `imagesDir` configuré : aucune conversion (mêmes conventions que pour les autres images -
 * pas de dossier, pas de téléchargement local). Les blocs non convertis (échec, pas d'imagesDir)
 * retombent sur `preserveDrawioMacros` (préservés tels quels dans le markdown final).
 */
export async function convertDrawioBlocksToImages(
  xml: string,
  fetchAttachment: DrawioAttachmentFetcher,
  imagesDir: string | undefined,
  imgRelPath: string | undefined,
): Promise<string> {
  const blocks = findDrawioBlocks(xml)
  if (!blocks.length || !imagesDir) return xml

  log.step1(`${blocks.length} diagramme(s) draw.io détecté(s) - conversion en image`)
  ensureDir(imagesDir)

  const parts: string[] = []
  let last = 0
  for (const {full, fileName, start, sourcePageId} of blocks) {
    try {
      const drawioXml = await fetchAttachment(fileName, sourcePageId)
      if (!drawioXml) {
        log.warning3(`"${fileName}" : pièce jointe introuvable - bloc draw.io conservé tel quel`)
        continue
      }
      // Source du diagramme à côté de son rendu : le publish republie le diagramme, pas l'image (cf. local-drawio.ts).
      writeBinaryFile(path.resolve(imagesDir, localFilenameFor(fileName, 'drawio')), Buffer.from(drawioXml, 'utf8'))
      const png = await renderDrawioToPng(extractGraphModel(drawioXml))
      const localFilename = pngFilenameFor(fileName)
      writeBinaryFile(path.resolve(imagesDir, localFilename), png)

      parts.push(xml.slice(last, start), imgTag(localFilename, imgRelPath))
      last = start + full.length
      log.success3(`"${fileName}" → ${localFilename}`)
    } catch (err: any) {
      const why = err?.response?.status ?? err?.message ?? 'erreur'
      log.warning3(`"${fileName}" : téléchargement/rendu impossible (${why}) - bloc conservé`)
    }
  }
  parts.push(xml.slice(last))
  return parts.join('')
}
