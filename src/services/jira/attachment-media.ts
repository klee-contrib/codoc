/**
 * Pièces jointes Jira : filtrage des fichiers sensibles et réduction des images avant écriture dans le dépôt.
 */
import path from 'node:path'

import type {ImageCompression} from '../../types/codoc-types.js'

/** Réduit une image ; `undefined` : à garder telle quelle (format non pris en charge, animée, ou pas plus légère). */
export type ImageCompressor = (input: Uint8Array, opts: ImageCompression) => Promise<Uint8Array | undefined>

/** Extensions de clés, certificats, coffres et configurations à secrets : jamais téléchargées. */
const SENSITIVE_EXTENSIONS = new Set([
  '.keystore', '.jks', '.bks', '.p12', '.pfx', '.pem', '.key', '.ppk', '.kdbx', '.ovpn', '.env',
])
/** Noms de fichiers sensibles, quelle que soit l'extension. */
const SENSITIVE_NAMES = new Set([
  '.env', 'id_rsa', 'id_dsa', 'id_ecdsa', 'id_ed25519', 'credentials', '.netrc', '.npmrc', '.pgpass', '.htpasswd',
])

/** Images que la réduction sait convertir en WebP (GIF et SVG exclus : animation, vectoriel). */
const COMPRESSIBLE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.bmp', '.tif', '.tiff', '.webp'])

/** Ex. `release.keystore`, `.env.prod`, `id_rsa` → true ; `capture.png` → false */
export function isSensitiveAttachment(filename: string): boolean {
  const name = filename.trim().toLowerCase()
  if (SENSITIVE_NAMES.has(name) || name.startsWith('.env.')) return true
  return SENSITIVE_EXTENSIONS.has(path.posix.extname(name))
}

/** Ex. `capture.PNG` → true ; `anim.gif`, `schema.svg`, `log.txt` → false */
export function isCompressibleImage(filename: string): boolean {
  return COMPRESSIBLE_EXTENSIONS.has(path.posix.extname(filename).toLowerCase())
}

/**
 * Marque du lock d'une pièce jointe : son id, suffixé des réglages de réduction s'il y en a.
 * Un changement de réglages invalide donc les fichiers déjà réduits. Ex. `10002@webp-w1920-q80`
 */
export function attachmentStamp(id: string, images?: ImageCompression): string {
  return images ? `${id}@webp-w${images.maxWidth}-q${images.quality}` : id
}

/** `capture.png` → `capture.webp` */
export function webpName(filename: string): string {
  const ext = path.posix.extname(filename)
  return `${filename.slice(0, filename.length - ext.length)}.webp`
}

/**
 * Réducteur fondé sur `sharp` (dépendance optionnelle) ; `undefined` s'il n'est pas installé
 * ou ne se charge pas sur cette plateforme.
 */
export async function loadImageCompressor(): Promise<ImageCompressor | undefined> {
  const sharp = await import('sharp').then(
    (m) => m.default,
    () => undefined,
  )
  if (!sharp) return undefined
  return async (input, {maxWidth, quality}) => {
    try {
      const meta = await sharp(input).metadata()
      if ((meta.pages ?? 1) > 1) return undefined // image animée : la conversion n'en garderait qu'une trame
      const out = await sharp(input)
        .rotate() // applique l'orientation EXIF avant de la perdre
        .resize({width: maxWidth, withoutEnlargement: true})
        .webp({quality})
        .toBuffer()
      return out.length < input.length ? new Uint8Array(out) : undefined
    } catch {
      return undefined // image illisible ou format inattendu : on garde l'original
    }
  }
}
