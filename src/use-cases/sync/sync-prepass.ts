// Pré-passe du sync, avant toute modification (comme git) : 1. conversion à blanc des .md à publier (une erreur annule
// le sync), 2. questions (suppressions, adoptions de page) posées d'avance et mémorisées : le passage effectif reprend
// les réponses sans redemander. Les conflits de merge sont ensuite résolus ensemble (cf. resolveAllConflicts).
// Une question non prévue ici reste posée au moment voulu (la mémoire n'est qu'un cache).

import path from 'node:path'

import {ConfluenceClient} from '../../clients/confluence/confluence-client.js'
import {PROJECT_ROOT} from '../../config/codoc-paths.js'
import {fileExists, toPosixPath} from '../../services/files-service.js'
import {LockChild, PageState} from '../../services/lock/lock-file.js'
import {log, quietly} from '../../services/log/logger.js'
import {fetchPageOrUndefined, peekPage} from '../shared/fetch-page.js'
import {DocTarget} from '../shared/list-documents.js'
import {adoptionCandidate, checkRenderable, SyncCtx} from './sync-actions.js'
import {bothDocCase, bothDocs, sourceChanged} from './sync-both.js'
import {publishesLocal, SyncEntry} from './sync-entries.js'
import {orphanDeletion} from './sync-handlers.js'

interface Scope {
  matched: Array<{entry: SyncEntry; lock: PageState}>
  lockOrphans: Array<{lock: PageState}>
  yamlNew: SyncEntry[]
}

/** Cible à publier et la page qu'elle met à jour (undefined : création). */
interface Publish {
  entry: SyncEntry
  target: DocTarget
  existingId: string | undefined
  /** Empreinte au dernier sync (doc `both`) : inchangée → pas republiée par ce sync. */
  sourceHash?: string
}

/** Réponses mémorisées par question (libellé + message) : une même question n'est posée qu'une fois par sync. */
export function memoizeConfirm(confirm: SyncCtx['confirm']): SyncCtx['confirm'] {
  const answers = new Map<string, Promise<boolean>>()
  return (decision) => {
    const key = `${decision.label}\n${decision.message ?? ''}`
    let answer = answers.get(key)
    if (!answer) answers.set(key, (answer = confirm(decision)))
    return answer
  }
}

/** Cibles que le sync peut publier : docs `code` (toutes), docs `both` présentes en local. */
function publishTargets(ctx: SyncCtx, scope: Scope): Publish[] {
  const out: Publish[] = []
  const add = (entry: SyncEntry, lock: PageState | undefined) => {
    const targets = (ctx.codeTargetsByCodocId.get(entry.codocId!) ?? []).filter((t) => !t.isFolder)
    const children = new Map((lock?.children ?? []).map((c) => [toPosixPath(c.sourceFile), c]))
    for (const target of targets) {
      const prev: PageState | LockChild | undefined =
        entry.kind === 'page' ? lock : children.get(toPosixPath(target.sourceFile))
      out.push({
        entry,
        target,
        existingId: prev?.confluencePageId || undefined,
        sourceHash: entry.maintainedIn === 'both' ? prev?.sourceHash : undefined,
      })
    }
  }
  for (const {entry, lock} of scope.matched) if (entry.maintainedIn !== 'confluence') add(entry, lock)
  for (const entry of scope.yamlNew) {
    if (publishesLocal(entry)) add(entry, undefined)
  }
  return out
}

/** Doc `both` inchangée en local depuis le dernier sync : elle ne sera pas republiée telle quelle. */
const unchangedBoth = (p: Publish) =>
  !sourceChanged(p.target.markdown, p.target.imagesDir, p.target.sourceFile, p.sourceHash)

/** 1. Conversion à blanc : toutes les erreurs relevées d'un coup, sync annulé avant la moindre modification. */
async function checkConversions(ctx: SyncCtx, publishes: Publish[]): Promise<void> {
  const errors: string[] = []
  for (const p of publishes) {
    if (unchangedBoth(p)) continue
    try {
      const client = await ctx.registry.connect(p.entry.env)
      await quietly(() => checkRenderable(ctx, client, p.target))
    } catch (error) {
      errors.push(`${p.target.sourceFile} : ${(error as Error).message.trim()}`)
    }
  }
  if (errors.length) {
    throw new Error(
      `Sync annulé, aucune doc modifiée : ${errors.length} doc(s) ne peuvent pas être converties pour Confluence.\n` +
        errors.map((e) => `  - ${e}`).join('\n'),
    )
  }
}

/** Suppressions de docs retirées de la config (cf. handleLockOrphan). */
async function askOrphans(ctx: SyncCtx, orphans: Scope['lockOrphans']): Promise<void> {
  for (const {lock} of orphans) {
    const env = lock.environment ? ctx.envByKey.get(lock.environment) : undefined
    if (!env || lock.maintainedIn === 'both') continue
    const deletion = await orphanDeletion(await ctx.registry.connect(env), lock)
    if (deletion.kind !== 'local') await ctx.confirm(deletion.decision)
  }
}

/** Docs `both` supprimées d'un seul côté (cf. syncBothPage / syncBothFolder). */
async function askBothDeletions(ctx: SyncCtx, matched: Scope['matched']): Promise<void> {
  for (const {entry, lock} of matched) {
    if (entry.maintainedIn !== 'both') continue
    const client = await ctx.registry.connect(entry.env)
    for (const d of bothDocs(entry, lock)) {
      const localExists = fileExists(path.resolve(PROJECT_ROOT, d.relPath))
      const remote = await peekPage(ctx.pages, client, entry.env.key, d.pageId)
      const side = bothDocCase(remote, localExists, remote?.title ?? d.title, d.relPath)
      if (side.kind === 'remoteDeleted' || side.kind === 'localDeleted') await ctx.confirm(side.decision)
    }
  }
}

/** Pages à créer dont le titre est déjà pris dans l'espace : adoption demandée (cf. createPageOrThrowConflict). */
async function askAdoptions(ctx: SyncCtx, publishes: Publish[]): Promise<void> {
  for (const p of publishes) {
    const client: ConfluenceClient = await ctx.registry.connect(p.entry.env)
    if (p.existingId && (await fetchPageOrUndefined(client, p.existingId))) continue
    const candidate = await adoptionCandidate(client, p.target, p.target.parentPageId)
    if (candidate) await ctx.confirm(candidate.decision)
  }
}

/**
 * Pré-passe : conversion à blanc (lève si une doc ne peut pas être publiée), puis questions posées d'avance ;
 * `ctx.confirm` mémorise désormais les réponses. Rien n'est modifié.
 */
export async function prepareSync(ctx: SyncCtx, scope: Scope): Promise<void> {
  const publishes = publishTargets(ctx, scope)
  if (publishes.length) log.step0('Analyse des docs à synchroniser')
  await checkConversions(ctx, publishes)
  ctx.confirm = memoizeConfirm(ctx.confirm)
  await askOrphans(ctx, scope.lockOrphans)
  await askBothDeletions(ctx, scope.matched)
  await askAdoptions(ctx, publishes)
}
