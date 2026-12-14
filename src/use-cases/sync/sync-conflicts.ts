// Conflits du sync `both` : relevé d'une doc en conflit (texte à marqueurs, médias modifiés des deux côtés), mise de
// côté par la pré-passe, résolution groupée dans l'outil de merge (fichiers de travail dans .codoc/merge-conflicts/)
// puis application de la résolution à la doc. Le merge lui-même est calculé par sync-both.ts.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {MERGE_CONFLICTS_DIR} from '../../config/codoc-paths.js'
import {log} from '../../services/log/logger.js'
import {ConflictDoc, resolveConflicts, resolveMergeTool} from '../../services/merge/merge-tool.js'
import {applyMediaChoices, discardStaged, MediaConflict, mediaMergeInputs, stageConflicts} from './media-merge.js'
import {SyncCtx} from './sync-actions.js'

/** Conflit d'une doc mis de côté par la pré-passe : la doc, ses médias en conflit, et le dossier des copies Confluence. */
export interface PendingConflict {
  doc: ConflictDoc
  media: MediaConflict[]
  stash: string
}

/** Doc en conflit relevée par le merge : texte à marqueurs, versions comparées et médias en conflit. */
export interface DocConflict {
  abs: string
  relPath: string
  local: string
  base: string
  theirs: string
  marked: {text: string; marked: MediaConflict[]}
  conflicts: number
  /** Conflits de texte du merge 3-way (les autres sont des médias modifiés des deux côtés). */
  textConflicts: number
}

/**
 * Conflit d'une doc après merge : `ours`, `base` et `theirs` comparés, `textConflicts` conflits de texte, médias en
 * conflit marqués dans le texte fusionné (`marked`). undefined : aucun conflit.
 */
export function docConflict(p: {
  abs: string
  relPath: string
  ours: string
  base: string
  theirs: string
  textConflicts: number
  marked: {text: string; added: number; marked: MediaConflict[]}
}): DocConflict | undefined {
  const conflicts = p.textConflicts + p.marked.added
  if (conflicts <= 0) return undefined
  return {
    abs: p.abs,
    relPath: p.relPath,
    local: p.ours,
    ...mediaMergeInputs(p.base, p.theirs, p.marked.marked),
    marked: p.marked,
    conflicts,
    textConflicts: p.textConflicts,
  }
}

/** Hors terminal interactif (CI), un conflit ne peut pas être résolu : doc signalée, à ignorer (retourne vrai). */
export function skipUnresolvable(ctx: SyncCtx, c: DocConflict): boolean {
  if (ctx.interactive ?? Boolean(process.stdin.isTTY)) return false
  const what = [
    ...(c.textConflicts > 0 ? [`${c.textConflicts} conflit(s) de texte`] : []),
    ...(c.marked.marked.length > 0 ? [`${c.marked.marked.length} média(s) modifié(s) des deux côtés`] : []),
  ]
  log.warning2(
    `[CONFLIT] ${c.relPath} : ${what.join(', ')} local/Confluence - ignorée (relance \`codoc sync\` en interactif).`,
  )
  return true
}

const toConflictDoc = (p: DocConflict): ConflictDoc => ({
  absDoc: p.abs,
  relPath: p.relPath,
  markedText: p.marked.text,
  localText: p.local,
  baseText: p.base,
  remoteText: p.theirs,
  conflicts: p.conflicts,
})

/**
 * Pré-passe : conflit mis de côté (`pending`) pour la résolution groupée. Les copies Confluence des médias sont
 * gardées hors du dossier jetable du merge (supprimé à la fin de l'analyse de la doc).
 */
export function collectConflict(pending: PendingConflict[], p: DocConflict): void {
  const stash = fs.mkdtempSync(path.join(os.tmpdir(), 'codoc-conflict-'))
  const media = p.marked.marked.map((c, i) => ({
    ref: c.ref,
    files: c.files.map((f, j) => {
      const theirs = path.join(stash, `${i}-${j}-${path.basename(f.theirs)}`)
      fs.copyFileSync(f.theirs, theirs)
      return {...f, theirs}
    }),
  }))
  pending.push({doc: toConflictDoc(p), media, stash})
}

/** Supprime les copies Confluence des médias mises de côté par la pré-passe. */
export function dropStashes(pending: PendingConflict[]): void {
  for (const p of pending) fs.rmSync(p.stash, {recursive: true, force: true})
}

/**
 * Ouvre l'outil de merge sur toutes les docs `items` (fichiers de travail dans .codoc/merge-conflicts/, les .md ne
 * sont pas touchés), copies Confluence des médias posées le temps de la résolution. undefined → abandon.
 */
async function resolveBatch(
  ctx: SyncCtx,
  items: Array<Pick<PendingConflict, 'doc' | 'media'>>,
  onInterrupt?: () => void,
): Promise<Map<string, string> | undefined> {
  const media = items.flatMap((i) => i.media)
  stageConflicts(media)
  try {
    ctx.mergeTool ??= await resolveMergeTool()
    return await resolveConflicts({
      tool: ctx.mergeTool,
      root: MERGE_CONFLICTS_DIR,
      docs: items.map((i) => i.doc),
      onInterrupt: () => {
        discardStaged(media)
        onInterrupt?.()
      },
    })
  } finally {
    // Copies Confluence reposées au moment d'appliquer la résolution.
    discardStaged(media)
  }
}

/**
 * Fin de la pré-passe : conflits relevés (`pending`) résolus en une fois, résolutions mémorisées dans
 * `ctx.resolutions` pour l'application doc par doc. Retourne false si la résolution a été abandonnée.
 */
export async function resolvePending(ctx: SyncCtx, pending: PendingConflict[]): Promise<boolean> {
  if (pending.length === 0) return true
  log.blank()
  const resolved = await resolveBatch(ctx, pending, () => dropStashes(pending))
  if (!resolved) return false
  const resolutions = (ctx.resolutions ??= new Map())
  for (const p of pending) {
    resolutions.set(p.doc.relPath, {marked: p.doc.markedText, resolved: resolved.get(p.doc.relPath)!})
  }
  log.blank()
  log.info0(`Conflits résolus (${pending.length} doc(s)) : mise à jour des docs.`)
  return true
}

/**
 * Texte résolu d'une doc en conflit, à l'application : résolution de la pré-passe, valable si le merge donne toujours
 * le même texte à marqueurs (sinon doc ignorée) ; à défaut (conflit apparu depuis), résolution de cette seule doc.
 */
async function resolvedText(ctx: SyncCtx, p: DocConflict): Promise<string | undefined> {
  const stored = ctx.resolutions?.get(p.relPath)
  if (stored) {
    if (stored.marked === p.marked.text) {
      log.success4(`[MERGE] ${p.relPath} : conflits résolus appliqués.`)
      return stored.resolved
    }
    log.warning2(
      `[CONFLIT] ${p.relPath} : la doc ou la page a changé depuis la résolution - ignorée (relance \`codoc sync\`).`,
    )
    return undefined
  }
  const resolved = (await resolveBatch(ctx, [{doc: toConflictDoc(p), media: p.marked.marked}]))?.get(p.relPath)
  if (resolved === undefined) log.itemKept(`Merge abandonné : ${p.relPath} (local et Confluence inchangés)`)
  return resolved
}

/**
 * Résolution appliquée à une doc en conflit : texte résolu, choix des médias appliqués (copies Confluence reposées
 * à côté des fichiers locaux). `keptMedia` : médias en conflit dont la version locale reste (seule ou avec la version
 * Confluence), donc à publier. undefined : doc ignorée (merge abandonné ou résolution périmée).
 */
export async function applyResolution(
  ctx: SyncCtx,
  c: DocConflict,
): Promise<{text: string; keptMedia: number} | undefined> {
  const resolved = await resolvedText(ctx, c)
  if (resolved === undefined) return undefined
  stageConflicts(c.marked.marked)
  const applied = applyMediaChoices(resolved, c.marked.marked)
  return {text: applied.text, keptMedia: c.marked.marked.length - applied.taken.length}
}
