// Sync d'une doc `maintainedIn: both` : diff local et diff Confluence depuis le dernier état du lock
// (version Confluence + empreinte du .md et de ses .drawio), merge 3-way si les deux ont bougé, une seule nouvelle
// version publiée. Base du merge = la version Confluence mémorisée, re-rendue en markdown (aucune copie locale de la doc).
// Les diagrammes .drawio et les médias sont repris entiers d'un côté ou de l'autre ; modifiés des deux côtés, leur
// conflit est porté par la page (cf. media-merge.ts).

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {ConfluencePage} from '../../clients/confluence/clients/pages-client.js'
import {ConfluenceClient} from '../../clients/confluence/confluence-client.js'
import {pageUrl} from '../../clients/confluence/utils/confluence-url.js'
import {syncDecisions} from '../../config/codoc-inputs.js'
import {PROJECT_ROOT} from '../../config/codoc-paths.js'
import {getFolderRef} from '../../services/confluence/folders.js'
import {fileExists, readFile, removePath, toPosixPath, writeBinaryFile, writeFile} from '../../services/files-service.js'
import {hashBinary, LockChild, PageState, SyncBase} from '../../services/lock/lock-file.js'
import {log} from '../../services/log/logger.js'
import {resolveConflicts, resolveMergeTool} from '../../services/merge/merge-tool.js'
import {threeWayMerge} from '../../services/merge/three-way.js'
import {fetchAttachmentText} from '../../services/confluence/attachments.js'
import {embeddedAttachments} from '../../services/conversion/shared/image-attachments.js'
import {fetchPageOrUndefined} from '../shared/fetch-page.js'
import {expandDocEntry} from '../shared/list-documents.js'
import {docSourceMarks, DocSourceMarks, hashDocSource, referencedMedia} from '../shared/local-drawio-files.js'
import {fetchFolderDescendants, folderLocalPaths, imagesDirForPage} from '../shared/pull-folder.js'
import {
  downloadRemotePageImages,
  fetchPageMedia,
  renderRemotePageMarkdown,
  renderRemotePageToLocal,
} from '../shared/render-remote-page.js'
import {planDrawioMerge, remoteDrawioChanged, takeTheirsDrawio} from './drawio-merge.js'
import {
  applyMediaChoices,
  discardStaged,
  drawioConflict,
  MediaConflict,
  markMediaConflicts,
  mediaMergeInputs,
  mediaVersionCheck,
  planMediaMerge,
  stageConflicts,
  takeTheirs,
} from './media-merge.js'
import {deleteRemote, publishCode, pullPageToLocal, SyncCtx} from './sync-actions.js'
import {SyncEntry} from './sync-entries.js'

/** Marques du lock après un sync réussi : état local, plus versions des pièces jointes vérifiées (cf. lock-file). */
type SyncedLockMarks = DocSourceMarks & {mediaVersions: Record<string, number> | undefined}

type Outcome =
  /** Local et Confluence identiques après coup : seul le lock est rafraîchi. */
  | {kind: 'synced'; version: number; marks: SyncedLockMarks; title: string}
  /** Le .md local (éventuellement fusionné) doit être publié. */
  | {kind: 'publish'}
  /** Conflit non résolu : rien n'est touché, le lock reste tel quel. */
  | {kind: 'skip'}

const toLf = (s: string) => s.replace(/\r\n/g, '\n')

/** Un média connu du lock a changé : son contenu (`current`, nom → octets) diffère de son empreinte `base`. */
function mediaDiffers(current: Map<string, Buffer>, base: Record<string, string> | undefined): boolean {
  return [...current].some(([name, data]) => base?.[name] !== undefined && hashBinary(data) !== base[name])
}

/** Versions des pièces jointes de la page ; undefined si la liste est illisible (médias alors tous retéléchargés). */
async function attachmentVersions(client: ConfluenceClient, pageId: string): Promise<Map<string, number> | undefined> {
  try {
    return await client.attachments.versions(pageId)
  } catch {
    return undefined
  }
}

const readMedia = (files: Map<string, string>) => new Map([...files].map(([n, f]) => [n, fs.readFileSync(f)]))

/** Médias de la doc (connus du lock) remis à la version Confluence après un pull (le download ignore l'existant). */
function refreshLocalMedia(
  remoteMedia: Map<string, Buffer>,
  markdown: string,
  relPath: string,
  imagesDir: string | undefined,
): void {
  const local = referencedMedia(markdown, imagesDir, relPath)
  for (const [name, data] of remoteMedia) {
    const file = local.get(name)
    if (file && hashBinary(fs.readFileSync(file)) !== hashBinary(data)) {
      writeBinaryFile(file, data)
      log.success4(`[PULL] ${name}  (version Confluence)`)
    }
  }
}

// Marge entre `publishedAt` (horodaté AVANT la publication) et la date de la version créée.
const LEGACY_BASE_WINDOW_MS = 15 * 60 * 1000

/** Lock antérieur au suivi de version : dernière version Confluence datée au plus tard du dernier sync. */
async function legacyBaseVersion(
  client: ConfluenceClient,
  pageId: string,
  publishedAt: string | undefined,
): Promise<number | undefined> {
  const limit = publishedAt ? Date.parse(publishedAt) + LEGACY_BASE_WINDOW_MS : Number.NaN
  if (Number.isNaN(limit)) return undefined
  try {
    const versions = await client.pages.listVersions(pageId)
    return versions.find((v) => Date.parse(v.when) <= limit)?.number
  } catch {
    return undefined
  }
}

/** Markdown de la version `version` de la page ; ses diagrammes draw.io (PNG + .drawio) sont écrits dans `writeDir`. */
async function renderBase(
  client: ConfluenceClient,
  pageId: string,
  version: number | undefined,
  relPath: string,
  imagesDir: string | undefined,
  writeDir: string,
): Promise<string> {
  if (version === undefined) return ''
  const page = await client.pages.fetchPageVersion(pageId, version)
  return renderRemotePageMarkdown(client, page, relPath, imagesDir, writeDir)
}

/** Réconcilie un .md local existant avec sa page Confluence existante. */
async function reconcileFile(
  ctx: SyncCtx,
  client: ConfluenceClient,
  envKey: string,
  remote: ConfluencePage,
  relPath: string,
  imagesDir: string | undefined,
  prev: SyncBase,
  publishedAt: string | undefined,
): Promise<Outcome> {
  const abs = path.resolve(PROJECT_ROOT, relPath)
  const local = readFile(abs)
  const remoteVersion = remote.version ?? 0
  const baseVersion = prev.confluenceVersion ?? (await legacyBaseVersion(client, remote.id, publishedAt))

  // Empreinte du .md, de ses .drawio et de ses médias locaux : un diagramme ou une image modifiés seuls comptent
  // comme une modification locale.
  const localChanged =
    !prev.sourceHash ||
    hashDocSource(local, imagesDir, relPath) !== prev.sourceHash ||
    mediaDiffers(readMedia(referencedMedia(local, imagesDir, relPath)), prev.mediaHashes)
  // Pré-passe : seule une doc modifiée des deux côtés peut avoir des conflits à résoudre.
  if (ctx.resolveOnly && !localChanged) return {kind: 'skip'}
  // Version de page inchangée : un diagramme ou un média peut tout de même avoir été modifié sur Confluence (pièce
  // jointe seule). Seuls les médias connus du lock dont la version de pièce jointe a bougé sont téléchargés (une
  // fois, réutilisés par le pull).
  const known = Object.keys(prev.mediaHashes ?? {})
  const check = mediaVersionCheck(
    known,
    new Map(embeddedAttachments(remote.storageXml).map((a) => [a.localFilename, a.filename])),
    known.length ? await attachmentVersions(client, remote.id) : undefined,
    prev.mediaVersions,
  )
  let remoteMedia: Map<string, Buffer> | undefined
  const knownRemoteMedia = async () => (remoteMedia ??= await fetchPageMedia(client, remote, check.stale))
  const remoteChanged =
    baseVersion === undefined ||
    remoteVersion !== baseVersion ||
    (await remoteDrawioChanged(remote.storageXml, prev.drawioHashes, (name) =>
      fetchAttachmentText(client.attachments, remote.id, name),
    )) ||
    mediaDiffers(await knownRemoteMedia(), prev.mediaHashes)
  if (ctx.resolveOnly && !remoteChanged) return {kind: 'skip'}

  if (!localChanged && !remoteChanged) {
    log.itemKept(`Inchangée : ${relPath}`)
    const marks = {...docSourceMarks(local, imagesDir, relPath), mediaVersions: check.versions}
    return {kind: 'synced', version: remoteVersion, marks, title: remote.title}
  }
  if (!remoteChanged) return {kind: 'publish'}
  if (!localChanged) {
    log.itemPulled({env: envKey, title: remote.title, dest: relPath})
    const md = await renderRemotePageToLocal(client, remote, relPath, imagesDir)
    refreshLocalMedia(await knownRemoteMedia(), md, relPath, imagesDir)
    const marks = {...docSourceMarks(md, imagesDir, relPath), mediaVersions: check.versions}
    return {kind: 'synced', version: remoteVersion, marks, title: remote.title}
  }

  // Modifiée des deux côtés → merge 3-way. Rendus Confluence (version courante et base) dans un dossier jetable :
  // un .drawio local n'est remplacé qu'après comparaison à son empreinte au dernier sync (cf. planDrawioMerge).
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'codoc-merge-'))
  try {
    return await mergeBothSides(ctx, client, remote, relPath, imagesDir, local, baseVersion, prev, work)
  } finally {
    fs.rmSync(work, {recursive: true, force: true})
  }
}

/**
 * Local et Confluence modifiés depuis le dernier sync : merge 3-way du .md (base = version Confluence `baseVersion`
 * re-rendue) ; .drawio et médias repris entiers d'un côté ou de l'autre (base = empreintes du lock : Confluence ne
 * sert que la dernière version d'une pièce jointe). Modifiés des deux côtés, ils deviennent des conflits de la page.
 */
async function mergeBothSides(
  ctx: SyncCtx,
  client: ConfluenceClient,
  remote: ConfluencePage,
  relPath: string,
  imagesDir: string | undefined,
  local: string,
  baseVersion: number | undefined,
  prev: SyncBase,
  work: string,
): Promise<Outcome> {
  const abs = path.resolve(PROJECT_ROOT, relPath)
  const theirsDir = path.join(work, 'theirs')
  const theirs = await renderRemotePageMarkdown(client, remote, relPath, imagesDir, theirsDir)
  if (baseVersion === undefined && !ctx.resolveOnly) {
    log.warning2(`${relPath} : version de référence Confluence introuvable - merge sans ancêtre commun.`)
  }
  // Même version de page : seules des pièces jointes ont bougé sur Confluence, le .md local est gardé tel quel.
  const samePage = baseVersion !== undefined && baseVersion === remote.version
  const base = samePage
    ? theirs
    : await renderBase(client, remote.id, baseVersion, relPath, imagesDir, path.join(work, 'base'))
  const absImagesDir = imagesDir ? path.resolve(PROJECT_ROOT, imagesDir) : undefined
  const diagrams = absImagesDir
    ? planDrawioMerge(absImagesDir, theirsDir, prev.drawioHashes)
    : {take: [], keep: [], conflicts: []}
  // Médias locaux référencés, comparés à leur version Confluence téléchargée dans le dossier jetable.
  const localMedia = referencedMedia(local, imagesDir, relPath)
  const mediaDir = path.join(work, 'media')
  for (const [name, data] of await fetchPageMedia(client, remote, localMedia.keys())) {
    writeBinaryFile(path.join(mediaDir, name), data)
  }
  const media = planMediaMerge(localMedia, mediaDir, prev.mediaHashes)
  const merged =
    samePage || toLf(theirs) === toLf(local) ? {text: local, conflicts: 0} : await threeWayMerge(local, base, theirs)
  const marked = markMediaConflicts(merged.text, [
    ...diagrams.conflicts.map((name) => drawioConflict(name, absImagesDir!, theirsDir)),
    ...media.conflicts,
  ])
  const conflicts = merged.conflicts + marked.added

  if (conflicts > 0 && !(ctx.interactive ?? Boolean(process.stdin.isTTY))) {
    const what = [
      ...(merged.conflicts > 0 ? [`${merged.conflicts} conflit(s) de texte`] : []),
      ...(marked.marked.length > 0 ? [`${marked.marked.length} média(s) modifié(s) des deux côtés`] : []),
    ]
    log.warning2(
      `[CONFLIT] ${relPath} : ${what.join(', ')} local/Confluence - ignorée (relance \`codoc sync\` en interactif).`,
    )
    return {kind: 'skip'}
  }

  // Pré-passe : seuls les conflits sont à résoudre, rien n'est écrit.
  if (ctx.resolveOnly && conflicts === 0) return {kind: 'skip'}

  let text = marked.text
  // Médias en conflit pour lesquels la version locale reste (seule ou avec la version Confluence) : à publier.
  let keptMedia = 0
  if (conflicts > 0) {
    const inputs = mediaMergeInputs(base, theirs, marked.marked)
    const resolved = await resolvedText(ctx, {abs, relPath, local, ...inputs, marked, conflicts})
    if (resolved === undefined || ctx.resolveOnly) return {kind: 'skip'}
    stageConflicts(marked.marked)
    const applied = applyMediaChoices(resolved, marked.marked)
    text = applied.text
    keptMedia = marked.marked.length - applied.taken.length
  } else {
    log.success4(`[MERGE] ${relPath} : modifications locales et Confluence fusionnées sans conflit.`)
  }

  if (text !== local) writeFile(abs, text)
  for (const name of diagrams.take) takeTheirsDrawio(name, theirsDir, absImagesDir!)
  for (const file of media.take) takeTheirs(file)
  await downloadRemotePageImages(client, remote, imagesDir)
  // Média en conflit que la page fusionnée ne référence plus : rien à trancher, la version locale reste.
  const unmarked = diagrams.conflicts.length + media.conflicts.length - marked.marked.length
  const localOnly = diagrams.keep.length + media.keep.length + keptMedia + unmarked
  if (toLf(text) === toLf(theirs) && localOnly === 0) {
    return {kind: 'synced', version: remote.version ?? 0, marks: {...docSourceMarks(text, imagesDir, relPath), mediaVersions: undefined}, title: remote.title}
  }
  return {kind: 'publish'}
}

/** Un merge a été abandonné pendant la pré-passe : le sync est annulé, aucune doc n'a été modifiée. */
export class MergeAborted extends Error {
  constructor(relPath: string) {
    super(`Merge abandonné : ${relPath}`)
  }
}

/**
 * Texte résolu d'une doc en conflit. Application (après la pré-passe) : résolution mémorisée, valable si le merge
 * donne toujours le même texte à marqueurs (sinon doc ignorée). Pré-passe : outil de merge sur un fichier de travail
 * (le .md n'est pas touché), copies Confluence des médias posées le temps de la résolution ; abandon → MergeAborted.
 */
async function resolvedText(
  ctx: SyncCtx,
  p: {
    abs: string
    relPath: string
    local: string
    base: string
    theirs: string
    marked: {text: string; marked: MediaConflict[]}
    conflicts: number
  },
): Promise<string | undefined> {
  const stored = ctx.resolutions?.get(p.relPath)
  if (stored && !ctx.resolveOnly) {
    if (stored.marked === p.marked.text) {
      log.success4(`[MERGE] ${p.relPath} : conflits résolus appliqués.`)
      return stored.resolved
    }
    log.warning2(`[CONFLIT] ${p.relPath} : la doc ou la page a changé depuis la résolution - ignorée (relance \`codoc sync\`).`)
    return undefined
  }
  stageConflicts(p.marked.marked)
  ctx.mergeTool ??= await resolveMergeTool()
  let resolved: string | undefined
  try {
    resolved = await resolveConflicts({
      tool: ctx.mergeTool,
      absDoc: p.abs,
      relPath: p.relPath,
      markedText: p.marked.text,
      localText: p.local,
      baseText: p.base,
      remoteText: p.theirs,
      conflicts: p.conflicts,
      onInterrupt: () => discardStaged(p.marked.marked),
    })
  } finally {
    // Copies Confluence reposées au moment d'appliquer la résolution.
    discardStaged(p.marked.marked)
  }
  if (resolved === undefined) {
    if (ctx.resolveOnly) throw new MergeAborted(p.relPath)
    log.itemKept(`Merge abandonné : ${p.relPath} (local et Confluence inchangés)`)
    return undefined
  }
  ctx.resolutions?.set(p.relPath, {marked: p.marked.text, resolved})
  return resolved
}

/**
 * Pré-passe du sync interactif : les conflits de toutes les docs `both` suivies (pages et pages des dossiers) sont
 * résolus avant toute modification, puis appliqués doc par doc. Retourne false si un merge a été abandonné (sync à
 * annuler : rien n'a été modifié).
 */
export async function resolveAllConflicts(
  ctx: SyncCtx,
  matched: Array<{entry: SyncEntry; lock: PageState}>,
): Promise<boolean> {
  ctx.resolutions = new Map()
  ctx.resolveOnly = true
  try {
    for (const {entry, lock} of matched) {
      if (entry.maintainedIn !== 'both') continue
      const client = await ctx.registry.connect(entry.env)
      const docs =
        entry.kind === 'page'
          ? [{relPath: entry.relPath, imagesDir: entry.imagesDir, base: lock, pageId: lock.confluencePageId}]
          : (lock.children ?? [])
              .filter((c) => !c.isFolder)
              .map((c) => ({
                relPath: c.sourceFile,
                imagesDir: entry.imagesDir ? imagesDirForPage(entry.imagesDir, entry.relPath, c.sourceFile) : undefined,
                base: c,
                pageId: c.confluencePageId,
              }))
      for (const d of docs) {
        if (!fileExists(path.resolve(PROJECT_ROOT, d.relPath))) continue
        const remote = await fetchPageOrUndefined(client, d.pageId)
        if (!remote) continue
        await reconcileFile(ctx, client, entry.env.key, remote, d.relPath, d.imagesDir, d.base, lock.publishedAt)
      }
    }
    if (ctx.resolutions.size) {
      log.blank()
      log.info0(`Conflits résolus (${ctx.resolutions.size} doc(s)) : mise à jour des docs.`)
    }
    return true
  } catch (error) {
    if (error instanceof MergeAborted) return false
    throw error
  } finally {
    ctx.resolveOnly = false
  }
}

/** Recalcule les cibles de l'entrée depuis le disque (après pull / merge). */
async function refreshTargets(ctx: SyncCtx, entry: SyncEntry): Promise<void> {
  const doc = ctx.config.docs.find((d) => d.codocId === entry.codocId)
  if (!doc || !entry.codocId) return
  ctx.codeTargetsByCodocId.set(entry.codocId, await expandDocEntry(doc, entry.env, ctx.lock))
}

/** Page unique `both`. Retourne null si la doc a été supprimée des deux côtés (retirée du lock). */
export async function syncBothPage(ctx: SyncCtx, entry: SyncEntry, lock: PageState): Promise<PageState | null> {
  const client = await ctx.registry.connect(entry.env)
  const cpid = lock.confluencePageId
  const localExists = fileExists(entry.localPath)
  const remote = await fetchPageOrUndefined(client, cpid)
  const title = remote?.title ?? lock.title

  if (!remote && !localExists) {
    log.warning2(`"${title}" : absente en local et sur Confluence - conservée dans le lock.`)
    return lock
  }
  if (!remote) {
    if (await ctx.confirm(syncDecisions.bothRemoteDeleted(title, entry.relPath))) {
      removePath(entry.localPath)
      log.itemCleaned(`Doc locale supprimée : ${entry.relPath}`)
      return null
    }
    await refreshTargets(ctx, entry)
    return (await publishCode(ctx, entry)) ?? lock
  }
  if (!localExists) {
    if (await ctx.confirm(syncDecisions.bothLocalDeleted(title, entry.relPath))) {
      await deleteRemote(client, lock)
      log.itemDeleted({env: entry.env.key, title})
      return null
    }
    log.itemPulled({env: entry.env.key, title, dest: entry.relPath})
    return pullPageToLocal(ctx, entry, client, cpid)
  }

  const outcome = await reconcileFile(
    ctx,
    client,
    entry.env.key,
    remote,
    entry.relPath,
    entry.imagesDir,
    lock,
    lock.publishedAt,
  )
  if (outcome.kind === 'skip') return lock
  if (outcome.kind === 'synced') {
    return {
      ...lock,
      title: outcome.title,
      maintainedIn: entry.maintainedIn,
      confluenceVersion: outcome.version,
      ...outcome.marks,
    }
  }
  await refreshTargets(ctx, entry)
  return (await publishCode(ctx, entry, cpid)) ?? lock
}

/** Dossier / glob `both` : chaque page suivie est réconciliée, les nouvelles pages Confluence sont tirées. */
export async function syncBothFolder(ctx: SyncCtx, entry: SyncEntry, lock: PageState): Promise<PageState> {
  const env = entry.env
  const client = await ctx.registry.connect(env)
  const prevChildren = lock.children ?? []
  const keepAsIs = new Map<string, LockChild>()
  const imagesDirOf = (sourceFile: string) =>
    entry.imagesDir ? imagesDirForPage(entry.imagesDir, entry.relPath, sourceFile) : undefined

  for (const c of prevChildren) {
    if (c.isFolder) continue
    const abs = path.resolve(PROJECT_ROOT, c.sourceFile)
    const localExists = fileExists(abs)
    const remote = await fetchPageOrUndefined(client, c.confluencePageId)

    if (!remote && !localExists) continue // disparue des deux côtés → retirée du lock
    if (!remote) {
      if (await ctx.confirm(syncDecisions.bothRemoteDeleted(c.title, c.sourceFile))) {
        removePath(abs)
        log.itemCleaned(`Doc locale supprimée : ${c.sourceFile}`)
      }
      continue // sinon republiée (nouvelle page) par publishCode
    }
    if (!localExists) {
      if (await ctx.confirm(syncDecisions.bothLocalDeleted(c.title, c.sourceFile))) continue // supprimée par publishCode
      log.itemPulled({env: env.key, title: remote.title, dest: c.sourceFile})
      const md = await renderRemotePageToLocal(client, remote, c.sourceFile, imagesDirOf(c.sourceFile))
      const marks = docSourceMarks(md, imagesDirOf(c.sourceFile), c.sourceFile)
      keepAsIs.set(c.sourceFile, {...c, title: remote.title, confluenceVersion: remote.version, ...marks})
      continue
    }

    const outcome = await reconcileFile(
      ctx,
      client,
      env.key,
      remote,
      c.sourceFile,
      imagesDirOf(c.sourceFile),
      c,
      lock.publishedAt,
    )
    if (outcome.kind === 'skip') keepAsIs.set(c.sourceFile, c)
    else if (outcome.kind === 'synced') {
      keepAsIs.set(c.sourceFile, {...c, title: outcome.title, confluenceVersion: outcome.version, ...outcome.marks})
    }
  }

  await pullNewRemotePages(client, entry, lock, keepAsIs, imagesDirOf)

  await refreshTargets(ctx, entry)
  return (await publishCode(ctx, entry, lock.confluencePageId, prevChildren, keepAsIs)) ?? lock
}

/** Pages créées côté Confluence sous le dossier depuis le dernier sync → tirées en local. */
async function pullNewRemotePages(
  client: ConfluenceClient,
  entry: SyncEntry,
  lock: PageState,
  keepAsIs: Map<string, LockChild>,
  imagesDirOf: (sourceFile: string) => string | undefined,
): Promise<void> {
  const rootId = lock.confluencePageId
  if (!rootId) return // glob plat : pas de conteneur Confluence à explorer
  const root = await getFolderRef(client, rootId)
  if (!root) return

  const known = new Set((lock.children ?? []).map((c) => c.confluencePageId))
  const descendants = await fetchFolderDescendants(client, rootId, root.type)
  const localPaths = folderLocalPaths(descendants, rootId, toPosixPath(entry.relPath).replace(/\/?$/, '/'))

  for (const d of descendants) {
    if (d.type === 'folder' || known.has(d.id)) continue
    const sourceFile = localPaths.get(d.id)!
    if (fileExists(path.resolve(PROJECT_ROOT, sourceFile))) {
      log.warning2(`"${d.title}" : nouvelle page Confluence mais ${sourceFile} existe déjà en local - non tirée.`)
      continue
    }
    const page = await client.pages.fetchPage(d.id)
    log.itemPulled({env: entry.env.key, title: page.title, dest: sourceFile})
    const md = await renderRemotePageToLocal(client, page, sourceFile, imagesDirOf(sourceFile))
    keepAsIs.set(sourceFile, {
      title: page.title,
      confluencePageId: page.id,
      sourceFile,
      confluenceUrl: pageUrl(entry.env.baseUrl, entry.env.spaceKey, page.id),
      ...(page.version !== undefined ? {confluenceVersion: page.version} : {}),
      ...docSourceMarks(md, imagesDirOf(sourceFile), sourceFile),
    })
  }
}
