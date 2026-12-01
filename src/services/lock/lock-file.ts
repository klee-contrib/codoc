import {createHash} from 'node:crypto'
import path from 'node:path'

import {PROJECT_ROOT, STATE_FILE} from '../../config/codoc-paths.js'
import {fileExists, readFile, toPosixPath, writeFile} from '../files-service.js'
import {log} from '../log/logger.js'
import {MaintainedIn} from '../../types/codoc-types.js'

export interface PageState {
  confluencePageId: string
  environment: string
  title: string
  confluenceUrl?: string
  sourceFile: string
  publishedAt: string
  maintainedIn: MaintainedIn
  isFolder?: boolean
  children?: LockChild[]
  /** Version Confluence de la page juste après le dernier publish/pull/sync - base du merge 3-way. */
  confluenceVersion?: number
  /** Empreinte du .md local (et de ses .drawio) au même instant - détecte une modification locale sans en garder de copie. */
  sourceHash?: string
  /** Empreinte de chaque .drawio local au même instant (nom → hash) - base du merge des diagrammes draw.io. */
  drawioHashes?: Record<string, string>
}

export interface LockChild {
  title: string
  confluencePageId: string
  sourceFile: string
  isFolder?: boolean
  confluenceUrl?: string
  confluenceVersion?: number
  sourceHash?: string
  drawioHashes?: Record<string, string>
}

export interface PublishState {
  lastPublished: string
  pages: Record<string, PageState>
}

let cache: PublishState | undefined

export function loadPublishState(): PublishState {
  if (cache) return cache
  if (!fileExists(STATE_FILE)) {
    cache = {lastPublished: '', pages: {}}
    return cache
  }
  try {
    const raw = readFile(STATE_FILE)
    cache = JSON.parse(raw) as PublishState
    return cache
  } catch {
    log.warning0('codoc.lock illisible - état précédent ignoré.')
    cache = {lastPublished: '', pages: {}}
    return cache
  }
}

export function savePublishState(state: PublishState): void {
  cache = state
  writeFile(STATE_FILE, JSON.stringify(state, null, 2) + '\n')
}

export interface LockedRef {
  confluencePageId: string
  confluenceUrl?: string
  title: string
}

/**
 * Chemin local (absolu, ou relatif au dossier courant) → convention `sourceFile` du lock : POSIX,
 * relatif à PROJECT_ROOT, sans suffixe glob/dossier (`/**`, `/*`, `/`).
 * Ex. `toSourceFile("doc\\bl\\")` → `"doc/bl"`, `toSourceFile("doc/bl/**")` → `"doc/bl"`.
 */
export function toSourceFile(localPath: string, root: string = PROJECT_ROOT): string {
  const withoutGlob = localPath.replace(/[\\/]\*{1,2}$/, '')
  return toPosixPath(path.relative(root, path.resolve(root, withoutGlob)))
}

interface LockedEntry {
  environment: string
  ref: PageState | LockChild
}

/** Pages (ou enfants de dossier) du lock publiées pour ce `sourceFile`, une par environnement. */
function lockedEntries(lock: PublishState, sourceFile: string): LockedEntry[] {
  const out: LockedEntry[] = []
  for (const p of Object.values(lock.pages)) {
    const ref = p.sourceFile === sourceFile ? p : p.children?.find((c) => c.sourceFile === sourceFile)
    if (ref) out.push({environment: p.environment, ref})
  }
  return out
}

export function findLockedRef(lock: PublishState, envKey: string, sourceFile: string): LockedRef | undefined {
  const entry = lockedEntries(lock, sourceFile).find((e) => e.environment === envKey)
  if (!entry) return undefined
  const {confluencePageId, confluenceUrl, title} = entry.ref
  return {confluencePageId, confluenceUrl, title}
}

export interface LockedUrl {
  environment: string
  title: string
  confluenceUrl: string
}

/**
 * Service unique « doc locale → URL Confluence » : URLs des pages publiées pour un fichier/dossier
 * local (`sourceFile`, cf. `toSourceFile`), une par environnement (ou seulement `envKey`), sans doublon.
 * Exposé en CLI par `codoc get-url-from <chemin>`.
 */
export function findLockedUrls(lock: PublishState, sourceFile: string, envKey?: string): LockedUrl[] {
  const out: LockedUrl[] = []
  for (const {environment, ref} of lockedEntries(lock, sourceFile)) {
    if (envKey && environment !== envKey) continue
    if (!ref.confluenceUrl || out.some((u) => u.confluenceUrl === ref.confluenceUrl)) continue
    out.push({environment, title: ref.title, confluenceUrl: ref.confluenceUrl})
  }
  return out
}

export function makePageState(p: {
  pageId: string
  environment: string
  title: string
  url?: string
  sourceFile: string
  maintainedIn: MaintainedIn
  publishedAt: string
  isFolder?: boolean
  confluenceVersion?: number
  sourceHash?: string
  drawioHashes?: Record<string, string>
}): PageState {
  return {
    confluencePageId: p.pageId,
    environment: p.environment,
    title: p.title,
    confluenceUrl: p.url,
    sourceFile: p.sourceFile,
    publishedAt: p.publishedAt,
    maintainedIn: p.maintainedIn,
    ...(p.isFolder ? {isFolder: true} : {}),
    ...(p.confluenceVersion !== undefined ? {confluenceVersion: p.confluenceVersion} : {}),
    ...(p.sourceHash ? {sourceHash: p.sourceHash} : {}),
    ...(p.drawioHashes ? {drawioHashes: p.drawioHashes} : {}),
  }
}

// Empreinte d'un .md, insensible aux fins de ligne (CRLF/LF).
// Ex. `hashContent("a\r\nb") === hashContent("a\nb")`
export function hashContent(markdown: string): string {
  return createHash('sha256').update(markdown.replace(/\r\n/g, '\n')).digest('hex').slice(0, 16)
}
