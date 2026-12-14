import {createHash} from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import {PROJECT_ROOT, STATE_FILE} from '../../config/codoc-paths.js'
import {CODOC_VERSION, compareVersions} from '../../config/codoc-version.js'
import {pendingMigrations} from '../conversion/markdown-migrations.js'
import {fileExists, readFile, toPosixPath, writeFile} from '../files-service.js'
import {log} from '../log/logger.js'
import {MaintainedIn} from '../../types/codoc-types.js'

/** Dernier état synchronisé d'une page ou d'un enfant de dossier : base du merge 3-way au prochain `sync`. */
export interface SyncBase {
  /** Version Confluence de la page juste après le dernier publish/pull/sync - base du merge 3-way. */
  confluenceVersion?: number
  /** Empreinte du .md local (et de ses .drawio) au même instant - détecte une modification locale sans en garder de copie. */
  sourceHash?: string
  /** Empreinte de chaque .drawio local au même instant (nom → hash) - base du merge des diagrammes draw.io. */
  drawioHashes?: Record<string, string>
  /** Empreinte de chaque autre pièce jointe locale référencée (image, vidéo… nom → hash) - base du merge des médias. */
  mediaHashes?: Record<string, string>
  /** Version Confluence de chaque pièce jointe de `mediaHashes` au même instant (nom → version) - un média dont la
   * version n'a pas bougé n'est pas retéléchargé au sync. */
  mediaVersions?: Record<string, number>
}

const SYNC_BASE_KEYS = ['confluenceVersion', 'sourceHash', 'drawioHashes', 'mediaHashes', 'mediaVersions'] as const satisfies readonly (keyof SyncBase)[]

/** Champs de `SyncBase` renseignés dans `m` (le lock ne garde pas de clé vide).
 * Ex. `syncBaseFields({title: "x", sourceHash: "h", drawioHashes: undefined})` → `{sourceHash: "h"}` */
export function syncBaseFields(m: SyncBase): SyncBase {
  return Object.fromEntries(SYNC_BASE_KEYS.flatMap((k) => (m[k] !== undefined ? [[k, m[k]]] : [])))
}

export interface PageState extends SyncBase {
  confluencePageId: string
  environment: string
  title: string
  confluenceUrl?: string
  sourceFile: string
  publishedAt: string
  maintainedIn: MaintainedIn
  isFolder?: boolean
  children?: LockChild[]
}

export interface LockChild extends SyncBase {
  title: string
  confluencePageId: string
  sourceFile: string
  isFolder?: boolean
  confluenceUrl?: string
}

/** Dernier import d'un ticket Jira (`codoc jira pull`) : sert à ne régénérer que ce qui a changé. */
export interface JiraIssueState {
  /** Lot `jira.issues` qui a importé le ticket (son codocId, sinon son `path`). */
  entry: string
  /** .md du ticket (convention `sourceFile` : POSIX, relatif à la racine du projet). */
  sourceFile: string
  /** Date `updated` Jira lors de l'import. */
  updated: string
  /** Empreinte du .md écrit - détecte une modification locale (écrasée au prochain import). */
  hash: string
  /** Version du format de rendu (`JIRA_RENDER_VERSION`). */
  format: number
  /** Pièces jointes téléchargées : chemin POSIX relatif à la racine → id Jira de la pièce jointe. */
  attachments?: Record<string, string>
}

export interface PublishState {
  /** Version de codoc du format des .md suivis (cf. local-docs-migration et `codoc migrate`). */
  codocVersion?: string
  lastPublished: string
  pages: Record<string, PageState>
  /** Tickets Jira importés, par clé (ex. `DEP-918`). */
  jiraIssues?: Record<string, JiraIssueState>
}

let cache: PublishState | undefined

export function loadPublishState(): PublishState {
  if (cache) return cache
  if (!fileExists(STATE_FILE)) {
    // Nouveau lock : les .md qu'il suivra seront générés par la version courante.
    cache = {codocVersion: CODOC_VERSION, lastPublished: '', pages: {}}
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

/**
 * Version de codoc à écrire dans le lock : la version courante seulement si aucune migration n'est en attente depuis
 * l'ancienne. Un lock dont les .md sont à un format antérieur le reste jusqu'à `codoc migrate` ; une version plus
 * récente n'est jamais rétrogradée.
 */
function withVersionStamp(input: PublishState): PublishState {
  const {codocVersion: v, ...rest} = input
  const stamp = !pendingMigrations(v).length && (!v || compareVersions(v, CODOC_VERSION) < 0)
  return stamp ? {codocVersion: CODOC_VERSION, ...rest} : input
}

export function savePublishState(input: PublishState): void {
  const state = withVersionStamp(input)
  cache = state
  // Fichier temporaire puis renommage : une interruption ne laisse jamais un lock tronqué.
  const tmp = `${STATE_FILE}.tmp`
  writeFile(tmp, JSON.stringify(state, null, 2) + '\n')
  fs.renameSync(tmp, STATE_FILE)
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
} & SyncBase): PageState {
  return {
    confluencePageId: p.pageId,
    environment: p.environment,
    title: p.title,
    confluenceUrl: p.url,
    sourceFile: p.sourceFile,
    publishedAt: p.publishedAt,
    maintainedIn: p.maintainedIn,
    ...(p.isFolder ? {isFolder: true} : {}),
    ...syncBaseFields(p),
  }
}

/** Enfant de dossier pour le lock (mêmes conventions que `makePageState` : pas de clé vide). */
export function makeLockChild(
  p: {pageId: string; title: string; url?: string; sourceFile: string; isFolder?: boolean} & SyncBase,
): LockChild {
  return {
    title: p.title,
    confluencePageId: p.pageId,
    sourceFile: p.sourceFile,
    ...(p.isFolder ? {isFolder: true} : {}),
    confluenceUrl: p.url,
    ...syncBaseFields(p),
  }
}

// Empreinte d'un .md, insensible aux fins de ligne (CRLF/LF).
// Ex. `hashContent("a\r\nb") === hashContent("a\nb")`
export function hashContent(markdown: string): string {
  return createHash('sha256').update(markdown.replace(/\r\n/g, '\n')).digest('hex').slice(0, 16)
}

/** Empreinte d'un fichier binaire (image, vidéo…). */
export function hashBinary(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex').slice(0, 16)
}

/** Fichier local publié sur `envKey` sous la page `pageId` (page ou enfant de dossier), sinon undefined. */
export function findSourceByPageId(lock: PublishState, envKey: string, pageId: string): string | undefined {
  for (const p of Object.values(lock.pages)) {
    if (p.environment !== envKey) continue
    if (p.confluencePageId === pageId) return p.sourceFile
    const child = p.children?.find((c) => c.confluencePageId === pageId)
    if (child) return child.sourceFile
  }
  return undefined
}
