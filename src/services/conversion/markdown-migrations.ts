// Migrations md → md du format écrit par `pull` : une entrée par version de codoc qui change le générateur.
// Chaque migration ramène un .md de l'ancienne forme à la nouvelle, comme l'écrirait un nouveau pull, et doit être
// idempotente (sans effet sur un .md déjà migré). Les blocs de code (``` / ~~~) ne sont jamais touchés.
// Ajouter une migration : une entrée `{since, migrate}` ci-dessous et un test « ancienne sortie → nouvelle sortie ».

import {compareVersions} from '../../config/codoc-version.js'
import {isDefaultImageAlt} from './shared/image-attachments.js'
import {hasFlattenedSwagger} from './shared/openapi-extension.js'
import {preserveRichContentAsSentinel} from './shared/preserved-macros.js'
import {compactTables} from './shared/table-compact.js'
import {unescapeAttr} from './shared/xml-escaping.js'

export interface MarkdownMigration {
  /** Version de codoc qui introduit le nouveau format. */
  since: string
  migrate: (markdown: string) => string
}

/**
 * 0.5.0 - forme compacte : tableaux `data-widths` / `data-bg` sans `<tbody>` seul, statut sans `style`,
 * `alt` d'image omis quand il vaut le nom du fichier local.
 * Ex. `<span data-confluence-status="Green" style="background:#e3fcef">OK</span>` → `<span data-confluence-status="Green">OK</span>`
 */
function compactComponents(markdown: string): string {
  // `<tbody>` / `</tbody>` seuls sur leur ligne : marqués pour que leur ligne disparaisse avec eux.
  const tables = compactTables(
    markdown.replace(/^([ \t>]*)<tbody>[ \t]*$/gm, '$1<tbody>').replace(/^([ \t>]*)<\/tbody>[ \t]*$/gm, '$1</tbody>'),
  )
    .replace(/^[ \t>]*[ \t]*\n/gm, '')
    .replace(//g, '')
    .replace(/(<span data-confluence-status="[^"]*")\s+style="[^"]*"/g, '$1')
  // Alt par défaut retiré hors tableaux HTML seulement : dans une cellule, le pull garde le HTML de l'image tel quel.
  let depth = 0
  return tables
    .split(/(<\/?table\b[^>]*>)/i)
    .map((part) => {
      if (/^<table\b/i.test(part)) depth++
      else if (/^<\/table/i.test(part)) depth = Math.max(0, depth - 1)
      else if (!depth) {
        return part.replace(/(<img\b[^>]*?\ssrc="([^"]*)"[^>]*?)\salt="([^"]*)"/g, (tag, start: string, src: string, alt: string) =>
          isDefaultImageAlt(src, alt) ? start : tag,
        )
      }
      return part
    })
    .join('')
}

// Ancien nom local d'une media card (URL CDN tronquée) dans un chemin : `…/cdn_allowAnimated=…&coll-1a2b3c4d.png`.
// Groupes : 1 = hash du nom d'origine, 2 = `.png` éventuel.
const LEGACY_MEDIA_CARD_NAME = /^cdn_.*-([0-9a-f]{8})(\.png)?$/
const LEGACY_MEDIA_CARD_REF = /(?<=[/"(<])cdn_[^"'()<>/\n]*?-([0-9a-f]{8})(\.png)?(?=["')>\s]|$)/gm

/** Nouveau nom local d'une media card tirée sous son ancien nom, undefined sinon.
 * Ex. `shortMediaCardName("cdn_allowAnimated=true&coll-1a2b3c4d.png")` → `"media-1a2b3c4d.png"` */
export function shortMediaCardName(localFilename: string): string | undefined {
  const m = LEGACY_MEDIA_CARD_NAME.exec(localFilename)
  return m ? `media-${m[1]}${m[2] ?? ''}` : undefined
}

/**
 * 0.5.0 - media card (pièce jointe nommée par une URL CDN `cdn?…`) : nom local `media-<hash>.png` au lieu de l'URL
 * tronquée `cdn_…-<hash>.png` (même hash, celui du nom d'origine). Les fichiers sont renommés par `codoc migrate`.
 * Ex. `<img src="img/cdn_allowAnimated=true&amp;coll-1a2b3c4d.png" alt="cdn?…">` → `<img src="img/media-1a2b3c4d.png" alt="cdn?…">`
 */
function shortenMediaCardNames(markdown: string): string {
  return markdown.replace(LEGACY_MEDIA_CARD_REF, (_, hash: string, png?: string) => `media-${hash}${png ?? ''}`)
}

// Macro préservée écrite en XML échappé par un ancien pull (cellules de tableau HTML). Même motif qu'au publish.
const LEGACY_PRESERVED_MACRO = /<div[^>]*data-confluence-macro-preserved[^>]*>([\s\S]*?)<\/div>/gi
// Macro préservée encodée en base64 (forme écrite partout par le pull depuis 0.5.0).
const PRESERVED_MACRO = /<div[^>]*\sdata-confluence-macro="([^"]*)"[^>]*>\s*<\/div>/gi

/**
 * 0.5.0 - macro préservée dans une cellule de tableau : encodée en base64 comme ailleurs, au lieu du XML échappé.
 * Le XML porté est inchangé (blancs déjà réduits par l'ancien pull : non restaurables hors ligne).
 * Ex. `<div data-confluence-macro-preserved="1">&lt;ac:x/&gt;</div>` → `<div data-confluence-macro="PGFjOngvPg=="></div>`
 */
function encodePreservedMacros(markdown: string): string {
  return markdown.replace(LEGACY_PRESERVED_MACRO, (_, escaped: string) => preserveRichContentAsSentinel(unescapeAttr(escaped)))
}

export const MARKDOWN_MIGRATIONS: readonly MarkdownMigration[] = [
  {since: '0.5.0', migrate: (markdown) => shortenMediaCardNames(compactComponents(encodePreservedMacros(markdown)))},
]

/**
 * Nombre de swaggers du .md (hors blocs de code) préservés avec une définition aplatie par un pull codoc < 0.5.0.
 * Aucune migration hors ligne ne la restaure : seul un nouveau pull de la page la récupère, et la publier telle
 * quelle casserait le swagger dans Confluence.
 */
export function flattenedSwaggerCount(markdown: string): number {
  const text = markdown.replace(/\r\n/g, '\n').replace(FENCE_RE, '')
  const xmls = [
    ...[...text.matchAll(PRESERVED_MACRO)].map((m) => Buffer.from(m[1], 'base64').toString('utf8')),
    ...[...text.matchAll(LEGACY_PRESERVED_MACRO)].map((m) => unescapeAttr(m[1])),
  ]
  return xmls.filter((xml) => hasFlattenedSwagger(xml)).length
}

/** Migrations à appliquer à un .md généré par `fromVersion` (toutes si inconnue). */
export function pendingMigrations(fromVersion: string | undefined): MarkdownMigration[] {
  return MARKDOWN_MIGRATIONS.filter((m) => !fromVersion || compareVersions(m.since, fromVersion) > 0)
}

// Bloc de code clôturé, préfixe de citation/panneau compris (`> ````) : la clôture reprend le même préfixe.
const FENCE_RE = /^([ \t>]*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?\n\1\2[ \t]*$/gm

/**
 * Applique les migrations au markdown, hors blocs de code. Fins de ligne CRLF/LF indifférentes (sortie en LF).
 * Ex. `migrateMarkdown('<img src="img/a.png" alt="a.png">', pendingMigrations("0.4.1"))` → `'<img src="img/a.png">'`
 */
export function migrateMarkdown(markdown: string, migrations: readonly MarkdownMigration[]): string {
  if (!migrations.length) return markdown
  const fences: string[] = []
  let text = markdown.replace(/\r\n/g, '\n').replace(FENCE_RE, (m) => `${fences.push(m) - 1}`)
  for (const m of migrations) text = m.migrate(text)
  return text.replace(/(\d+)/g, (_, i: string) => fences[Number(i)])
}
