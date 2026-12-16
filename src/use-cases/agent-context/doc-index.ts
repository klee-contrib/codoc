// Index de la doc pour les agents IA, intégré au contexte agent : une ligne par entrée `docs:` (chemin, sujets),
// ses `keywordOverrides` en retrait, chemins relatifs à l'entrée. Volontairement minimal : pas de liste de pages ni
// d'URL, l'agent cherche lui-même dans le dossier choisi. Mesuré sur banc : l'index suffit à mieux répondre, une
// procédure de recherche imposée ne réduit pas le coût.

import fs from 'node:fs'
import path from 'node:path'

import {INDEX_DIR_REL} from '../../config/codoc-paths.js'
import {fileExists, removePath} from '../../services/files-service.js'
import {CONFLUENCE_COPY} from '../../services/init-templates/agent-md-init.js'
import type {AppConfig, DocEntryConfig} from '../../types/codoc-types.js'
import {cleanDocPath, isFolderPath} from '../shared/doc-path.js'

/** Ancien index séparé (avant son intégration au contexte), retiré à la génération. */
export const LEGACY_DOC_INDEX_FILE = `${INDEX_DIR_REL}/doc.md`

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

export interface DocIndex {
  /** Liste Markdown, vide sans doc déclarée. */
  content: string
  /** Surcharges dont le chemin n'existe pas, absentes de l'index. Ex. `["doc/api/clients"]` */
  missing: string[]
}

/**
 * Ex. :
 * ```
 * - `doc/api/` (copie Confluence) : API, auth
 *   - `Sécurité/` : jetons, OAuth
 * ```
 */
export function renderDocIndex(config: AppConfig, root: string): DocIndex {
  const missing: string[] = []
  const lines: string[] = []
  for (const d of config.docs) {
    const base = cleanDocPath(d.path)
    const folder = isFolder(root, d)
    const flag = d.maintainedIn === 'confluence' ? ` (${CONFLUENCE_COPY})` : ''
    const topics = d.keywords?.length ? d.keywords : [d.confluence.title ?? base]
    lines.push(`- \`${folder ? `${base}/` : base}\`${flag} : ${topics.join(', ')}`)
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
  return {content: lines.join('\n'), missing}
}

/** Retire l'ancien `.codoc/index/doc.md` et son dossier s'il devient vide. */
export function removeLegacyDocIndex(root: string): void {
  const abs = path.join(root, LEGACY_DOC_INDEX_FILE)
  if (fileExists(abs)) removePath(abs)
  const dir = path.dirname(abs)
  if (isDir(dir) && fs.readdirSync(dir).length === 0) removePath(dir)
}
