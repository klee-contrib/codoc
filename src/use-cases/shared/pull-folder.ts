import fs from 'fs'
import path from 'path'

import {ConfluenceClient} from '../../clients/confluence/confluence-client.js'
import {PROJECT_ROOT} from '../../config/codoc-paths.js'
import {pageUrl} from '../../clients/confluence/utils/confluence-url.js'
import {LockChild, makeLockChild, SyncBase} from '../../services/lock/lock-file.js'
import {dirName, slugify} from '../../services/slugify.js'
import {isDirectory, removePath, toPosixPath} from '../../services/files-service.js'
import {docSourceMarks} from './local-drawio-files.js'
import {renderRemotePageToLocal} from './render-remote-page.js'

interface FolderDescendant {
  id: string
  title: string
  parentId: string
  /** "folder" (sous-dossier Confluence) ou "page". */
  type: string
}

export async function fetchFolderDescendants(
  ConfluenceClient: ConfluenceClient,
  parentId: string,
  parentType: 'folder' | 'page',
): Promise<FolderDescendant[]> {
  const children =
    parentType === 'folder'
      ? await ConfluenceClient.folders.children(parentId)
      : [
          ...(await ConfluenceClient.pages.fetchChildren(parentId)).map((c) => ({...c, type: 'page'})),
          ...(await ConfluenceClient.folders.childrenFolders(parentId)).map((c) => ({...c, type: 'folder'})),
        ]

  // Explore les enfants en parallèle (ordre du résultat sans importance).
  const nested = await Promise.all(
    children.map((child) =>
      fetchFolderDescendants(ConfluenceClient, child.id, child.type === 'folder' ? 'folder' : 'page'),
    ),
  )

  return [...children.map((child) => ({...child, parentId})), ...nested.flat()]
}

// Descendants Confluence → chemin local (.md) par id, dossiers en `index.md`.
// Ex. `folderLocalPaths([{id:"f1",title:"Sous-dossier",parentId:"root",type:"folder"},{id:"p1",title:"Ma Page",parentId:"f1",type:"page"}], "root", "doc/")` → `Map{"f1"=>"doc/Sous-dossier/index.md", "p1"=>"doc/Sous-dossier/ma-page.md"}`
export function folderLocalPaths(
  descendants: FolderDescendant[],
  rootId: string,
  localFolder: string,
  /** Nommage des dossiers ; `slugify` redonne l'ancien schéma pour reconnaître les chemins hérités. */
  dirNaming: (title: string) => string = dirName,
): Map<string, string> {
  const slugById = new Map(descendants.map((d) => [d.id, slugify(d.title)]))
  // Dossiers : titre Confluence gardé tel quel (republié comme titre de dossier) ; fichiers : slug.
  const dirById = new Map(descendants.map((d) => [d.id, dirNaming(d.title)]))
  const parentById = new Map(descendants.map((d) => [d.id, d.parentId]))
  const hasChildren = new Set(descendants.map((d) => d.parentId).filter((id) => id !== rootId))
  const folderIds = new Set(descendants.filter((d) => d.type === 'folder').map((d) => d.id))

  const result = new Map<string, string>()
  for (const d of descendants) {
    const parts: string[] = []
    let cur = d.id
    while (cur !== rootId) {
      const slug = slugById.get(cur)!
      const dir = dirById.get(cur)!
      if (cur === d.id) {
        const isDir = hasChildren.has(cur) || folderIds.has(cur)
        parts.unshift(isDir ? `${dir}/index.md` : `${slug}.md`)
      } else {
        parts.unshift(dir)
      }
      cur = parentById.get(cur)!
    }
    result.set(d.id, `${localFolder}${parts.join('/')}`)
  }
  return result
}

export interface PulledPage extends SyncBase {
  id: string
  title: string
  localPath: string
}

// Pages tirées → entrées LockChild pour le fichier de lock.
// Ex. `pulledPagesToChildren([{id:"123",title:"Ma Page",localPath:"doc/ma-page.md"}], "https://x.atlassian.net", "DOCS")` → `[{title:"Ma Page", confluencePageId:"123", sourceFile:"doc/ma-page.md", confluenceUrl:"https://x.atlassian.net/wiki/spaces/DOCS/pages/123"}]`
export function pulledPagesToChildren(pages: PulledPage[], baseUrl: string, spaceKey: string): LockChild[] {
  return pages.map((p) =>
    makeLockChild({...p, pageId: p.id, sourceFile: p.localPath, url: pageUrl(baseUrl, spaceKey, p.id)}),
  )
}

export async function pullFolderToLocal(params: {
  confluenceClient: ConfluenceClient
  rootId: string
  localDir: string
  rootType?: 'folder' | 'page'
  imagesDir?: string
  prevChildren?: LockChild[]
  /** Arborescence déjà listée par l'appelant : évite de la redemander à Confluence. */
  descendants?: FolderDescendant[]
  onPage?: (page: PulledPage, index: number, total: number) => void
  /** Si fourni, une page en échec est loggée et ignorée (mode `pull`) ; sinon l'erreur interrompt tout l'import (mode `sync`). */
  onPageError?: (page: {id: string; title: string}, err: unknown, index: number, total: number) => void
}): Promise<PulledPage[]> {
  const {confluenceClient, rootId, imagesDir, onPage, onPageError} = params
  const localFolder = toPosixPath(params.localDir).replace(/\/?$/, '/')

  const descendants =
    params.descendants ?? (await fetchFolderDescendants(confluenceClient, rootId, params.rootType ?? 'folder'))
  const pages = descendants.filter((d) => d.type !== 'folder')
  const localPaths = folderLocalPaths(descendants, rootId, localFolder)
  // Chemin d'origine par id (prioritaire sur le chemin dérivé du titre courant), sauf s'il suit l'ancien
  // nommage des dossiers en slug : il migre alors vers le nom Confluence exact.
  const legacyPaths = folderLocalPaths(descendants, rootId, localFolder, slugify)
  const prevPathById = new Map((params.prevChildren ?? []).map((c) => [c.confluencePageId, c.sourceFile]))
  const migrated: Array<{from: string; to: string}> = []

  const folderBase = localFolder.replace(/\/$/, '') // racine du pull, sans slash final

  const written: PulledPage[] = []
  for (let i = 0; i < pages.length; i++) {
    const {id, title} = pages[i]
    const prev = prevPathById.get(id)
    // Comparaison sur le dossier seul : le nom du fichier peut différer (page renommée depuis, nom gardé).
    const legacyDir = path.posix.dirname(legacyPaths.get(id)!)
    const newDir = path.posix.dirname(localPaths.get(id)!)
    const isLegacy = prev !== undefined && path.posix.dirname(prev) === legacyDir && legacyDir !== newDir
    const localPath = isLegacy ? `${newDir}/${path.posix.basename(prev)}` : (prev ?? localPaths.get(id)!)
    if (isLegacy) migrated.push({from: prev, to: localPath})
    try {
      const page = await confluenceClient.pages.fetchPage(id)
      // Sous-dossier d'images qui miroite l'arborescence (`imagesDir/sous/dossier`) ; sans imagesDir, pas de download.
      const pageImagesDir = imagesDir ? imagesDirForPage(imagesDir, folderBase, localPath) : undefined
      const markdown = await renderRemotePageToLocal(confluenceClient, page, localPath, pageImagesDir)
      const pulled: PulledPage = {
        id,
        title,
        localPath,
        confluenceVersion: page.version,
        ...docSourceMarks(markdown, pageImagesDir, localPath),
      }
      written.push(pulled)
      onPage?.(pulled, i + 1, pages.length)
    } catch (err) {
      if (!onPageError) throw err
      onPageError({id, title}, err, i + 1, pages.length)
    }
  }
  removeMigratedLeftovers(migrated, written, folderBase, imagesDir)
  return written
}

/**
 * Après migration vers les noms de dossiers exacts : supprime les anciens .md réécrits ailleurs, les images
 * des anciens sous-dossiers d'images devenus inutilisés, puis les dossiers restés vides.
 */
function removeMigratedLeftovers(
  migrated: Array<{from: string; to: string}>,
  written: PulledPage[],
  folderBase: string,
  imagesDir: string | undefined,
): void {
  const writtenPaths = new Set(written.map((p) => p.localPath))
  const done = migrated.filter((m) => writtenPaths.has(m.to))
  if (!done.length) return

  const emptied = new Set<string>()
  for (const {from} of done) {
    if (writtenPaths.has(from)) continue
    removePath(path.resolve(PROJECT_ROOT, from))
    emptied.add(path.posix.dirname(from))
  }

  if (imagesDir) {
    const usedImageDirs = new Set(written.map((p) => imagesDirForPage(imagesDir, folderBase, p.localPath)))
    for (const {from} of done) {
      const oldDir = imagesDirForPage(imagesDir, folderBase, from)
      if (usedImageDirs.has(oldDir) || !isDirectory(path.resolve(PROJECT_ROOT, oldDir))) continue
      for (const entry of fs.readdirSync(path.resolve(PROJECT_ROOT, oldDir), {withFileTypes: true})) {
        if (entry.isFile()) removePath(path.resolve(PROJECT_ROOT, oldDir, entry.name))
      }
      emptied.add(oldDir)
    }
  }

  const roots = [folderBase, imagesDir?.replace(/\/$/, '')].filter((r): r is string => !!r)
  for (const start of emptied) pruneEmptyDirs(start, roots)
}

/** Remonte depuis `dir` en supprimant les dossiers vides, sans jamais toucher aux racines `roots`. */
function pruneEmptyDirs(dir: string, roots: string[]): void {
  let cur = dir
  while (roots.some((r) => cur.startsWith(`${r}/`))) {
    const abs = path.resolve(PROJECT_ROOT, cur)
    if (!isDirectory(abs) || fs.readdirSync(abs).length) return
    fs.rmdirSync(abs)
    cur = path.posix.dirname(cur)
  }
}

export function imagesDirForPage(imagesDir: string, folderBase: string, localPath: string): string {
  const pageDir = path.posix.dirname(toPosixPath(localPath))
  const base = toPosixPath(folderBase)
  const sub = path.posix.relative(base, pageDir) // peut être "" si la page est à la racine
  return sub && sub !== '.' ? `${imagesDir.replace(/\/$/, '')}/${sub}` : imagesDir
}
