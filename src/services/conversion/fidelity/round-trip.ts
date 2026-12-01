// Aller-retour simulé d'une page Confluence : pull (Storage → .md) puis publish (.md → Storage), sans réseau.
// Mesure ce qu'une page née dans Confluence perd en passant par le markdown (cf. `codoc audit-conversion`).

import path from 'path'

import {DrawioConfig, JiraLinkConfig} from '../../../types/codoc-types.js'
import {confluenceStorageToMarkdown} from '../confluenceToMarkdown/index.js'
import {drawioPngFilenames, simulateDrawioBlocksAsImages} from '../confluenceToMarkdown/diagrams/drawio-diagrams.js'
import {ConfluencePageOptions, renderConfluencePage} from '../markdownToConfluence/index.js'
import {restoreInlineCommentMarkers} from '../shared/inline-comments.js'
import {compareStorage, FidelityReport, hasCodocBanner} from './fidelity.js'

export interface RoundTripOptions {
  /** Chemin (relatif au projet) du .md qu'écrirait le pull. */
  sourceFile: string
  /** Dossier d'images vu depuis le .md ; absent = pas de dossier d'images (draw.io conservé tel quel au pull). */
  imgRelPath?: string
  /** Domaine Confluence (liens Jira). */
  baseUrl?: string
  drawio: DrawioConfig
  jira?: JiraLinkConfig
  gitlab?: {baseUrl?: string; branch?: string}
  /** Sommaire (toc) ajouté au publish (défaut : true, comme `codoc.yaml`). */
  generateSummary?: boolean
  resolveMdLink?: ConfluencePageOptions['resolveMdLink']
}

export interface RoundTripAudit extends FidelityReport {
  /** Markdown produit par le pull. */
  markdown: string
  /** Storage Format qu'enverrait le publish de ce markdown. */
  republished: string
  /** true si re-tirer la page republiée redonne exactement le même markdown (conversion stable). */
  markdownStable: boolean
  /** Si instable : première ligne qui diffère entre le .md tiré et le .md re-tiré après publish. */
  markdownDrift?: {line: number; pulled: string; repulled: string}
  /** true si le publish ajouterait le bandeau « Généré le … » (absent de la page d'origine). */
  bannerAdded: boolean
}

function pullMarkdown(storageXml: string, opts: RoundTripOptions): string {
  // Sans dossier d'images, le vrai pull ne convertit pas les draw.io (préservés) : même comportement ici.
  const xml = opts.imgRelPath === undefined ? storageXml : simulateDrawioBlocksAsImages(storageXml, opts.imgRelPath)
  return confluenceStorageToMarkdown(xml, opts.imgRelPath, opts.baseUrl)
}

// Ex. `firstLineDiff("a\nb", "a\nc")` → `{line: 2, pulled: "b", repulled: "c"}`
function firstLineDiff(a: string, b: string): RoundTripAudit['markdownDrift'] {
  const la = a.split('\n')
  const lb = b.split('\n')
  let i = 0
  while (i < la.length && i < lb.length && la[i] === lb[i]) i++
  return {line: i + 1, pulled: la[i] ?? '', repulled: lb[i] ?? ''}
}

/** Page Confluence → .md (pull) → Storage (publish), puis comparaison avec l'original. */
export function auditStorageRoundTrip(storageXml: string, opts: RoundTripOptions): RoundTripAudit {
  const markdown = pullMarkdown(storageXml, opts)
  const drawioPngs = new Set(opts.imgRelPath === undefined ? [] : drawioPngFilenames(storageXml))
  const {xml: rendered} = renderConfluencePage(markdown, {
    diagramBaseName: path.posix.basename(opts.sourceFile, '.md'),
    drawio: opts.drawio,
    sourceFile: opts.sourceFile,
    jira: opts.jira,
    gitlab: opts.gitlab,
    generatedAt: 'audit',
    generateSummary: opts.generateSummary ?? true,
    resolveMdLink: opts.resolveMdLink,
    imgRelPath: opts.imgRelPath,
    // Le vrai pull écrit un .drawio à côté de chaque PNG de diagramme : le publish republie la macro.
    readLocalDrawio: (png) => (drawioPngs.has(png) ? '' : undefined),
  })
  // Comme le publish : marqueurs de commentaires inline repris de la page actuelle (ici l'originale).
  const republished = restoreInlineCommentMarkers(rendered, storageXml).xml
  const repulled = pullMarkdown(republished, opts)
  return {
    ...compareStorage(storageXml, republished),
    markdown,
    republished,
    markdownStable: repulled === markdown,
    markdownDrift: repulled === markdown ? undefined : firstLineDiff(markdown, repulled),
    bannerAdded: !hasCodocBanner(storageXml),
  }
}
