// Sync d'une doc `maintainedIn: both` : diff local et diff Confluence depuis le dernier état du lock
// (version Confluence + empreinte du .md et de ses .drawio), merge 3-way si les deux ont bougé, une seule nouvelle
// version publiée. Base du merge = la version Confluence mémorisée, re-rendue en markdown (aucune copie locale de la doc).
// Les diagrammes .drawio et les médias sont repris entiers d'un côté ou de l'autre ; modifiés des deux côtés, leur
// conflit est porté par la page (cf. media-merge.ts). Résolution des conflits : sync-conflicts.ts.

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
import {hashBinary, LockChild, makeLockChild, PageState, SyncBase} from '../../services/lock/lock-file.js'
import {log} from '../../services/log/logger.js'
import {ConfirmInput} from '../../services/resolve-inputs.js'
import {threeWayMerge, toLf} from '../../services/merge/three-way.js'
import {fetchAttachmentText} from '../../services/confluence/attachments.js'
import {embeddedAttachments} from '../../services/conversion/shared/image-attachments.js'
import {peekPage, takePage} from '../shared/fetch-page.js'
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
import {drawioConflict, markMediaConflicts, mediaVersionCheck, planMediaMerge, takeTheirs} from './media-merge.js'
import {deleteRemote, publishCode, pullPageToLocal, roundTripMarkdown, SyncCtx} from './sync-actions.js'
import {
  applyResolution,
  collectConflict,
  docConflict,
  dropStashes,
  PendingConflict,
  resolvePending,
  skipUnresolvable,
} from './sync-conflicts.js'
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

/** Doc `both` présente en local et sur Confluence, à réconcilier. */
interface BothFile {
  client: ConfluenceClient
  envKey: string
  remote: ConfluencePage
  relPath: string
  imagesDir: string | undefined
  /** État du lock au dernier sync. */
  prev: SyncBase
  publishedAt: string | undefined
}

/**
 * Doc modifiée en local depuis le dernier sync, d'après l'empreinte `sourceHash` du .md et de ses .drawio (absente :
 * modifiée). Sert aussi à la pré-passe (conversion à blanc des seules docs à republier).
 */
export function sourceChanged(
  markdown: string,
  imagesDir: string | undefined,
  relPath: string,
  sourceHash: string | undefined,
): boolean {
  return !sourceHash || hashDocSource(markdown, imagesDir, relPath) !== sourceHash
}

/** Côté local : .md lu, version Confluence de référence (base du merge), modification depuis le dernier sync. */
async function localSide(
  f: BothFile,
): Promise<{local: string; baseVersion: number | undefined; localChanged: boolean}> {
  const local = readFile(path.resolve(PROJECT_ROOT, f.relPath))
  const baseVersion = f.prev.confluenceVersion ?? (await legacyBaseVersion(f.client, f.remote.id, f.publishedAt))
  // Empreinte du .md, de ses .drawio et de ses médias locaux : un diagramme ou une image modifiés seuls comptent
  // comme une modification locale.
  const localChanged =
    sourceChanged(local, f.imagesDir, f.relPath, f.prev.sourceHash) ||
    mediaDiffers(readMedia(referencedMedia(local, f.imagesDir, f.relPath)), f.prev.mediaHashes)
  return {local, baseVersion, localChanged}
}

/** Côté Confluence : modification depuis le dernier sync (page, diagrammes ou médias connus du lock). */
async function remoteSide(f: BothFile, baseVersion: number | undefined) {
  const {client, remote, prev} = f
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
    (remote.version ?? 0) !== baseVersion ||
    (await remoteDrawioChanged(remote.storageXml, prev.drawioHashes, (name) =>
      fetchAttachmentText(client.attachments, remote.id, name),
    )) ||
    mediaDiffers(await knownRemoteMedia(), prev.mediaHashes)
  return {check, knownRemoteMedia, remoteChanged}
}

/** Exécute `run` avec un dossier de travail jetable (rendus Confluence du merge), supprimé ensuite. */
async function inWorkDir<T>(run: (work: string) => Promise<T>): Promise<T> {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'codoc-merge-'))
  try {
    return await run(work)
  } finally {
    fs.rmSync(work, {recursive: true, force: true})
  }
}

/** Réconcilie un .md local existant avec sa page Confluence existante. */
async function reconcileFile(ctx: SyncCtx, f: BothFile): Promise<Outcome> {
  const {client, envKey, remote, relPath, imagesDir} = f
  const {local, baseVersion, localChanged} = await localSide(f)
  const {check, knownRemoteMedia, remoteChanged} = await remoteSide(f, baseVersion)
  const remoteVersion = remote.version ?? 0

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
  return inWorkDir((work) => mergeBothSides(ctx, f, local, baseVersion, work))
}

/**
 * Pré-passe : conflits du merge d'une doc relevés dans `pending`, rien n'est écrit. Seule une doc modifiée des deux
 * côtés peut en avoir (mêmes critères que reconcileFile).
 */
async function collectFileConflicts(ctx: SyncCtx, pending: PendingConflict[], f: BothFile): Promise<void> {
  const {local, baseVersion, localChanged} = await localSide(f)
  if (!localChanged) return
  if (!(await remoteSide(f, baseVersion)).remoteChanged) return
  await inWorkDir(async (work) => {
    const {conflict} = await planMerge(ctx, f, local, baseVersion, work, await renderTheirs(f, work))
    if (conflict && !skipUnresolvable(ctx, conflict)) collectConflict(pending, conflict)
  })
}

/** Version Confluence courante de la page rendue en markdown, ses diagrammes draw.io dans `work`/theirs. */
async function renderTheirs(f: BothFile, work: string): Promise<{theirs: string; theirsDir: string}> {
  const theirsDir = path.join(work, 'theirs')
  return {theirs: await renderRemotePageMarkdown(f.client, f.remote, f.relPath, f.imagesDir, theirsDir), theirsDir}
}

/**
 * Merge d'une doc modifiée des deux côtés, sans rien écrire hors de `work` : .md fusionné en 3-way (base = version
 * Confluence `baseVersion` re-rendue) ; .drawio et médias repris entiers d'un côté ou de l'autre (base = empreintes du
 * lock : Confluence ne sert que la dernière version d'une pièce jointe). Modifiés des deux côtés, ils deviennent des
 * conflits de la page (`conflict`).
 */
async function planMerge(
  ctx: SyncCtx,
  f: BothFile,
  local: string,
  baseVersion: number | undefined,
  work: string,
  {theirs, theirsDir}: {theirs: string; theirsDir: string},
) {
  const {client, remote, relPath, imagesDir, prev} = f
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
  // Côté local mis dans la forme des rendus Confluence (base et theirs) : seules les vraies modifications diffèrent.
  const ours = samePage ? local : await roundTripLocal(ctx, f, local, path.join(work, 'ours'))
  const merged = samePage
    ? {text: local, conflicts: 0}
    : toLf(theirs) === toLf(ours)
      ? {text: theirs, conflicts: 0}
      : await threeWayMerge(ours, base, theirs)
  const marked = markMediaConflicts(merged.text, [
    ...diagrams.conflicts.map((name) => drawioConflict(name, absImagesDir!, theirsDir)),
    ...media.conflicts,
  ])
  const abs = path.resolve(PROJECT_ROOT, relPath)
  const conflict = docConflict({abs, relPath, ours, base, theirs, textConflicts: merged.conflicts, marked})
  return {abs, theirs, theirsDir, absImagesDir, diagrams, media, marked, conflict}
}

/**
 * Local et Confluence modifiés depuis le dernier sync : merge (cf. planMerge), conflits résolus (cf.
 * sync-conflicts.ts), puis .md, .drawio et médias écrits en local.
 */
async function mergeBothSides(
  ctx: SyncCtx,
  f: BothFile,
  local: string,
  baseVersion: number | undefined,
  work: string,
): Promise<Outcome> {
  const {client, remote, relPath, imagesDir} = f
  const rendered = await renderTheirs(f, work)
  if (baseVersion === undefined) {
    log.warning2(`${relPath} : version de référence Confluence introuvable - merge sans ancêtre commun.`)
  }
  const {abs, theirs, theirsDir, absImagesDir, diagrams, media, marked, conflict} = await planMerge(
    ctx,
    f,
    local,
    baseVersion,
    work,
    rendered,
  )
  if (conflict && skipUnresolvable(ctx, conflict)) return {kind: 'skip'}

  let text = marked.text
  // Médias en conflit pour lesquels la version locale reste (seule ou avec la version Confluence) : à publier.
  let keptMedia = 0
  if (conflict) {
    const resolved = await applyResolution(ctx, conflict)
    if (resolved === undefined) return {kind: 'skip'}
    text = resolved.text
    keptMedia = resolved.keptMedia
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

/**
 * .md local passé par markdown → storage → markdown (cf. roundTripMarkdown). Doc hors des cibles du sync ou
 * conversion en échec → .md tel quel (le merge reste possible, avec les écarts de forme).
 */
async function roundTripLocal(ctx: SyncCtx, f: BothFile, local: string, writeDir: string): Promise<string> {
  const {client, envKey, remote, relPath} = f
  const file = toPosixPath(relPath)
  const target = [...ctx.codeTargetsByCodocId.values()]
    .flat()
    .find((t) => t.env.key === envKey && toPosixPath(t.sourceFile) === file)
  if (!target) return local
  try {
    return await roundTripMarkdown(ctx, client, {...target, markdown: local}, remote, writeDir)
  } catch (error) {
    log.warning4(`${relPath} : mise en forme Confluence du .md impossible (${(error as Error).message}) - merge sur le .md brut.`)
    return local
  }
}

/** Docs suivies d'une entrée `both` : la page, ou les pages (hors sous-dossiers) du dossier / glob. */
export function bothDocs(
  entry: SyncEntry,
  lock: PageState,
): Array<{relPath: string; title: string; imagesDir?: string; base: SyncBase; pageId: string}> {
  if (entry.kind === 'page')
    return [{relPath: entry.relPath, title: lock.title, imagesDir: entry.imagesDir, base: lock, pageId: lock.confluencePageId}]
  return (lock.children ?? [])
    .filter((c) => !c.isFolder)
    .map((c) => ({
      relPath: c.sourceFile,
      title: c.title,
      imagesDir: entry.imagesDir ? imagesDirForPage(entry.imagesDir, entry.relPath, c.sourceFile) : undefined,
      base: c,
      pageId: c.confluencePageId,
    }))
}

/** Situation d'une doc `both` suivie : présente des deux côtés, absente des deux, ou supprimée d'un seul côté. */
export type BothDocCase =
  | {kind: 'gone'}
  | {kind: 'present'; remote: ConfluencePage}
  /** Page supprimée de Confluence : supprimer aussi la doc locale ? (sinon page recréée) */
  | {kind: 'remoteDeleted'; decision: ConfirmInput}
  /** .md supprimé en local : supprimer aussi la page ? (sinon doc locale régénérée) */
  | {kind: 'localDeleted'; remote: ConfluencePage; decision: ConfirmInput}

/**
 * Classe une doc `both` (`remote` : sa page, absente si supprimée), question comprise : mêmes libellés en pré-passe
 * et à l'application, la réponse mémorisée est réutilisée. `title` : titre affiché dans la question.
 */
export function bothDocCase(
  remote: ConfluencePage | undefined,
  localExists: boolean,
  title: string,
  relPath: string,
): BothDocCase {
  if (!remote) {
    return localExists
      ? {kind: 'remoteDeleted', decision: syncDecisions.bothRemoteDeleted(title, relPath)}
      : {kind: 'gone'}
  }
  if (!localExists) return {kind: 'localDeleted', remote, decision: syncDecisions.bothLocalDeleted(title, relPath)}
  return {kind: 'present', remote}
}

/**
 * Pré-passe du sync interactif, comme git : toutes les docs `both` suivies (pages et pages des dossiers) sont analysées,
 * leurs conflits relevés puis résolus en une fois, avant toute modification ; les résolutions sont ensuite appliquées
 * doc par doc. Retourne false si la résolution a été abandonnée (sync à annuler : rien n'a été modifié).
 */
export async function resolveAllConflicts(
  ctx: SyncCtx,
  matched: Array<{entry: SyncEntry; lock: PageState}>,
): Promise<boolean> {
  ctx.resolutions = new Map()
  const pending: PendingConflict[] = []
  try {
    for (const {entry, lock} of matched) {
      if (entry.maintainedIn !== 'both') continue
      const client = await ctx.registry.connect(entry.env)
      for (const d of bothDocs(entry, lock)) {
        if (!fileExists(path.resolve(PROJECT_ROOT, d.relPath))) continue
        const remote = await peekPage(ctx.pages, client, entry.env.key, d.pageId)
        if (!remote) continue
        const {relPath, imagesDir, base: prev} = d
        const f = {client, envKey: entry.env.key, remote, relPath, imagesDir, prev, publishedAt: lock.publishedAt}
        await collectFileConflicts(ctx, pending, f)
      }
    }
    return await resolvePending(ctx, pending)
  } finally {
    dropStashes(pending)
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
  const remote = await takePage(ctx.pages, client, entry.env.key, cpid)
  const title = remote?.title ?? lock.title
  const side = bothDocCase(remote, localExists, title, entry.relPath)

  if (side.kind === 'gone') {
    log.warning2(`"${title}" : absente en local et sur Confluence - conservée dans le lock.`)
    return lock
  }
  if (side.kind === 'remoteDeleted') {
    if (await ctx.confirm(side.decision)) {
      removePath(entry.localPath)
      log.itemCleaned(`Doc locale supprimée : ${entry.relPath}`)
      return null
    }
    await refreshTargets(ctx, entry)
    return (await publishCode(ctx, entry)) ?? lock
  }
  if (side.kind === 'localDeleted') {
    if (await ctx.confirm(side.decision)) {
      await deleteRemote(client, lock)
      log.itemDeleted({env: entry.env.key, title})
      return null
    }
    log.itemPulled({env: entry.env.key, title, dest: entry.relPath})
    return pullPageToLocal(ctx, entry, client, cpid)
  }

  const outcome = await reconcileFile(ctx, {
    client,
    envKey: entry.env.key,
    remote: side.remote,
    relPath: entry.relPath,
    imagesDir: entry.imagesDir,
    prev: lock,
    publishedAt: lock.publishedAt,
  })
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
    const page = await takePage(ctx.pages, client, env.key, c.confluencePageId)
    // Titre Confluence d'abord, comme la pré-passe : sinon une page renommée reposerait la question déjà répondue.
    const side = bothDocCase(page, localExists, page?.title ?? c.title, c.sourceFile)

    if (side.kind === 'gone') continue // disparue des deux côtés → retirée du lock
    if (side.kind === 'remoteDeleted') {
      if (await ctx.confirm(side.decision)) {
        removePath(abs)
        log.itemCleaned(`Doc locale supprimée : ${c.sourceFile}`)
      }
      continue // sinon republiée (nouvelle page) par publishCode
    }
    const {remote} = side
    if (side.kind === 'localDeleted') {
      if (await ctx.confirm(side.decision)) continue // supprimée par publishCode
      log.itemPulled({env: env.key, title: remote.title, dest: c.sourceFile})
      const md = await renderRemotePageToLocal(client, remote, c.sourceFile, imagesDirOf(c.sourceFile))
      const marks = docSourceMarks(md, imagesDirOf(c.sourceFile), c.sourceFile)
      keepAsIs.set(c.sourceFile, {...c, title: remote.title, confluenceVersion: remote.version, ...marks})
      continue
    }

    const outcome = await reconcileFile(ctx, {
      client,
      envKey: env.key,
      remote,
      relPath: c.sourceFile,
      imagesDir: imagesDirOf(c.sourceFile),
      prev: c,
      publishedAt: lock.publishedAt,
    })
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
    keepAsIs.set(
      sourceFile,
      makeLockChild({
        pageId: page.id,
        title: page.title,
        sourceFile,
        url: pageUrl(entry.env.baseUrl, entry.env.spaceKey, page.id),
        confluenceVersion: page.version,
        ...docSourceMarks(md, imagesDirOf(sourceFile), sourceFile),
      }),
    )
  }
}
