// Découpage d'un texte fusionné à marqueurs diff3 (`git merge-file --diff3`, cf. three-way.ts) en parties communes et
// conflits, et réécriture après choix. Module pur (sans dépendance Node) : partagé avec l'éditeur de merge de
// l'extension, qui l'embarque.

/** Étiquettes des marqueurs : `<<<<<<< local`, `||||||| base`, `>>>>>>> confluence`. */
export const MERGE_LABELS = {local: 'local', base: 'base', remote: 'confluence'} as const

/** Choix d'un conflit : une version, les deux (local puis Confluence), ou un texte saisi. */
export type HunkChoice = 'local' | 'remote' | 'both' | 'custom'

/** Partie commune (texte tel quel, fin de ligne comprise) ou conflit (chaque version : lignes terminées par `\n`). */
export type MergeSegment =
  | {kind: 'common'; text: string}
  | {kind: 'conflict'; local: string; base?: string; remote: string; choice?: HunkChoice; custom?: string}

const LOCAL = `<<<<<<< ${MERGE_LABELS.local}`
const BASE_RE = /^\|{7}(?: |$)/
const SEP = '======='
const REMOTE = `>>>>>>> ${MERGE_LABELS.remote}`

/**
 * Parties communes et conflits du texte (LF ou CRLF, rendu en LF). Seuls les marqueurs codoc ouvrent un conflit ;
 * un conflit mal fermé reste du texte commun.
 * Ex. `"a\n<<<<<<< local\nb\n=======\nc\n>>>>>>> confluence\nd\n"` →
 * `[{common "a\n"}, {conflict local "b\n" remote "c\n"}, {common "d\n"}]`
 */
export function parseConflicts(text: string): MergeSegment[] {
  const lines = text.replace(/\r\n/g, '\n').split(/(?<=\n)/)
  const segments: MergeSegment[] = []
  let common = ''
  const flush = () => {
    if (common) segments.push({kind: 'common', text: common})
    common = ''
  }
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].replace(/\n$/, '') !== LOCAL) {
      common += lines[i]
      continue
    }
    const hunk = readHunk(lines, i + 1)
    if (!hunk) {
      common += lines[i]
      continue
    }
    flush()
    segments.push(hunk.segment)
    i = hunk.end
  }
  flush()
  return segments
}

function readHunk(lines: string[], start: number): {segment: MergeSegment; end: number} | undefined {
  const parts: {local: string[]; base?: string[]; remote: string[]} = {local: [], remote: []}
  let current: string[] = parts.local
  for (let i = start; i < lines.length; i++) {
    const line = lines[i].replace(/\n$/, '')
    if (current !== parts.remote && BASE_RE.test(line) && !parts.base) current = parts.base = []
    else if (current !== parts.remote && line === SEP) current = parts.remote
    else if (current === parts.remote && line === REMOTE) {
      const join = (l: string[]) => l.map((x) => (x.endsWith('\n') ? x : `${x}\n`)).join('')
      const segment: MergeSegment = {kind: 'conflict', local: join(parts.local), remote: join(parts.remote)}
      if (parts.base) segment.base = join(parts.base)
      return {segment, end: i}
    } else current.push(lines[i])
  }
  return undefined
}

/** Texte retenu pour un conflit, `undefined` s'il n'est pas encore résolu. */
export function hunkResult(s: Extract<MergeSegment, {kind: 'conflict'}>): string | undefined {
  switch (s.choice) {
    case 'local':
      return s.local
    case 'remote':
      return s.remote
    case 'both':
      return s.local + s.remote
    case 'custom':
      return s.custom ?? ''
    default:
      return undefined
  }
}

/** Texte du fichier : conflits résolus remplacés par leur texte, les autres gardent leurs marqueurs. */
export function serializeConflicts(segments: MergeSegment[]): string {
  return segments
    .map((s) => {
      if (s.kind === 'common') return s.text
      const result = hunkResult(s)
      if (result !== undefined) return result
      const base = s.base === undefined ? '' : `||||||| ${MERGE_LABELS.base}\n${s.base}`
      return `${LOCAL}\n${s.local}${base}${SEP}\n${s.remote}${REMOTE}\n`
    })
    .join('')
}

/** Version complète d'un côté (`local` ou `remote`), conflits non résolus pris de ce côté. */
export function sideText(segments: MergeSegment[], side: 'local' | 'remote'): string {
  return segments.map((s) => (s.kind === 'common' ? s.text : s[side])).join('')
}
