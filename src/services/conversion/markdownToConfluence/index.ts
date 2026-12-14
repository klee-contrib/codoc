import {marked} from 'marked'

import {JiraLinkConfig} from '../../../types/codoc-types.js'
import {structuredMacro} from '../shared/confluence-macro-builder.js'
import {escapeXml} from '../shared/xml-escaping.js'
import {restoreEmoticons} from '../shared/emoticons.js'
import {renderTokens} from './render/blocks.js'
import {renderWithLayouts} from './render/layouts.js'
import {ConversionOptions, beginConversion, endConversion} from './conversion-state.js'
import {manageEazybiReportsInMarkdown} from './diagrams/eazybi-report.js'
import {manageJiraChartsInMarkdown} from './diagrams/jira-chart.js'
import {DrawioAttachment, manageMermaidsInMarkdownFile} from './diagrams/mermaid-diagrams.js'
import {LocalDrawioReader, restoreLocalDrawioDiagrams} from './diagrams/local-drawio.js'
import {manageExcerptsInMarkdown} from './excerpts.js'
import {buildConfluencePage} from './render/page.js'
import {manageTocsInMarkdown} from './toc.js'
import {stripPageWidth} from '../shared/page-width.js'
import {stripPageEmoji} from '../shared/page-emoji.js'
import {expandTables} from '../shared/table-compact.js'

export type {ConversionOptions} from './conversion-state.js'
export type {DrawioAttachment} from './diagrams/mermaid-diagrams.js'

/** 📅 YYYY-MM-DD → <time datetime="YYYY-MM-DD"/>. */
function restoreSpecialElements(xml: string): string {
  return xml.replace(/📅\s*(\d{4}-\d{2}-\d{2})/g, (_, date: string) => `<time datetime="${date}"/>`)
}

// <span data-confluence-status> → macro status native (post-traitement global, une fois le <span> réassemblé).
function restoreStatusMacros(xml: string): string {
  return xml.replace(
    /<span[^>]*\sdata-confluence-status="([^"]*)"[^>]*>([\s\S]*?)<\/span>/gi,
    (_, colour: string, inner: string) => {
      // `inner` est déjà du HTML : n'échappe que les `&` nus, les entités (`&amp;`, `&eacute;`) restent telles quelles.
      const title = inner
        .replace(/<[^>]+>/g, '')
        .trim()
        .replace(/&(?![a-z][a-z0-9]*;|#\d+;|#x[0-9a-f]+;)/gi, '&amp;')
      return structuredMacro('status', {
        schemaVersion: true,
        params: [
          ['title', title],
          ['colour', escapeXml(colour)],
        ],
      })
    },
  )
}

function cleanup(xml: string): string {
  return xml
    .replace(/(<!\[CDATA\[[\s\S]*?\]\]>)|[ \t]+\n/g, (_, cdata?: string) => cdata ?? '\n') // espaces de fin de ligne (hors CDATA : code)
    .replace(/\n{3,}/g, '\n\n') // lignes vides multiples
    .replace(/<p>\s*<\/p>/g, '') // paragraphes vides
    .trim()
}

/** Rendu markdown → XML d'un fragment (contenu d'un extrait), sans toucher l'état de conversion en cours. */
function renderFragment(markdown: string): string {
  return cleanup(renderTokens(marked.lexer(markdown, {gfm: true})))
}

export function convertMarkdownToConfluence(markdown: string, options?: ConversionOptions): string {
  beginConversion(options ?? {})
  try {
    const withExcerpts = manageExcerptsInMarkdown(manageTocsInMarkdown(markdown), renderFragment)
    const tokens = marked.lexer(withExcerpts, {gfm: true})
    const body = renderWithLayouts(tokens, renderTokens) ?? renderTokens(tokens)
    return expandTables(restoreEmoticons(restoreSpecialElements(restoreStatusMacros(cleanup(body)))))
  } finally {
    endConversion()
  }
}

export interface ConfluencePageOptions {
  /** Nom de base des pièces jointes .drawio générées (typiquement le nom du fichier sans extension). */
  diagramBaseName: string
  /** Chemin relatif du .md source (réécriture des liens relatifs en URLs GitLab). */
  sourceFile: string
  jira?: JiraLinkConfig
  /** Site Atlassian cible (cf. ConversionOptions.siteUrl). */
  siteUrl?: string
  /** baseUrl + branche résolue par l'appelant (cf. `getDefaultBranch()`). */
  gitlab?: {baseUrl?: string; branch?: string}
  /** Résout un lien .md → URL Confluence publiée (cf. ConversionOptions.resolveMdLink). Fourni par
   * sync ; absent ailleurs (pull/prévisualisation) → repli GitLab inchangé. */
  resolveMdLink?: ConversionOptions['resolveMdLink']
  /** Dossier d'images relatif au .md (cf. ConversionOptions.imgRelPath). */
  imgRelPath?: string
  /** Lit le .drawio local voisin d'une image : s'il existe, le diagramme est republié à la place de l'image. */
  readLocalDrawio?: LocalDrawioReader
}

/** Sens publish : Markdown → page Confluence (Storage Format + pièces jointes). */
export function renderConfluencePage(
  markdown: string,
  options: ConfluencePageOptions,
): {xml: string; attachments: DrawioAttachment[]} {
  const {markdown: withDrawio, attachments} = manageMermaidsInMarkdownFile(
    stripPageWidth(stripPageEmoji(markdown)),
    options.diagramBaseName,
    options.sourceFile,
    options.gitlab,
    options.resolveMdLink,
  )
  const processed = manageJiraChartsInMarkdown(manageEazybiReportsInMarkdown(withDrawio))
  const body = convertMarkdownToConfluence(processed, {
    sourceFile: options.sourceFile,
    jira: options.jira,
    siteUrl: options.siteUrl,
    gitlab: options.gitlab,
    resolveMdLink: options.resolveMdLink,
    imgRelPath: options.imgRelPath,
  })
  const local = options.readLocalDrawio
    ? restoreLocalDrawioDiagrams(body, options.readLocalDrawio)
    : {xml: body, attachments: []}
  return {
    xml: buildConfluencePage(local.xml),
    attachments: [...attachments, ...local.attachments],
  }
}
