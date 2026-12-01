// Sync d'une doc `maintainedIn: both` : diff local et diff Confluence depuis le dernier état du lock
// (version Confluence + empreinte du .md et de ses .drawio), merge 3-way si les deux ont bougé, une seule nouvelle
// version publiée. Base du merge = la version Confluence mémorisée, re-rendue en markdown (aucune copie locale de la doc).
// Les diagrammes .drawio sont repris entiers d'un côté ou de l'autre (cf. drawio-merge.ts).

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {ConfluencePage} from '../../clients/confluence/clients/pages-client.js'
import {ConfluenceClient} from '../../clients/confluence/confluence-client.js'
import {pageUrl} from '../../clients/confluence/utils/confluence-url.js'
import {syncDecisions} from '../../config/codoc-inputs.js'
import {PROJECT_ROOT} from '../../config/codoc-paths.js'
import {getFolderRef} from '../../services/confluence/folders.js'
import {fileExists, readFile, removePath, toPosixPath, writeFile} from '../../services/files-service.js'
import {LockChild, PageState} from '../../services/lock/lock-file.js'
import {log} from '../../services/log/logger.js'
import {resolveConflicts, resolveMergeTool} from '../../services/merge/merge-tool.js'
import {threeWayMerge} from '../../services/merge/three-way.js'
import {fetchAttachmentText} from '../../services/confluence/attachments.js'
import {fetchPageOrUndefined} from '../shared/fetch-page.js'
import {expandDocEntry} from '../shared/list-documents.js'
import {docSourceMarks, DocSourceMarks, hashDocSource} from '../shared/local-drawio-files.js'
import {fetchFolderDescendants, folderLocalPaths, imagesDirForPage} from '../shared/pull-folder.js'
import {
  downloadRemotePageImages,
  renderRemotePageMarkdown,
  renderRemotePageToLocal,
} from '../shared/render-remote-page.js'
import {planDrawioMerge, remoteDrawioChanged, takeTheirsDrawio} from './drawio-merge.js'
import {deleteRemote, publishCode, pullPageToLocal, SyncCtx} from './sync-actions.js'
import {SyncEntry} from './sync-entries.js'

/** Dernier état synchronisé d'un fichier (entrée de lock page, ou enfant de dossier). */
interface SyncedMarks {
  confluenceVersion?: number
  sourceHash?: string
  drawioHashes?: Record<string, string>
}

type Outcome =
  /** Local et Confluence identiques après coup : seul le lock est rafraîchi. */
  | {kind: 'synced'; version: number; marks: DocSourceMarks; title: string}
  /** Le .md local (éventuellement fusionné) doit être publié. */
  | {kind: 'publish'}
  /** Conflit non résolu : rien n'est touché, le lock reste tel quel. */
  | {kind: 'skip'}

const toLf = (s: string) => s.replace(/\r\n/g, '\n')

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
  prev: SyncedMarks,
  publishedAt: string | undefined,
): Promise<Outcome> {
  const abs = path.resolve(PROJECT_ROOT, relPath)
  const local = readFile(abs)
  const remoteVersion = remote.version ?? 0
  const baseVersion = prev.confluenceVersion ?? (await legacyBaseVersion(client, remote.id, publishedAt))

  // Empreinte du .md et de ses .drawio locaux : un diagramme modifié seul compte comme une modification locale.
  const localChanged = !prev.sourceHash || hashDocSource(local, imagesDir) !== prev.sourceHash
  // Version de page inchangée : un diagramme peut tout de même avoir été modifié sur Confluence (pièce jointe seule).
  const remoteChanged =
    baseVersion === undefined ||
    remoteVersion !== baseVersion ||
    (await remoteDrawioChanged(remote.storageXml, prev.drawioHashes, (name) =>
      fetchAttachmentText(client.attachments, remote.id, name),
    ))

  if (!localChanged && !remoteChanged) {
    log.itemKept(`Inchangée : ${relPath}`)
    return {kind: 'synced', version: remoteVersion, marks: docSourceMarks(local, imagesDir), title: remote.title}
  }
  if (!remoteChanged) return {kind: 'publish'}
  if (!localChanged) {
    log.itemPulled({env: envKey, title: remote.title, dest: relPath})
    const md = await renderRemotePageToLocal(client, remote, relPath, imagesDir)
    return {kind: 'synced', version: remoteVersion, marks: docSourceMarks(md, imagesDir), title: remote.title}
  }

  // Modifiée des deux côtés → merge 3-way. Rendus Confluence (version courante et base) dans un dossier jetable :
  // un .drawio local n'est remplacé qu'après comparaison à son empreinte au dernier sync (cf. planDrawioMerge).
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'codoc-merge-'))
  try {
    return await mergeBothSides(ctx, client, remote, relPath, imagesDir, local, baseVersion, prev.drawioHashes, work)
  } finally {
    fs.rmSync(work, {recursive: true, force: true})
  }
}

/**
 * Local et Confluence modifiés depuis le dernier sync : merge 3-way du .md (base = version Confluence `baseVersion`
 * re-rendue) et choix diagramme par diagramme des .drawio (base = empreintes `baseDrawioHashes` du lock : Confluence
 * ne sert que la dernière version d'une pièce jointe, les diagrammes du rendu de base sont ignorés).
 */
async function mergeBothSides(
  ctx: SyncCtx,
  client: ConfluenceClient,
  remote: ConfluencePage,
  relPath: string,
  imagesDir: string | undefined,
  local: string,
  baseVersion: number | undefined,
  baseDrawioHashes: Record<string, string> | undefined,
  work: string,
): Promise<Outcome> {
  const abs = path.resolve(PROJECT_ROOT, relPath)
  const theirsDir = path.join(work, 'theirs')
  const theirs = await renderRemotePageMarkdown(client, remote, relPath, imagesDir, theirsDir)
  if (baseVersion === undefined) {
    log.warning2(`${relPath} : version de référence Confluence introuvable - merge sans ancêtre commun.`)
  }
  // Même version de page : seuls des diagrammes ont bougé sur Confluence, le .md local est gardé tel quel.
  const samePage = baseVersion !== undefined && baseVersion === remote.version
  const base = samePage
    ? theirs
    : await renderBase(client, remote.id, baseVersion, relPath, imagesDir, path.join(work, 'base'))
  const absImagesDir = imagesDir ? path.resolve(PROJECT_ROOT, imagesDir) : undefined
  const diagrams = absImagesDir
    ? planDrawioMerge(absImagesDir, theirsDir, baseDrawioHashes)
    : {take: [], keep: [], conflicts: []}
  const merged =
    samePage || toLf(theirs) === toLf(local) ? {text: local, conflicts: 0} : await threeWayMerge(local, base, theirs)

  if ((merged.conflicts > 0 || diagrams.conflicts.length > 0) && !(ctx.interactive ?? Boolean(process.stdin.isTTY))) {
    const what = [
      ...(merged.conflicts > 0 ? [`${merged.conflicts} conflit(s)`] : []),
      ...(diagrams.conflicts.length > 0 ? [`${diagrams.conflicts.length} diagramme(s) modifié(s) des deux côtés`] : []),
    ]
    log.warning2(
      `[CONFLIT] ${relPath} : ${what.join(', ')} local/Confluence - ignorée (relance \`codoc sync\` en interactif).`,
    )
    return {kind: 'skip'}
  }
  for (const name of diagrams.conflicts) {
    const keepLocal = await ctx.confirm(syncDecisions.bothDrawioConflict(relPath, `${toPosixPath(imagesDir!)}/${name}`))
    ;(keepLocal ? diagrams.keep : diagrams.take).push(name)
  }

  let text = merged.text
  if (merged.conflicts > 0) {
    writeFile(abs, text)
    const resolved = await resolveConflicts({
      tool: await resolveMergeTool(ctx.config.mergeTool),
      absMerged: abs,
      relPath,
      localText: local,
      baseText: base,
      remoteText: theirs,
      conflicts: merged.conflicts,
    })
    if (resolved === undefined) {
      log.itemKept(`Merge abandonné : ${relPath} (local et Confluence inchangés)`)
      return {kind: 'skip'}
    }
    text = resolved
  } else {
    log.success4(`[MERGE] ${relPath} : modifications locales et Confluence fusionnées sans conflit.`)
  }

  if (text !== local) writeFile(abs, text)
  for (const name of diagrams.take) takeTheirsDrawio(name, theirsDir, absImagesDir!)
  await downloadRemotePageImages(client, remote, imagesDir)
  if (toLf(text) === toLf(theirs) && diagrams.keep.length === 0) {
    return {kind: 'synced', version: remote.version ?? 0, marks: docSourceMarks(text, imagesDir), title: remote.title}
  }
  return {kind: 'publish'}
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
      const marks = docSourceMarks(md, imagesDirOf(c.sourceFile))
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
      ...docSourceMarks(md, imagesDirOf(sourceFile)),
    })
  }
}
