// Médias (images, vidéos, pièces jointes, diagrammes draw.io) modifiés des deux côtés d'une doc `both` : pas de
// question à part, le conflit est porté par la page. La version Confluence est écrite à côté du fichier local
// (`img/flux.png` → `img/flux.confluence.png`) et la ligne du .md qui la référence est entourée de marqueurs :
//
//   <<<<<<< local
//   ![Flux](img/flux.png)
//   =======
//   ![Flux](img/flux.confluence.png)
//   >>>>>>> confluence
//
// Après résolution (`applyMediaChoices`), la référence gardée décide : Confluence seule → son fichier remplace le
// local et le lien reprend le nom local ; les deux → les deux fichiers restent ; local seul → copie supprimée.

import fs from 'node:fs'
import path from 'node:path'

import {fileExists, removePath, writeBinaryFile} from '../../services/files-service.js'
import {hashBinary} from '../../services/lock/lock-file.js'

/** Fichier d'un média : version locale, copie Confluence écrite à côté, source Confluence (dossier temporaire). */
export interface MediaFile {
  local: string
  staged: string
  theirs: string
}

/** Média en conflit : nom référencé par le .md (PNG rendu pour un diagramme) et ses fichiers (.drawio + PNG). */
export interface MediaConflict {
  ref: string
  files: MediaFile[]
}

export interface MediaMergePlan {
  /** Modifiés côté Confluence seulement : version Confluence reprise en local. */
  take: MediaFile[]
  /** Modifiés en local seulement : version locale publiée. */
  keep: string[]
  /** Modifiés des deux côtés, différemment (ou sans empreinte de base pour trancher). */
  conflicts: MediaConflict[]
}

const hashFile = (file: string) => hashBinary(fs.readFileSync(file))

/** Issue d'un fichier comparé à trois voies (empreintes) : identique, reprendre Confluence, garder le local, conflit. */
export type ChangeKind = 'same' | 'take' | 'keep' | 'conflict'

/**
 * Classe un fichier d'après les empreintes locale (`mine`, undefined si absent en local), Confluence et de base.
 * Ex. `classify("a", "b", "a")` → `"take"` ; `classify("a", "b", "b")` → `"keep"` ; sans base → `"conflict"`.
 */
export function classify(mine: string | undefined, theirs: string, base: string | undefined): ChangeKind {
  if (mine === undefined) return 'take'
  if (mine === theirs) return 'same'
  if (mine === base) return 'take'
  if (theirs === base) return 'keep'
  return 'conflict'
}

/** Ex. `confluenceName("flux.png")` → `"flux.confluence.png"` ; `("LISEZMOI")` → `"LISEZMOI.confluence"` */
export function confluenceName(name: string): string {
  const ext = path.extname(name)
  return ext ? `${name.slice(0, -ext.length)}.confluence${ext}` : `${name}.confluence`
}

/** Chemin de la copie Confluence d'un fichier local. Ex. `img/flux.png` → `img/flux.confluence.png` */
export function confluenceSibling(file: string): string {
  return path.join(path.dirname(file), confluenceName(path.basename(file)))
}

export function mediaFile(local: string, theirs: string): MediaFile {
  return {local, staged: confluenceSibling(local), theirs}
}

/**
 * Compare chaque média local référencé (`local`, nom → chemin) à sa version Confluence (`theirsDir/<nom>`) et à son
 * empreinte au dernier sync (`baseHashes`). Un média absent de `theirsDir` (non joint à la page) est ignoré.
 */
export function planMediaMerge(
  local: Map<string, string>,
  theirsDir: string,
  baseHashes: Record<string, string> | undefined,
): MediaMergePlan {
  const plan: MediaMergePlan = {take: [], keep: [], conflicts: []}
  for (const [name, localPath] of [...local].sort(([a], [b]) => a.localeCompare(b))) {
    const theirsPath = path.join(theirsDir, name)
    if (!fileExists(theirsPath)) continue
    const kind = classify(hashFile(localPath), hashFile(theirsPath), baseHashes?.[name])
    if (kind === 'take') plan.take.push(mediaFile(localPath, theirsPath))
    else if (kind === 'keep') plan.keep.push(name)
    else if (kind === 'conflict') plan.conflicts.push({ref: name, files: [mediaFile(localPath, theirsPath)]})
  }
  return plan
}

/** Conflit d'un diagramme draw.io `X.drawio` : le .md référence le PNG `X.png`, les deux fichiers vont ensemble. */
export function drawioConflict(name: string, localDir: string, theirsDir: string): MediaConflict {
  const png = name.replace(/\.drawio$/i, '.png')
  const files = [name, png]
    .filter((f) => fileExists(path.join(theirsDir, f)))
    .map((f) => mediaFile(path.join(localDir, f), path.join(theirsDir, f)))
  return {ref: png, files}
}

export function takeTheirs(file: MediaFile): void {
  writeBinaryFile(file.local, fs.readFileSync(file.theirs))
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Référence à `name` comme dernier segment d'un chemin (brut ou encodé en URL). */
function refRe(name: string): RegExp {
  const alts = [...new Set([name, encodeURI(name)])].map(escapeRe).join('|')
  return new RegExp(`(?<=^|[/("<\\s])(?:${alts})(?=$|[)">\\s#?])`, 'g')
}

const refersTo = (text: string, name: string) => refRe(name).test(text)

/** Remplace dans `text` chaque référence à `from` par `to` (même dossier). */
function renameRef(text: string, from: string, to: string): string {
  return text.replace(refRe(from), (m) => (m === from ? to : encodeURI(to)))
}

type Section = 'out' | 'local' | 'base' | 'confluence'

/**
 * Entoure de marqueurs de conflit chaque ligne de `text` qui référence un média en conflit (version Confluence à
 * droite, sous son nom `.confluence`). Ligne déjà dans un conflit de texte : sa version Confluence reprend le nom
 * `.confluence`. Retourne le texte, le nombre de conflits ajoutés et les médias effectivement marqués (un média
 * qui n'est plus référencé n'a rien à trancher).
 */
export function markMediaConflicts(
  text: string,
  conflicts: MediaConflict[],
): {text: string; added: number; marked: MediaConflict[]} {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.split(/\r?\n/)
  const out: string[] = []
  const marked = new Set<MediaConflict>()
  let added = 0
  let section: Section = 'out'
  for (const line of lines) {
    if (/^<{7}( |$)/.test(line)) section = 'local'
    else if (/^\|{7}( |$)/.test(line)) section = 'base'
    else if (/^={7}$/.test(line)) section = 'confluence'
    else if (/^>{7}( |$)/.test(line)) section = 'out'
    else {
      const hits = conflicts.filter((c) => refersTo(line, c.ref))
      if (hits.length && (section === 'out' || section === 'confluence')) {
        const theirs = hits.reduce((l, c) => renameRef(l, c.ref, confluenceName(c.ref)), line)
        hits.forEach((c) => marked.add(c))
        if (section === 'confluence') out.push(theirs)
        else {
          out.push('<<<<<<< local', line, '=======', theirs, '>>>>>>> confluence')
          added++
        }
        continue
      }
    }
    out.push(line)
  }
  return {text: out.join(eol), added, marked: conflicts.filter((c) => marked.has(c))}
}

/**
 * Versions ancêtre et Confluence données à l'éditeur de merge : la version Confluence référence la copie
 * `.confluence`, l'ancêtre un nom `.base` (jamais écrit) pour que la ligne soit en conflit des deux côtés au lieu
 * d'être reprise d'office. Ex. `![](flux.png)` → Confluence `![](flux.confluence.png)`, ancêtre `![](flux.base.png)`.
 */
export function mediaMergeInputs(base: string, theirs: string, conflicts: MediaConflict[]): {base: string; theirs: string} {
  const rename = (text: string, to: (ref: string) => string) => conflicts.reduce((t, c) => renameRef(t, c.ref, to(c.ref)), text)
  const baseName = (ref: string) => confluenceName(ref).replace('.confluence', '.base')
  return {base: rename(base, baseName), theirs: rename(theirs, confluenceName)}
}

/** Écrit la version Confluence de chaque média en conflit à côté du fichier local. */
export function stageConflicts(conflicts: MediaConflict[]): void {
  for (const c of conflicts) for (const f of c.files) writeBinaryFile(f.staged, fs.readFileSync(f.theirs))
}

/** Supprime les copies Confluence (merge abandonné). */
export function discardStaged(conflicts: MediaConflict[]): void {
  for (const c of conflicts) for (const f of c.files) if (fileExists(f.staged)) removePath(f.staged)
}

/**
 * Applique le choix fait dans le .md résolu : version Confluence seule gardée → elle remplace le fichier local et le
 * lien reprend le nom local ; les deux → les deux fichiers restent ; local seul → copie Confluence supprimée.
 * Retourne le texte final et les médias dont la version Confluence a été reprise.
 */
export function applyMediaChoices(text: string, conflicts: MediaConflict[]): {text: string; taken: string[]} {
  const taken: string[] = []
  for (const c of conflicts) {
    const theirsName = confluenceName(c.ref)
    const usesTheirs = refersTo(text, theirsName)
    const usesLocal = refersTo(text, c.ref)
    if (usesTheirs && usesLocal) continue
    if (usesTheirs) {
      for (const f of c.files) writeBinaryFile(f.local, fs.readFileSync(f.staged))
      text = renameRef(text, theirsName, c.ref)
      taken.push(c.ref)
    }
    discardStaged([c])
  }
  return {text, taken}
}

/**
 * Suivi des versions des pièces jointes (`mediaVersions` du lock) : médias connus du lock (`known`, nom local) à
 * retélécharger, et versions à mémoriser après le sync.
 * `attachments` : nom local → nom de la pièce jointe sur la page ; `remote` : versions actuelles (undefined si la liste
 * n'a pas pu être lue : tout est retéléchargé) ; `prev` : versions du dernier sync.
 * Ex. `mediaVersionCheck(["a.png", "b.png"], {"a.png": "a.png", "b.png": "b.png"}, Map{a.png→2, b.png→5}, {"a.png": 2})`
 *     → `{stale: ["b.png"], versions: {"a.png": 2, "b.png": 5}}`
 */
export function mediaVersionCheck(
  known: readonly string[],
  attachments: ReadonlyMap<string, string>,
  remote: ReadonlyMap<string, number> | undefined,
  prev: Record<string, number> | undefined,
): {stale: string[]; versions: Record<string, number> | undefined} {
  const versions: Record<string, number> = {}
  const stale: string[] = []
  for (const name of known) {
    const attachment = attachments.get(name)
    const current = attachment === undefined ? undefined : remote?.get(attachment)
    if (current === undefined || prev?.[name] !== current) stale.push(name)
    if (current !== undefined) versions[name] = current
  }
  return {stale, versions: remote && Object.keys(versions).length ? versions : undefined}
}
