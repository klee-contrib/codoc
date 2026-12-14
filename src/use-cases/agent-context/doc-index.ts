// Index de la doc pour les agents IA : `.codoc/index/doc.md`, hors des dossiers de doc (le sync ne le publie pas).
// Une ligne par entrée `docs:` (chemin, sujets, URL Confluence), ses `keywordOverrides` en retrait, chemins relatifs
// à l'entrée. Volontairement minimal : pas de liste de pages, l'agent cherche ou liste dans le dossier choisi.
// Le contexte agent ne fait que pointer ici : l'index n'est lu que si l'agent choisit la doc.

import fs from 'node:fs'
import path from 'node:path'

import {INDEX_DIR_REL} from '../../config/codoc-paths.js'
import {ensureDir, fileExists, readFile, removePath, writeFile} from '../../services/files-service.js'
import {findLockedUrls, type PublishState} from '../../services/lock/lock-file.js'
import type {AppConfig, DocEntryConfig} from '../../types/codoc-types.js'
import {cleanDocPath, isFolderPath} from '../shared/doc-path.js'

export const DOC_INDEX_FILE = `${INDEX_DIR_REL}/doc.md`

const NOTICE = '<!-- Généré par codoc depuis codoc.yaml : ne pas modifier. -->'

const isDir = (abs: string): boolean => fileExists(abs) && fs.statSync(abs).isDirectory()

/** Entrée dossier : yaml en `/**`, `/*`, `/` final, ou dossier existant. */
const isFolder = (root: string, doc: DocEntryConfig): boolean =>
  isFolderPath(doc.path) || isDir(path.join(root, cleanDocPath(doc.path)))

/** Chemin réel d'une surcharge (dossier suffixé de `/`, fichier avec ou sans `.md` dans le yaml) ; `undefined` si absent. */
function resolveOverride(root: string, p: string): string | undefined {
  if (isDir(path.join(root, p))) return `${p}/`
  if (fileExists(path.join(root, p))) return p
  if (fileExists(path.join(root, `${p}.md`))) return `${p}.md`
  return undefined
}

const urlOf = (lock: PublishState | undefined, p: string): string => {
  const urls = lock ? findLockedUrls(lock, p).map((u) => u.confluenceUrl) : []
  return urls.length ? ` - ${urls.join(' ')}` : ''
}

export interface DocIndex {
  content: string
  /** Surcharges dont le chemin n'existe pas, absentes de l'index. Ex. `["doc/api/clients"]` */
  missing: string[]
}

/**
 * Ex. :
 * ```
 * - `doc/api/` ⚑ : API, auth - https://acme.atlassian.net/wiki/x/1
 *   - `Sécurité/` : jetons, OAuth
 * ```
 */
export function renderDocIndex(config: AppConfig, root: string, lock?: PublishState): DocIndex {
  const missing: string[] = []
  const lines: string[] = []
  for (const d of config.docs) {
    const base = cleanDocPath(d.path)
    const folder = isFolder(root, d)
    const flag = d.maintainedIn === 'confluence' ? ' ⚑' : ''
    const topics = d.keywords?.length ? d.keywords : [d.confluence.title ?? base]
    lines.push(`- \`${folder ? `${base}/` : base}\`${flag} : ${topics.join(', ')}${urlOf(lock, base)}`)
    for (const o of d.keywordOverrides ?? []) {
      const p = cleanDocPath(o.path)
      const real = resolveOverride(root, p)
      if (!real) {
        missing.push(p)
        continue
      }
      const rel = real.startsWith(`${base}/`) ? real.slice(base.length + 1) : real
      lines.push(`  - \`${rel}\` : ${o.keywords.join(', ')}`)
    }
  }
  const content = `${NOTICE}

# Index de la doc

Prends l'entrée la plus spécifique dont les sujets collent à la question (sous-entrées : chemin relatif à l'entrée), puis cherche (grep) ou liste dans ce chemin. ⚑ : copie de Confluence, ne la modifie pas. Pour citer : fichier lu et URL de l'entrée.

${lines.join('\n')}
`
  return {content, missing}
}

/** Écrit l'index de doc s'il change, le retire sans doc ; renvoie les surcharges introuvables. */
export function writeDocIndex(config: AppConfig, root: string, lock?: PublishState): string[] {
  const abs = path.join(root, DOC_INDEX_FILE)
  if (!config.docs.length) {
    if (fileExists(abs)) removePath(abs)
    return []
  }
  const {content, missing} = renderDocIndex(config, root, lock)
  ensureDir(path.dirname(abs))
  if (!fileExists(abs) || readFile(abs) !== content) writeFile(abs, content)
  return missing
}
