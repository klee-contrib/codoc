// Merge 3-way texte via `git merge-file` (aucune dépendance supplémentaire : git est déjà requis par codoc).

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {execa} from 'execa'

export interface MergeResult {
  /** Texte fusionné (LF), avec marqueurs de conflit style diff3 si `conflicts > 0`. */
  text: string
  conflicts: number
}

export const MERGE_LABELS = {local: 'local', base: 'base', remote: 'confluence'} as const

const toLf = (s: string) => s.replace(/\r\n/g, '\n')

// Fusionne `local` et `remote` depuis leur ancêtre commun `base`.
// Ex. `threeWayMerge("a\nb\nc\nD\n", "a\nb\nc\nd\n", "A\nb\nc\nd\n")` → `{text: "A\nb\nc\nD\n", conflicts: 0}`
// (des modifs sur des lignes adjacentes sont en conflit, comme dans git)
export async function threeWayMerge(local: string, base: string, remote: string): Promise<MergeResult> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codoc-merge-'))
  try {
    const files = {
      local: path.join(dir, 'local.md'),
      base: path.join(dir, 'base.md'),
      remote: path.join(dir, 'remote.md'),
    }
    fs.writeFileSync(files.local, toLf(local), 'utf8')
    fs.writeFileSync(files.base, toLf(base), 'utf8')
    fs.writeFileSync(files.remote, toLf(remote), 'utf8')

    const res = await execa(
      'git',
      [
        'merge-file',
        '-p',
        '--diff3',
        '-L',
        MERGE_LABELS.local,
        '-L',
        MERGE_LABELS.base,
        '-L',
        MERGE_LABELS.remote,
        files.local,
        files.base,
        files.remote,
      ],
      {reject: false, stripFinalNewline: false},
    )
    // Code de sortie = nombre de conflits (plafonné à 127) ; négatif / 255 = erreur.
    const code = res.exitCode ?? 255
    if (code < 0 || code > 127) {
      throw new Error(`git merge-file a échoué (code ${code}) : ${res.stderr || res.message}`)
    }
    return {text: toLf(String(res.stdout)), conflicts: code}
  } finally {
    fs.rmSync(dir, {recursive: true, force: true})
  }
}

// Vrai si le texte contient encore des marqueurs de conflit. `=======` seul n'est pas testé (souligné setext markdown).
// Les marqueurs posés par codoc (`<<<<<<< local` / `>>>>>>> confluence`) comptent partout, même dans un bloc de code
// (conflit sur du code) ; les autres (git, outil externe) seulement hors bloc de code clôturé : un exemple de conflit
// documenté dans un bloc ``` ne bloque pas la synchro.
// Ex. `hasConflictMarkers("<<<<<<< local\na\n=======\nb\n>>>>>>> confluence\n")` → `true`
//     `hasConflictMarkers("```\n<<<<<<< HEAD\n```\n")` → `false`
export function hasConflictMarkers(text: string): boolean {
  let fence: {char: string; length: number} | undefined
  for (const line of toLf(text).split('\n')) {
    if (CODOC_MARKER.test(line)) return true
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(line)
    if (f) {
      const char = f[1][0]
      if (!fence) fence = {char, length: f[1].length}
      else if (char === fence.char && f[1].length >= fence.length && line.trim() === f[1]) fence = undefined
      continue
    }
    if (!fence && /^(<{7}|>{7})( |$)/.test(line)) return true
  }
  return false
}

const CODOC_MARKER = new RegExp(`^(<{7} ${MERGE_LABELS.local}|>{7} ${MERGE_LABELS.remote})$`)
