// Chemins et noms de fichiers des tickets importés par `codoc jira pull`.

import path from 'node:path'

import {PROJECT_ROOT} from '../../config/codoc-paths.js'
import {toPosixPath} from '../../services/files-service.js'
import {toSourceFile} from '../../services/lock/lock-file.js'
import type {JiraIssuesEntryConfig} from '../../types/codoc-types.js'

/** Identifiant stable d'un lot dans le lock : son codocId, sinon son chemin. */
export function entryIdOf(e: Pick<JiraIssuesEntryConfig, 'codocId' | 'path'>): string {
  return e.codocId ?? toPosixPath(e.path)
}

/** `.md` d'un ticket. Ex. `issueSourceFile("doc/jira", "DEP-918")` → `doc/jira/DEP/DEP-918.md` */
export function issueSourceFile(entryPath: string, key: string, root: string = PROJECT_ROOT): string {
  return path.posix.join(toSourceFile(entryPath, root), key.split('-')[0], `${key}.md`)
}

/** Nom de fichier sûr sur tous les OS. Ex. `a/b:c?.png` → `a_b_c_.png` */
export function safeFileName(name: string): string {
  // oxlint-disable-next-line no-control-regex -- caractères interdits dans un nom de fichier
  const cleaned = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^[.\s]+|[.\s]+$/g, '')
  return cleaned || 'fichier'
}
