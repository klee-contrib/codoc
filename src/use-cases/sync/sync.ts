// Sync piloté par `codocId` (lien stable yaml ↔ lock). Pré-passe sans rien modifier : conversion à blanc des docs
// à publier, questions posées d'avance, puis en interactif conflits de toutes les docs résolus ensemble (erreur ou
// abandon → sync annulé). Puis passe 1 : entrées du lock (orphelines →
// suppression, appariées → publish/pull), passe 2 : nouvelles entrées yaml. Le lock est enregistré après chaque doc.
// Enfin, import des tickets Jira (`codoc jira pull`) si codoc.yaml en déclare.

import {getCodocConfig} from '../../config/codoc-config.js'
import {hasJiraIssues} from '../../config/codoc-config-jira.js'
import {closeDrawioRenderer} from '../../services/conversion/confluenceToMarkdown/diagrams/drawio-to-image.js'
import {loadPublishState, PageState, savePublishState} from '../../services/lock/lock-file.js'
import {printAgentContextRefresh} from '../../services/log/agent-context-printer.js'
import {log} from '../../services/log/logger.js'
import {getDefaultBranch} from '../../services/git/default-branch.js'
import {resolveInputs} from '../../services/resolve-inputs.js'
import {refreshAgentContexts} from '../agent-context/agent-context.js'
import {jiraPull} from '../jira/jira-pull.js'
import {DocTarget, listDocumentTargets} from '../shared/list-documents.js'
import {EnvRegistry} from '../shared/confluence-client-registry.js'
import {selectEnvs} from '../shared/env-select.js'
import {SyncCtx} from './sync-actions.js'
import {associateByCodocId, validateCodocIds} from './sync-associate.js'
import {buildSyncEntries} from './sync-entries.js'
import {resolveAllConflicts} from './sync-both.js'
import {prepareSync} from './sync-prepass.js'
import {handleLockOrphan, syncMatched, syncNew} from './sync-handlers.js'

export interface SyncOptions {
  /** Ne synchronise que cet environnement (clé). Par défaut : tous. */
  env?: string
  /** Réponse automatique aux suppressions/adoptions de page : true = accepte tout, false = refuse
   * tout, undefined = demande à chaque cas. */
  confirm?: boolean
  /** Importe aussi les tickets Jira (`jira.issues`) après les docs. Par défaut : oui, sauf avec `env`. */
  jira?: boolean
}

export async function sync(opts: SyncOptions = {}): Promise<void> {
  log.startProcess('Synchronisation de la documentation...')

  const config = getCodocConfig()
  const envByKey = new Map(config.atlassian.environments.map((e) => [e.key, e]))
  const targetEnv = opts.env
  // Garde-fou : lève si la clé est inconnue.
  selectEnvs(config, targetEnv)
  if (targetEnv) {
    log.info0(`Environnement ciblé : ${targetEnv}`)
    log.blank()
  }
  if (opts.confirm === false) {
    log.info0(
      "--no-confirm : les suppressions et adoptions nécessitant confirmation sont refusées (rien de risqué n'est fait).",
    )
    log.blank()
  }

  const previousState = loadPublishState()
  const now = new Date().toISOString()

  // Périmètre : entrées yaml et lock de l'environnement ciblé (les autres restent intacts).
  const entries = buildSyncEntries(config).filter((e) => !targetEnv || e.env.key === targetEnv)
  const scopedLock: Record<string, PageState> = {}
  const keptOutOfScope: Record<string, PageState> = {}
  for (const [key, p] of Object.entries(previousState.pages)) {
    ;(!targetEnv || p.environment === targetEnv ? scopedLock : keptOutOfScope)[key] = p
  }

  // Garde-fou : codocId présents et uniques (yaml + lock) - pas de mauvaise association.
  validateCodocIds(entries)

  // Cibles maintenues côté code ou des deux côtés (expansion des globs incluse), groupées par codocId.
  const codeTargetsByCodocId = new Map<string, DocTarget[]>()
  for (const t of await listDocumentTargets()) {
    if (t.maintainedIn === 'confluence' || !t.codocId) continue
    const list = codeTargetsByCodocId.get(t.codocId)
    if (list) list.push(t)
    else codeTargetsByCodocId.set(t.codocId, [t])
  }

  const assoc = associateByCodocId(scopedLock, entries)

  const ctx: SyncCtx = {
    config,
    registry: new EnvRegistry(),
    envByKey,
    now,
    confirm: async (decision) =>
      (await resolveInputs({decision}, {decision: {flag: opts.confirm, suggested: false}})).decision,
    codeTargetsByCodocId,
    defaultBranch: await getDefaultBranch(),
    lock: previousState,
    interactive: Boolean(process.stdin.isTTY),
    pages: new Map(),
  }

  const newPages: Record<string, PageState> = {...keptOutOfScope}
  // codocId déjà traités : en cas d'erreur, les autres gardent leur état précédent du lock.
  const handled = new Set<string>()
  // Lock enregistré après chaque doc : une doc mise à jour l'est aussi dans le lock (base du prochain merge 3-way).
  const saveProgress = () => {
    const untouched = Object.entries(scopedLock).filter(([codocId]) => !handled.has(codocId))
    savePublishState({...previousState, pages: {...Object.fromEntries(untouched), ...newPages}})
  }
  const done = (codocId: string, state: PageState | null | undefined) => {
    handled.add(codocId)
    if (state) newPages[codocId] = state
    saveProgress()
  }

  try {
    // Avant la moindre modification : conversion à blanc des docs à publier, questions posées d'avance, puis
    // conflits de toutes les docs résolus ensemble.
    await prepareSync(ctx, assoc)
    if (ctx.interactive && !(await resolveAllConflicts(ctx, assoc.matched))) {
      log.endProcess('Sync annulé : aucune doc modifiée (ni en local, ni sur Confluence, ni dans codoc.lock).')
      return
    }

    // Passe 1 - orphelins du lock.
    if (assoc.lockOrphans.length) {
      log.info0(`${assoc.lockOrphans.length} entrée(s) de lock sans config :`)
      log.blank()
    }
    for (const {codocId, lock} of assoc.lockOrphans) {
      done(codocId, await handleLockOrphan(ctx, lock))
    }

    // Passe 1 - appariés.
    if (assoc.matched.length) {
      log.blank()
      log.info0(`${assoc.matched.length} doc(s) suivie(s) :`)
      log.blank()
    }
    for (const {entry, lock} of assoc.matched) {
      done(entry.codocId!, await syncMatched(ctx, entry, lock))
    }

    // Passe 2 - nouvelles entrées yaml.
    if (assoc.yamlNew.length) {
      log.blank()
      log.info0(`${assoc.yamlNew.length} nouvelle(s) doc(s) :`)
      log.blank()
    }
    for (const entry of assoc.yamlNew) {
      done(entry.codocId!, await syncNew(ctx, entry))
    }
  } catch (error) {
    // Les pages déjà publiées/tirées restent connues du lock (base du prochain merge 3-way).
    if (handled.size) {
      saveProgress()
      log.warning1(`Synchronisation interrompue : codoc.lock enregistré pour les ${handled.size} doc(s) déjà traitée(s).`)
    }
    throw error
  } finally {
    await closeDrawioRenderer()
  }

  savePublishState({...previousState, lastPublished: now, pages: newPages})
  log.endProcess(`codoc.lock mis à jour (${Object.keys(newPages).length} entrée(s)).`)

  if (opts.jira ?? !targetEnv) await pullJiraAfterSync(opts.confirm)

  printAgentContextRefresh(refreshAgentContexts())
}

/**
 * Import des tickets Jira en fin de sync, si codoc.yaml en déclare. Un échec (identifiants, réseau…) n'annule pas
 * les docs déjà synchronisées : avertissement et code de sortie en erreur.
 */
async function pullJiraAfterSync(confirm: boolean | undefined): Promise<void> {
  if (!hasJiraIssues()) return
  log.blank()
  try {
    await jiraPull({confirm})
  } catch (error) {
    log.warning1(`Import des tickets Jira impossible : ${(error as Error).message.trim()}`)
    process.exitCode = 1
  }
}
