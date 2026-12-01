import {DrawioConfig} from '../../../../types/codoc-types.js'
import {decodeAttachmentFilename} from '../../shared/image-attachments.js'
import {buildDrawioMacro, DrawioAttachment} from './mermaid-diagrams.js'

/** Contenu du .drawio local voisin d'une image PNG (nom de pièce jointe), ou undefined s'il n'y en a pas. */
export type LocalDrawioReader = (pngFilename: string) => string | undefined

// Image PNG de la page, seule dans son paragraphe (groupes 1 et 3) ou au fil du texte. Les images d'une
// autre page (`<ri:attachment>` contenant un `<ri:page>`) ne sont pas auto-fermantes : jamais reconnues.
const LOCAL_PNG_IMAGE_RE =
  /(<p>\s*)?<ac:image\b[^>]*>\s*<ri:attachment ri:filename="([^"]+\.png)"\s*\/>\s*<\/ac:image>(\s*<\/p>)?/gi

/**
 * Image PNG accompagnée d'un .drawio local (rendu d'un diagramme draw.io tiré par le pull) → macro draw.io
 * + pièce jointe .drawio : le publish republie le diagramme, pas son rendu figé.
 * Ex. `<p><ac:image><ri:attachment ri:filename="Archi.png" /></ac:image></p>` (avec `img/Archi.drawio`)
 * → macro draw.io `Archi.drawio` + pièce jointe `{filename: "Archi.drawio", content}`
 */
export function restoreLocalDrawioDiagrams(
  xml: string,
  readLocalDrawio: LocalDrawioReader,
  cfg: DrawioConfig,
): {xml: string; attachments: DrawioAttachment[]} {
  const attachments: DrawioAttachment[] = []
  const restored = xml.replace(
    LOCAL_PNG_IMAGE_RE,
    (full, open: string | undefined, rawName: string, close: string | undefined) => {
      const png = decodeAttachmentFilename(rawName)
      const content = readLocalDrawio(png)
      if (content === undefined) return full
      const filename = png.replace(/\.png$/i, '.drawio')
      if (!attachments.some((a) => a.filename === filename)) attachments.push({filename, content})
      const macro = buildDrawioMacro(filename, cfg)
      // Seule dans son paragraphe : la macro (bloc) remplace le paragraphe entier, comme dans la page d'origine.
      return open && close ? macro : `${open ?? ''}${macro}${close ?? ''}`
    },
  )
  return {xml: restored, attachments}
}
