// Audit de fidélité de la conversion : pour chaque page Confluence ciblée, simule le pull (.md) puis le
// publish et mesure ce qui serait perdu ou modifié. Lecture seule : rien n'est écrit dans Confluence ni dans les docs.

import path from 'path'

import {ConfluencePage} from '../../clients/confluence/clients/pages-client.js'
import {ConfluenceClient} from '../../clients/confluence/confluence-client.js'
import {pageUrl} from '../../clients/confluence/utils/confluence-url.js'
import {getCodocConfig, onlySingleEnv} from '../../config/codoc-config.js'
import {auditStorageRoundTrip, RoundTripAudit} from '../../services/conversion/fidelity/round-trip.js'
import {getDefaultBranch} from '../../services/git/default-branch.js'
import {toPosixPath} from '../../services/files-service.js'
import {findLockedRef, loadPublishState, PublishState} from '../../services/lock/lock-file.js'
import {slugify} from '../../services/slugify.js'
import {AppConfig, ConfluenceConfig, MaintainedIn} from '../../types/codoc-types.js'
import {EnvRegistry} from '../shared/confluence-client-registry.js'
import {matchEnvByDomain, selectEnvs} from '../shared/env-select.js'
import {parsePageUrl} from '../shared/parse-page-url.js'
import {fetchFolderDescendants, folderLocalPaths, imagesDirForPage} from '../shared/pull-folder.js'
import {imgRelPathFor} from '../shared/render-remote-page.js'

export interface AuditConversionOptions {
  /** URL d'une page ou d'un dossier Confluence ; absente = toutes les pages suivies dans `codoc.lock`. */
  url?: string
  env?: string
  /** Avec une URL de page : audite aussi ses sous-pages. */
  recursive?: boolean
  /** Dossier d'images supposé pour les pages hors `codoc.yaml` (comme `pull --images-dir`). */
  imagesDir?: string
  onPage?: (page: AuditedPage | AuditFailure, index: number, total: number) => void
}

export interface AuditedPage {
  env: string
  pageId: string
  title: string
  url: string
  /** .md que produirait le pull (chemin suivi dans le lock, sinon chemin dérivé du titre). */
  sourceFile: string
  maintainedIn?: MaintainedIn
  audit: RoundTripAudit
}

export interface AuditFailure {
  env: string
  pageId: string
  title?: string
  error: string
}

export interface AuditConversionResult {
  pages: AuditedPage[]
  failures: AuditFailure[]
}

export const isAuditFailure = (p: AuditedPage | AuditFailure): p is AuditFailure => 'error' in p

interface AuditTarget {
  env: ConfluenceConfig
  pageId: string
  title?: string
  sourceFile: string
  imagesDir?: string
  generateSummary: boolean
  maintainedIn?: MaintainedIn
  /** Page déjà récupérée (racine d'une URL). */
  page?: ConfluencePage
}

const DEFAULT_IMAGES_DIR = 'doc/img'

/** Pages suivies dans le lock (pages simples + enfants des dossiers), avec leur réglage `codoc.yaml`. */
function lockTargets(config: AppConfig, lock: PublishState, envs: ConfluenceConfig[]): AuditTarget[] {
  const out: AuditTarget[] = []
  for (const [codocId, p] of Object.entries(lock.pages)) {
    const env = envs.find((e) => e.key === p.environment)
    if (!env) continue
    const doc = config.docs.find((d) => d.codocId === codocId)
    const base = {env, maintainedIn: doc?.maintainedIn ?? p.maintainedIn, generateSummary: doc?.generateSummary ?? true}
    // Sans id (doc jamais publiée) : rien à auditer.
    if (!p.isFolder && p.confluencePageId) {
      out.push({...base, pageId: p.confluencePageId, title: p.title, sourceFile: p.sourceFile, imagesDir: doc?.imagesDir})
    }
    const folderBase = p.isFolder ? p.sourceFile : path.posix.dirname(toPosixPath(p.sourceFile))
    for (const c of p.children ?? []) {
      if (c.isFolder || !c.confluencePageId) continue
      const imagesDir = doc?.imagesDir ? imagesDirForPage(doc.imagesDir, folderBase, c.sourceFile) : undefined
      out.push({...base, pageId: c.confluencePageId, title: c.title, sourceFile: c.sourceFile, imagesDir})
    }
  }
  return out
}

function envForUrl(config: AppConfig, domain: string, envKey?: string): ConfluenceConfig {
  if (envKey) return selectEnvs(config, envKey)[0]
  const envs = config.atlassian.environments
  const env = matchEnvByDomain(envs, domain) ?? onlySingleEnv(envs)
  if (!env) {
    throw new Error(`Aucun environnement Confluence ne correspond à "${domain}" : précise --env (${envs.map((e) => e.key).join(', ')}).`)
  }
  return env
}

/** Cibles d'une URL : la page (et ses sous-pages si `recursive`) ou toutes les pages d'un dossier. */
async function urlTargets(
  client: ConfluenceClient,
  env: ConfluenceConfig,
  known: Map<string, AuditTarget>,
  opts: AuditConversionOptions & {url: string},
): Promise<AuditTarget[]> {
  const {pageId, isFolder} = parsePageUrl(opts.url)
  const imagesDir = opts.imagesDir ?? DEFAULT_IMAGES_DIR
  // Page hors lock : chemin et dossier d'images qu'utiliserait un `pull` par défaut.
  const guess = (id: string, title: string | undefined, sourceFile: string, page?: ConfluencePage): AuditTarget =>
    known.get(id) ?? {
      env,
      pageId: id,
      title,
      sourceFile,
      imagesDir: imagesDir ? imagesDirForPage(imagesDir, 'doc', sourceFile) : undefined,
      generateSummary: true,
      page,
    }

  const targets: AuditTarget[] = []
  let localFolder = 'doc/'
  if (!isFolder) {
    const root = await client.pages.fetchPage(pageId)
    const rootTarget = guess(pageId, root.title, `doc/${slugify(root.title)}.md`, root)
    targets.push({...rootTarget, page: root})
    if (!opts.recursive) return targets
    localFolder = `${rootTarget.sourceFile.replace(/\.md$/, '')}/`
  }

  const descendants = await fetchFolderDescendants(client, pageId, isFolder ? 'folder' : 'page')
  const localPaths = folderLocalPaths(descendants, pageId, localFolder)
  for (const d of descendants) {
    if (d.type !== 'folder') targets.push(guess(d.id, d.title, localPaths.get(d.id)!))
  }
  return targets
}

async function mapPool<T, R>(items: T[], size: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out: R[] = []
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i], i)
    }
  }
  await Promise.all(Array.from({length: Math.min(size, items.length)}, worker))
  return out
}

export async function auditConversion(opts: AuditConversionOptions): Promise<AuditConversionResult> {
  const config = getCodocConfig()
  const lock = loadPublishState()
  const registry = new EnvRegistry()
  const branch = await getDefaultBranch()

  let targets: AuditTarget[]
  if (opts.url) {
    const env = envForUrl(config, parsePageUrl(opts.url).domain, opts.env)
    const known = new Map(lockTargets(config, lock, [env]).map((t) => [t.pageId, t]))
    targets = await urlTargets(await registry.connect(env), env, known, {...opts, url: opts.url})
  } else {
    targets = lockTargets(config, lock, selectEnvs(config, opts.env))
  }

  let done = 0
  const results = await mapPool(targets, 4, async (t): Promise<AuditedPage | AuditFailure> => {
    let result: AuditedPage | AuditFailure
    try {
      const client = await registry.connect(t.env)
      const page = t.page ?? (await client.pages.fetchPage(t.pageId))
      const audit = auditStorageRoundTrip(page.storageXml, {
        sourceFile: t.sourceFile,
        imgRelPath: imgRelPathFor(t.sourceFile, t.imagesDir),
        baseUrl: t.env.baseUrl,
        drawio: t.env.drawio,
        jira: t.env.jira.serverId || t.env.jira.server ? t.env.jira : undefined,
        gitlab: {baseUrl: config.gitlab.baseUrl, branch},
        generateSummary: t.generateSummary,
        resolveMdLink: (sourceFile) => findLockedRef(lock, t.env.key, sourceFile)?.confluenceUrl,
      })
      result = {
        env: t.env.key,
        pageId: t.pageId,
        title: page.title ?? t.title ?? t.pageId,
        url: pageUrl(t.env.baseUrl, t.env.spaceKey, t.pageId),
        sourceFile: t.sourceFile,
        maintainedIn: t.maintainedIn,
        audit,
      }
    } catch (err) {
      result = {env: t.env.key, pageId: t.pageId, title: t.title, error: (err as Error)?.message ?? String(err)}
    }
    opts.onPage?.(result, ++done, targets.length)
    return result
  })

  return {
    pages: results.filter((r): r is AuditedPage => !isAuditFailure(r)),
    failures: results.filter(isAuditFailure),
  }
}
