// Actions effectives du sync (création/màj/suppression Confluence, pull local), une entrée/cible à la fois.
// Un PULL n'écrit que du local ; un PUBLISH n'écrit que Confluence.

import path from 'path'

import {pageUrl, wikiBase} from '../../clients/confluence/utils/confluence-url.js'
import {syncDecisions} from '../../config/codoc-inputs.js'
import {renderConfluencePage} from '../../services/conversion/markdownToConfluence/index.js'
import {hasConflictMarkers} from '../../services/merge/three-way.js'
import {linkDrawioMacros} from '../../services/conversion/markdownToConfluence/diagrams/mermaid-diagrams.js'
import {retargetPageLinks} from '../../services/conversion/shared/page-link-ref.js'
import {parsePageUrl, PageRelocation, relocatePageUrls} from '../../services/conversion/shared/page-link-url.js'
import {restoreInlineCommentMarkers} from '../../services/conversion/shared/inline-comments.js'
import {stripH1} from '../../services/conversion/shared/page-title.js'
import {pageWidth} from '../../services/conversion/shared/page-width.js'
import {pageEmoji} from '../../services/conversion/shared/page-emoji.js'
import {findLockedRef, findSourceByPageId, LockChild, makeLockChild, makePageState, PageState, PublishState} from '../../services/lock/lock-file.js'
import {log} from '../../services/log/logger.js'
import {ConfirmInput} from '../../services/resolve-inputs.js'
import {AppConfig, ConfluenceConfig} from '../../types/codoc-types.js'
import {DocTarget} from '../shared/list-documents.js'
import {EnvRegistry} from '../shared/confluence-client-registry.js'
import {urlsToPageLinksVia} from '../shared/page-link-urls.js'
import {fetchPageOrUndefined, PageCache} from '../shared/fetch-page.js'
import {docSourceMarks, DocSourceMarks, localDrawioReader} from '../shared/local-drawio-files.js'
import {imgRelPathFor, renderRemotePageMarkdown, renderRemotePageToLocal} from '../shared/render-remote-page.js'
import {uploadPageAttachments} from './attachment-upload.js'
import {parentNum, urlOf} from './sync-helpers.js'
import {SyncEntry} from './sync-entries.js'
import {ConfluenceClient} from '../../clients/confluence/confluence-client.js'
import {ConfluencePage} from '../../clients/confluence/clients/pages-client.js'
import {createOrUpdatePage} from '../../services/confluence/pages.js'
import {findLookalikePage, normalizeTitle} from '../../services/confluence/lookalike-page.js'
import {MergeTool} from '../../services/merge/merge-tool.js'
import {pushKeywordLabels} from '../../services/confluence/labels.js'
import {createOrEnsureFolder} from '../../services/confluence/folders.js'

// ─────────────────────────────── Contexte ───────────────────────────────

export interface SyncCtx {
  config: AppConfig
  registry: EnvRegistry
  envByKey: Map<string, ConfluenceConfig>
  now: string
  confirm: (decision: ConfirmInput) => Promise<boolean>
  /** Cibles maintenues côté code (dont l'expansion des globs), groupées par codocId. */
  codeTargetsByCodocId: Map<string, DocTarget[]>
  /** Branche par défaut du repo (résolue 1 fois) - pour réécrire les liens code en URLs GitLab. */
  defaultBranch: string
  /** État de lock complet (tous environnements), chargé une fois par sync.ts avant la boucle - permet
   * de résoudre un lien .md vers une page déjà publiée. NB : capturé au début du run, donc un lien
   * (dans un fichier A) vers un fichier B publié PLUS TÔT dans CE MÊME run ne le "voit" pas encore -
   * il se rabat sur le lien GitLab avec avertissement (comme tout autre cache miss). Limitation
   * connue et acceptée (même famille que les autres dépendances au lock), pas résolue ici. */
  lock: PublishState
  /** Faux en mode non interactif (CI) : un conflit de merge (maintainedIn both) est alors ignoré, pas résolu. */
  interactive?: boolean
  /** Conflits résolus en pré-passe, par chemin de doc : texte fusionné à marqueurs et texte résolu. */
  resolutions?: Map<string, {marked: string; resolved: string}>
  /** Outil de merge, choisi une fois par sync (au premier conflit). */
  mergeTool?: MergeTool
  /** Pages `both` lues par les pré-passes (suppressions, conflits), reprises à l'application (cf. takePage). */
  pages?: PageCache
}

// ─────────────────────────────── Helpers ───────────────────────────────

// Titre + parent d'une page, ou undefined si absente.
export async function pageMeta(
  client: ConfluenceClient,
  pageId: string,
): Promise<{title: string; parentId?: string} | undefined> {
  const p = await fetchPageOrUndefined(client, pageId)
  return p ? {title: p.title, parentId: p.parentId} : undefined
}

// Convertit un .md (DocTarget) en XML Confluence + pièces jointes draw.io.
async function renderTarget(
  ctx: SyncCtx,
  client: ConfluenceClient,
  t: DocTarget,
): Promise<{xml: string; attachments: Array<{filename: string; content: string}>}> {
  if (hasConflictMarkers(t.markdown)) {
    throw new Error(`${t.sourceFile} contient des marqueurs de conflit (<<<<<<< / >>>>>>>) : résous-les avant de publier.`)
  }
  const {jira} = t.env
  // H1 de tête = titre de la page (t.title), pas répété dans le corps.
  const rendered = renderConfluencePage(stripH1(t.markdown), {
    diagramBaseName: path.basename(t.sourceFile, '.md'),
    sourceFile: t.sourceFile,
    jira: jira.serverId || jira.server ? jira : undefined,
    siteUrl: t.env.baseUrl,
    gitlab: {baseUrl: ctx.config.gitlab.baseUrl, branch: ctx.defaultBranch},
    resolveMdLink: (sourceFile) => findLockedRef(ctx.lock, t.env.key, sourceFile)?.confluenceUrl,
    imgRelPath: imgRelPathFor(t.sourceFile, t.imagesDir),
    readLocalDrawio: localDrawioReader(t.imagesDir, t),
  })
  // URL d'une page du lot (publiée ailleurs) → sa page sur cet env ; puis URL vers des pages accessibles du même
  // site → liens de page Confluence, seulement maintenant (pas au pull).
  const xml = await urlsToPageLinksVia(client, relocatePageUrls(rendered.xml, pageRelocator(ctx, t.env)))
  return {...rendered, xml: retargetPageLinks(xml, prefixedTitles(ctx, t.env.key), t.env.spaceKey)}
}

/** Conversion à blanc d'une cible (rien n'est publié) : lève si elle ne pourra pas être publiée. */
export async function checkRenderable(ctx: SyncCtx, client: ConfluenceClient, t: DocTarget): Promise<void> {
  await renderTarget(ctx, client, t)
}

/**
 * Le .md tel qu'il reviendrait d'un publish suivi d'un pull (markdown → storage → markdown), sans rien publier.
 * Le merge 3-way du sync compare alors trois textes de même forme (base et Confluence sont des rendus) : tableaux,
 * listes ou indentation réécrits par le convertisseur ne passent plus pour des modifications locales.
 * `remote` : page actuelle (commentaires inline, emoji) ; `writeImagesDir` : dossier jetable des PNG draw.io générés.
 */
export async function roundTripMarkdown(
  ctx: SyncCtx,
  client: ConfluenceClient,
  t: DocTarget,
  remote: ConfluencePage,
  writeImagesDir: string,
): Promise<string> {
  const {xml} = await renderTarget(ctx, client, t)
  const page: ConfluencePage = {
    ...remote,
    title: t.title,
    storageXml: restoreInlineCommentMarkers(xml, remote.storageXml).xml,
    appearance: pageWidth(t.markdown),
    // Sans marqueur, le publish laisse l'emoji de la page : le pull le réécrit.
    titleEmoji: pageEmoji(t.markdown) ?? remote.titleEmoji,
  }
  return renderRemotePageMarkdown(client, page, t.sourceFile, t.imagesDir, writeImagesDir)
}

/**
 * URL d'une page d'un environnement configuré dont le .md (retrouvé par le lock) est aussi publié sur `env` → cette
 * page-là : les liens entre pages d'un dossier survivent à un changement de site, d'espace ou de préfixe. Page
 * publiée dans ce run → lien par titre (elle peut ne pas encore exister) ; sinon URL du lock. Autres URL : inchangées.
 * Ex. URL `da` de la page de `doc/a.md`, publiée sur `idfm` → `{ref: {title: "[X] A", spaceKey: "IDFM"}}`
 */
function pageRelocator(ctx: SyncCtx, env: ConfluenceConfig): (href: string) => PageRelocation | undefined {
  const runTitles = new Map(
    [...ctx.codeTargetsByCodocId.values()].flat().filter((t) => t.env.key === env.key).map((t) => [t.sourceFile, t.title]),
  )
  return (href) => {
    for (const src of ctx.envByKey.values()) {
      const target = parsePageUrl(href, src.baseUrl)
      if (!target || !('pageId' in target)) continue
      const sourceFile = findSourceByPageId(ctx.lock, src.key, target.pageId)
      if (!sourceFile) continue
      const title = runTitles.get(sourceFile)
      if (title) return {ref: {title, spaceKey: env.spaceKey, ...(target.anchor ? {anchor: target.anchor} : {})}}
      const url = findLockedRef(ctx.lock, env.key, sourceFile)?.confluenceUrl
      const fragment = href.includes('#') ? href.slice(href.indexOf('#')) : ''
      if (url) return {url: `${url}${fragment}`}
    }
    return undefined
  }
}

// Titre d'origine → titre publié (préfixé) des pages publiées dans ce run sur l'env : les liens entre elles suivent.
function prefixedTitles(ctx: SyncCtx, envKey: string): Map<string, string> {
  const targets = [...ctx.codeTargetsByCodocId.values()].flat()
  return new Map(
    targets.filter((t) => t.env.key === envKey && t.unprefixedTitle).map((t) => [t.unprefixedTitle!, t.title]),
  )
}

// Le .md ne porte pas les commentaires inline : leurs marqueurs sont repris de la version actuelle de la page,
// autour du même texte. Texte commenté modifié ou supprimé → commentaire détaché (signalé).
async function keepInlineComments(client: ConfluenceClient, pageId: string, xml: string, title: string): Promise<string> {
  const current = await fetchPageOrUndefined(client, pageId)
  if (!current) return xml
  const {xml: withMarkers, lost} = restoreInlineCommentMarkers(xml, current.storageXml)
  if (lost.length > 0) {
    log.warning2(
      `"${title}" : ${lost.length} commentaire(s) inline détaché(s), leur texte n'existe plus (ils restent sur la page, sans ancrage).`,
    )
  }
  return withMarkers
}

// Crée/màj la page (id valide → update en place, sinon création qui, en cas de conflit de titre,
// propose d'adopter la page trouvée après confirmation explicite - jamais d'adoption silencieuse
// par nom seul), puis téléverse pièces jointes et labels.
export async function publishPage(
  confirm: SyncCtx['confirm'],
  client: ConfluenceClient,
  t: DocTarget,
  xml: string,
  attachments: Array<{filename: string; content: string}>,
  parentId: number | undefined,
  existingId: string | undefined,
): Promise<{id: string; _links?: {webui?: string}; version: number}> {
  const onTitleConflict = (_existingPageId: string, existingUrl: string) =>
    confirm(syncDecisions.adoptPage(t.title, existingUrl))
  // Première publication : une page au titre proche sous le parent (préfixe, espaces…) est proposée à l'adoption
  // plutôt que de créer un doublon, que Confluence accepterait puisque les titres diffèrent.
  if (!existingId && parentId !== undefined) {
    const candidate = await adoptionCandidate(client, t, String(parentId))
    if (candidate && (await confirm(candidate.decision))) existingId = candidate.id
  }
  const body = existingId ? await keepInlineComments(client, existingId, xml, t.title) : xml
  const published = await createOrUpdatePage(client, t.title, body, parentId, existingId, onTitleConflict)
  const revisions = await uploadPageAttachments(client, published.id, body, t.imagesDir, attachments, t)
  // Macros draw.io rattachées à leurs pièces jointes (id de page et version connus seulement maintenant).
  const linked = linkDrawioMacros(body, {
    pageId: published.id,
    baseUrl: wikiBase(t.env.baseUrl),
    revisions,
  })
  if (linked !== body) await client.pages.update(published.id, t.title, linked, parentId)
  await client.pages.setAppearance(published.id, pageWidth(t.markdown))
  // Sans marqueur, l'emoji du titre est laissé tel quel (pages maintenues côté code incluses).
  const emoji = pageEmoji(t.markdown)
  if (emoji) await client.pages.setTitleEmoji(published.id, emoji)
  await pushKeywordLabels(client, published.id, t.keywords)
  // Relu après pièces jointes/labels : base exacte du prochain merge 3-way (maintainedIn both).
  const version = await client.pages.getVersionNumber(published.id)
  return {...published, version}
}

/**
 * Page existante que la publication de `t` pourrait adopter : titre proche sous `parentId` (préfixe, espaces,
 * casse), sinon titre exact dans l'espace. Accompagnée de la question à poser (mêmes libellés en pré-passe et
 * à l'écriture : la réponse mémorisée est réutilisée).
 */
export async function adoptionCandidate(
  client: ConfluenceClient,
  t: DocTarget,
  parentId: string | undefined,
): Promise<{id: string; decision: ConfirmInput} | undefined> {
  const {baseUrl, spaceKey} = client.configuration
  const near = parentId ? await findLookalikePage(client, t.title, parentId, t.titlePrefix) : undefined
  if (near) {
    const url = pageUrl(baseUrl, spaceKey, near.id)
    const decision =
      near.title === t.title
        ? syncDecisions.adoptPage(t.title, url)
        : syncDecisions.adoptLookalike(t.title, near.title, url)
    return {id: near.id, decision}
  }
  const exact = await client.pages.findByTitle(t.title)
  if (!exact) return undefined
  const id = String(exact.id)
  return {id, decision: syncDecisions.adoptPage(t.title, pageUrl(baseUrl, spaceKey, id))}
}

/**
 * Page parente donnée qui est en fait la page publiée elle-même (même titre, aux variations près de
 * `findLookalikePage`) : cas d'une page récupérée par `pull` puis republiée avec son URL en `--parent-page`.
 * Renvoie son id, son parent actuel (à garder : la page ne bouge pas) et la question d'adoption.
 */
export async function selfParentCandidate(
  client: ConfluenceClient,
  t: DocTarget,
  parentId: string,
): Promise<{id: string; parentId?: string; decision: ConfirmInput} | undefined> {
  const parent = await pageMeta(client, parentId)
  if (!parent || normalizeTitle(parent.title, t.titlePrefix) !== normalizeTitle(t.title, t.titlePrefix)) return undefined
  const url = pageUrl(client.configuration.baseUrl, client.configuration.spaceKey, parentId)
  const decision =
    parent.title === t.title
      ? syncDecisions.adoptPage(t.title, url)
      : syncDecisions.adoptLookalike(t.title, parent.title, url)
  return {id: parentId, parentId: parent.parentId, decision}
}

/** Version Confluence + empreintes du .md publié et de ses .drawio, à mémoriser dans le lock. */
function syncMarks(t: DocTarget, version: number): {confluenceVersion: number} & DocSourceMarks {
  return {confluenceVersion: version, ...docSourceMarks(t.markdown, t.imagesDir, t.sourceFile)}
}

// Lève si le parentPageId de l'entrée n'existe ni comme page ni comme dossier.
export async function assertParentExists(client: ConfluenceClient, entry: SyncEntry): Promise<void> {
  const pid = entry.parentPageId
  if (!pid) return
  if ((await pageMeta(client, pid)) != undefined) return
  if (await client.folders.exists(pid)) return
  throw new Error(
    `"${entry.path}" : parentPageId ${pid} introuvable sur l'environnement "${entry.env.key}". Revois la config.`,
  )
}

export function confluenceState(
  entry: SyncEntry,
  env: ConfluenceConfig,
  pageId: string,
  title: string,
  now: string,
): PageState {
  return makePageState({
    pageId,
    environment: env.key,
    title,
    url: pageUrl(env.baseUrl, env.spaceKey, pageId),
    sourceFile: entry.relPath,
    maintainedIn: entry.maintainedIn,
    publishedAt: now,
  })
}

// Supprime une page/dossier, avale une absence déjà constatée. Retourne vrai si la suppression a eu lieu.
async function deleteConfluenceItem(client: ConfluenceClient, id: string, isFolder?: boolean): Promise<boolean> {
  try {
    if (isFolder) await client.folders.delete(id)
    else await client.pages.delete(id)
    return true
  } catch {
    return false
  }
}

// Supprime à distance une page (ou un dossier + ses enfants suivis).
export async function deleteRemote(client: ConfluenceClient, lock: PageState): Promise<void> {
  for (const c of lock.children ?? []) {
    await deleteConfluenceItem(client, c.confluencePageId, c.isFolder)
  }
  if (lock.confluencePageId) {
    await deleteConfluenceItem(client, lock.confluencePageId, lock.isFolder)
  }
}

// Publie un glob/dossier maintenu côté code : upsert par titre + suppression précise des retirés.
async function publishMulti(
  ctx: SyncCtx,
  env: ConfluenceConfig,
  entry: SyncEntry,
  targets: DocTarget[],
  prevChildren: LockChild[] | undefined,
  /** Enfants à ne pas republier (inchangés des deux côtés ou conflit ignoré) : entrée de lock reprise telle quelle. */
  keepAsIs?: Map<string, LockChild>,
): Promise<PageState> {
  const client = await ctx.registry.connect(env)
  const prevBySource = new Map((prevChildren ?? []).map((c) => [c.sourceFile, c]))
  const resolvedFolderIds = new Map<string, string>()
  const children: LockChild[] = []

  for (const folder of targets.filter((t) => t.isFolder)) {
    const parentId = folder.parentFolderKey
      ? Number(resolvedFolderIds.get(folder.parentFolderKey) ?? folder.parentPageId)
      : parentNum(folder.parentPageId)
    const existingId = prevBySource.get(folder.sourceFile)?.confluencePageId
    log.itemFolder({env: env.key, title: folder.title})
    const {id} = await createOrEnsureFolder(client, folder.title, parentId, existingId)
    resolvedFolderIds.set(`${env.key}:${folder.id}`, id)
    children.push(
      makeLockChild({
        pageId: id,
        title: folder.title,
        sourceFile: folder.sourceFile,
        isFolder: true,
        url: pageUrl(env.baseUrl, env.spaceKey, id),
      }),
    )
  }

  for (const file of targets.filter((t) => !t.isFolder)) {
    const parentId = file.parentFolderKey
      ? Number(resolvedFolderIds.get(file.parentFolderKey) ?? file.parentPageId)
      : parentNum(file.parentPageId)
    const kept = keepAsIs?.get(file.sourceFile)
    if (kept) {
      children.push(kept)
      continue
    }
    const {xml, attachments} = await renderTarget(ctx, client, file)
    const existingId = prevBySource.get(file.sourceFile)?.confluencePageId
    log.itemPublished({env: env.key, isUpdate: Boolean(existingId), title: file.title})
    const published = await publishPage(ctx.confirm, client, file, xml, attachments, parentId, existingId)
    children.push(
      makeLockChild({
        pageId: published.id,
        title: file.title,
        sourceFile: file.sourceFile,
        url: pageUrl(env.baseUrl, env.spaceKey, published.id),
        ...syncMarks(file, published.version),
      }),
    )
  }

  // Suppression précise des enfants retirés en local (uniquement ceux qu'on suivait).
  const currentSources = new Set(targets.map((t) => t.sourceFile))
  for (const c of prevChildren ?? []) {
    if (currentSources.has(c.sourceFile)) continue
    if (await deleteConfluenceItem(client, c.confluencePageId, c.isFolder)) {
      log.itemDeleted({env: env.key, title: `retirée : ${c.title}`})
    }
  }

  const rootFolder = targets.find((t) => t.isFolder && !t.parentFolderKey)
  return {
    confluencePageId: rootFolder ? resolvedFolderIds.get(`${env.key}:${rootFolder.id}`)! : '',
    environment: env.key,
    title: entry.title ?? entry.path,
    sourceFile: entry.relPath,
    publishedAt: ctx.now,
    maintainedIn: entry.maintainedIn,
    ...(targets.some((t) => t.isFolder) ? {isFolder: true} : {}),
    children,
  }
}

export async function publishCode(
  ctx: SyncCtx,
  entry: SyncEntry,
  existingId?: string,
  prevChildren?: LockChild[],
  keepAsIs?: Map<string, LockChild>,
): Promise<PageState | undefined> {
  const env = entry.env
  const client = await ctx.registry.connect(env)
  const targets = ctx.codeTargetsByCodocId.get(entry.codocId!) ?? []
  if (!targets.length) {
    log.warning1(
      `[SKIPPED] "${entry.path}" (codocId ${entry.codocId}) : dossier/fichier local vide ou introuvable - rien à publier, ignorée.`,
    )
    return undefined
  }

  if (entry.kind !== 'page') {
    await assertParentExists(client, entry)
    return publishMulti(ctx, env, entry, targets, prevChildren, keepAsIs)
  }

  const t = targets[0]
  const {xml, attachments} = await renderTarget(ctx, client, t)
  const remote = existingId ? (await pageMeta(client, existingId)) != undefined : false
  log.itemPublished({env: env.key, isUpdate: remote, title: t.title})
  const published = await publishPage(ctx.confirm, client, t, xml, attachments, parentNum(t.parentPageId), existingId)
  return makePageState({
    pageId: published.id,
    environment: env.key,
    title: t.title,
    url: urlOf(env, published),
    sourceFile: t.sourceFile,
    maintainedIn: entry.maintainedIn,
    publishedAt: ctx.now,
    ...syncMarks(t, published.version),
  })
}

// Importe une page distante connue (par id) vers le local + état de lock confluence.
export async function pullPageToLocal(
  ctx: SyncCtx,
  entry: SyncEntry,
  client: ConfluenceClient,
  id: string,
): Promise<PageState> {
  const page = await client.pages.fetchPage(id)
  const markdown = await renderRemotePageToLocal(client, page, entry.relPath, entry.imagesDir)
  return {
    ...confluenceState(entry, entry.env, id, page.title, ctx.now),
    ...(page.version !== undefined ? {confluenceVersion: page.version} : {}),
    ...docSourceMarks(markdown, entry.imagesDir, entry.relPath),
  }
}
