// publish - Publie une doc locale (fichier ou dossier) vers Confluence et l'ajoute à codoc.yaml (symétrique de `pull`).

import path from 'path'

import {pageUrl} from '../../clients/confluence/utils/confluence-url.js'
import {
  getCodocConfigOrEmpty,
  getCodocConfigWithoutEnvs,
  onlySingleEnv,
  parseMaintainedIn,
} from '../../config/codoc-config.js'
import {loadRawConfig} from '../../config/codoc-config-raw.js'
import {INPUTS, inConfigInputs} from '../../config/codoc-inputs.js'
import {PROJECT_ROOT} from '../../config/codoc-paths.js'
import {generateRandomCodocId} from '../../services/codoc-id.js'
import {loadPublishState, savePublishState} from '../../services/lock/lock-file.js'
import {printAgentContextRefresh} from '../../services/log/agent-context-printer.js'
import {refreshAgentContexts} from '../agent-context/agent-context.js'
import {log} from '../../services/log/logger.js'
import {fileExists, isDirectory, readFile, toPosixPath} from '../../services/files-service.js'
import {getDefaultBranch} from '../../services/git/default-branch.js'
import {resolveInputs} from '../../services/resolve-inputs.js'
import {AppConfig, ConfluenceConfig, DocEntryConfig, MaintainedIn} from '../../types/codoc-types.js'
import {extractH1} from '../../services/conversion/shared/page-title.js'
import {DocTarget, expandDocEntry} from '../shared/list-documents.js'
import {EnvRegistry} from '../shared/confluence-client-registry.js'
import {appendToDocsConfig, buildYamlEntry, removeDocsConfigEntries} from '../shared/codoc-yaml.js'
import {matchEnvByDomain, pickEnvInteractive, selectEnvs} from '../shared/env-select.js'
import {resolveConfiguredAccess, resolveEnvForDomain, resolveUnknownEnv, TargetEnv} from '../shared/ad-hoc-env.js'
import {publishCode, selfParentCandidate, SyncCtx} from '../sync/sync-actions.js'
import {cleanDocPath, isFolderPath} from '../shared/doc-path.js'
import {SyncEntry} from '../sync/sync-entries.js'
import {syncMatched, syncNew} from '../sync/sync-handlers.js'
import {parsePageUrl} from '../shared/parse-page-url.js'

async function askAdHocBaseUrl(): Promise<string> {
  const {adHocBaseUrl} = await resolveInputs(INPUTS, {adHocBaseUrl: {}})
  return new URL(adHocBaseUrl).hostname
}

async function askParentPage(env: ConfluenceConfig | undefined): Promise<string> {
  const suggested = env?.defaultParentPageId ? pageUrl(env.baseUrl, env.spaceKey, env.defaultParentPageId) : undefined
  const {parentPage} = await resolveInputs(INPUTS, {parentPage: {optional: true, suggested}})
  return parentPage ?? ''
}

export interface PublishFlags {
  inConfig?: boolean
  keepExisting?: boolean
  parentPage?: string
  title?: string
  prefix?: string
  maintainedIn?: string
}

export interface PublishInput {
  env: ConfluenceConfig
  /** Publication ponctuelle : environnement absent de codoc.yaml, rien n'est enregistré. */
  adHoc: boolean
  codocId: string
  existingDoc?: DocEntryConfig
  keepExisting: boolean
  relPath: string
  yamlPath: string
  abs: string
  isDir: boolean
  parentPageId?: string
  title?: string
  titlePrefix?: string
  maintainedIn: MaintainedIn
  imagesDir?: string
  entry: SyncEntry
  syntheticDoc: DocEntryConfig
}

interface ParentAndEnv extends TargetEnv {
  parentPageId: string
}

/** Depuis une URL brute (ou "" = aucun parent) : extrait le pageId et déduit l'env de son domaine. */
async function envAndParentFromRaw(config: AppConfig, raw: string): Promise<ParentAndEnv> {
  if (!raw) return {env: await pickEnvInteractive(config), adHoc: false, parentPageId: ''}

  const {pageId, domain, spaceKey} = parsePageUrl(raw)
  const match = matchEnvByDomain(config.atlassian.environments, domain)
  if (match) return {env: match, adHoc: false, parentPageId: pageId}

  // Domaine absent de codoc.yaml : ajout de l'environnement proposé, sinon publication ponctuelle.
  const target = await resolveUnknownEnv(domain, {requireSpaceKey: true, knownSpaceKey: spaceKey})
  return {...target, parentPageId: pageId}
}

/**
 * Résout la page parente cible ET l'environnement en une seule étape : flag (URL) → config
 * conservée (--keep-existing) → prompt (URL, pré-rempli seulement si un unique environnement est
 * configuré). L'environnement se déduit du domaine de l'URL - sauf en cas de config conservée, où
 * il reste figé à celui déjà suivi (ne doit jamais changer silencieusement au gré d'une URL resaisie).
 */
async function resolveParentAndEnv(
  config: AppConfig,
  flagParentPage: string | undefined,
  kept: DocEntryConfig | undefined,
  target: TargetEnv | undefined,
): Promise<ParentAndEnv> {
  // Environnement déjà résolu depuis la page parente (flag, ou saisie en début de commande).
  if (target) return {...target, parentPageId: flagParentPage ? parsePageUrl(flagParentPage).pageId : ''}

  // 1. Flag explicite : priorité absolue.
  if (flagParentPage !== undefined) return envAndParentFromRaw(config, flagParentPage)

  // 2. Config conservée : l'env suit toujours kept.env, jamais une URL resaisie.
  if (kept) {
    const env = kept.env ? selectEnvs(config, kept.env)[0] : await pickEnvInteractive(config)
    const keptParentPageId = kept.confluence.parentPageId
    if (keptParentPageId !== undefined) return {env, adHoc: false, parentPageId: keptParentPageId}

    const raw = await askParentPage(env)
    return {env, adHoc: false, parentPageId: raw ? parsePageUrl(raw).pageId : raw}
  }

  // 3. Ni flag ni config conservée : prompt, pré-rempli seulement si un unique environnement existe.
  const raw = await askParentPage(onlySingleEnv(config.atlassian.environments))
  return envAndParentFromRaw(config, raw)
}

/** Lit la cible (fichier ou dossier), valide, et résout chaque information (flag → config → prompt). */
async function collectPublishInput(
  config: AppConfig,
  inputPath: string,
  flags: PublishFlags,
  target: TargetEnv | undefined,
): Promise<PublishInput> {
  const raw = inputPath.trim()
  if (!raw) throw new Error('Chemin local requis.')

  const relPath = toPosixPath(raw).replace(/^\.\//, '').replace(/\/+$/, '')
  const abs = path.resolve(PROJECT_ROOT, relPath)
  if (!fileExists(abs)) throw new Error(`Introuvable : ${relPath}`)

  const isDir = isDirectory(abs)
  if (!isDir && !relPath.endsWith('.md')) {
    throw new Error('Le fichier doit être un .md (ou indique un dossier).')
  }
  const kind = isDir ? 'folder' : 'page'
  const yamlPath = isDir ? `${relPath}/**` : relPath

  const existingDoc = config.docs.find((d) => cleanDocPath(d.path) === relPath)
  let keepExisting = false
  if (existingDoc) {
    log.warning1(`Une entrée codoc.yaml existe déjà pour "${existingDoc.path}".`)
    log.info4(`Titre        : ${existingDoc.confluence.title ?? '(aucun)'}`)
    log.info4(`Préfixe      : ${existingDoc.confluence.titlePrefix ?? '(aucun)'}`)
    log.info4(`parentPageId : ${existingDoc.confluence.parentPageId ?? '(aucun)'}`)
    log.info4(`maintainedIn : ${existingDoc.maintainedIn}`)
    keepExisting = (await resolveInputs(INPUTS, {keepExisting: {flag: flags.keepExisting, suggested: true}}))
      .keepExisting
    if (!keepExisting) {
      log.warning1("L'existant est conservé ; une nouvelle entrée séparée est créée.")
    }
  }
  const kept = keepExisting ? existingDoc : undefined

  const codocId = kept?.codocId ?? generateRandomCodocId()

  const {
    env,
    adHoc,
    parentPageId: rawParentPageId,
  } = await resolveParentAndEnv(config, flags.parentPage, kept, target)
  const parentPageId = rawParentPageId || undefined

  const h1 = isDir ? undefined : extractH1(readFile(abs))
  const answers = await resolveInputs(INPUTS, {
    title: {
      flag: flags.title,
      existing: kept?.confluence.title,
      suggested: h1 ?? path.basename(abs, '.md'),
      when: !isDir,
    },
    // Applicable aussi bien à une page unique qu'à un dossier (préfixe chaque page générée) - cf.
    // buildDocTarget/buildFolderHierarchy dans list-documents.ts.
    prefix: {flag: flags.prefix, existing: kept?.confluence.titlePrefix, optional: true},
    // both (défaut) → merge 3-way ; code → le .md local fait foi ; confluence → la page fait foi
    // (source de vérité pour les prochains `codoc sync` - n'affecte pas la publication en cours,
    // toujours code → Confluence).
    maintainedIn: {flag: flags.maintainedIn, existing: kept?.maintainedIn, suggested: 'both'},
  })
  const title = answers.title
  const titlePrefix = answers.prefix || undefined
  const maintainedIn = parseMaintainedIn(answers.maintainedIn)

  // Dossier d'images de l'entrée existante (ou d'une entrée qui couvre ce chemin) : sans lui, les pièces jointes
  // rangées au pull (media cards, PDF…) partiraient en liens GitLab.
  const imagesDir = existingDoc?.imagesDir ?? coveringDoc(config, relPath)?.imagesDir

  const syntheticDoc: DocEntryConfig = {
    codocId,
    path: yamlPath,
    maintainedIn,
    env: env.key,
    imagesDir,
    confluence: {title, titlePrefix, parentPageId},
  }

  // entry.maintainedIn reste 'code' en dur, INDÉPENDAMMENT du maintainedIn résolu ci-dessus :
  // syncMatched/syncNew (sync-handlers.ts) lisent ce champ pour choisir la direction de sync
  // (code === push vers Confluence, confluence === rapatrie et écrase le fichier local). L'action
  // de `publish` est toujours un envoi local → Confluence ; seule l'entrée yaml persistée (et
  // syntheticDoc, pour l'expansion des cibles) enregistre la source de vérité pour les prochains sync.
  const entry: SyncEntry = {
    codocId,
    kind,
    path: yamlPath,
    localPath: abs,
    relPath,
    maintainedIn: 'code',
    env,
    parentPageId,
    title,
  }

  return {
    env,
    adHoc,
    codocId,
    existingDoc,
    keepExisting,
    relPath,
    yamlPath,
    abs,
    isDir,
    parentPageId,
    title,
    titlePrefix,
    maintainedIn,
    imagesDir,
    entry,
    syntheticDoc,
  }
}

/** Entrée codoc.yaml dont le dossier contient `relPath`. Ex. `doc/x/**` couvre `doc/x/a` et `doc/x/a/p.md`. */
function coveringDoc(config: AppConfig, relPath: string): DocEntryConfig | undefined {
  return config.docs.find((d) => isFolderPath(d.path) && relPath.startsWith(`${cleanDocPath(d.path)}/`))
}

/** Écrit/met à jour l'entrée yaml correspondant à la publication. */
async function persistYamlEntry(input: PublishInput, isReplacement: boolean): Promise<void> {
  const yamlEntry = buildYamlEntry({
    localPath: input.yamlPath,
    title: input.title,
    titlePrefix: input.titlePrefix,
    parentPageId: input.parentPageId,
    maintainedIn: input.maintainedIn,
    env: input.env.key,
    codocId: input.codocId,
    imagesDir: input.imagesDir,
  })

  if (isReplacement && input.existingDoc) {
    await removeDocsConfigEntries([input.existingDoc.path])
    await appendToDocsConfig(yamlEntry)
    log.success1('[UPDATED] codoc.yaml : entrée mise à jour')
  } else {
    await appendToDocsConfig(yamlEntry)
    log.success1('[CREATED] codoc.yaml : entrée ajoutée')
  }
}

/** Intégration dans codoc.yaml : flag `--in-config` → prompt unique en fin de commande, que la doc
 * soit déjà suivie (mise à jour) ou nouvelle (ajout). Sur refus, la publication a quand même eu lieu -
 * ni l'entrée yaml ni le lock ne sont touchés (publication ponctuelle et "utilitaire", volontairement
 * hors suivi : aucune trace ne subsiste pour comparer un futur republish par ID). Retourne la décision
 * pour que l'appelant sache s'il doit aussi persister le lock. */
async function maybePersistYamlEntry(
  input: PublishInput,
  inConfigFlag: boolean | undefined,
): Promise<boolean> {
  if (input.adHoc) {
    if (inConfigFlag) log.warning1('--in-config ignoré : publication ponctuelle (environnement absent de codoc.yaml).')
    log.warning1('[SKIPPED] codoc.yaml et codoc.lock non modifiés - publication ponctuelle, hors suivi.')
    return false
  }

  const isReplacement = input.keepExisting && Boolean(input.existingDoc)
  const {inConfig: addToConfig} = await resolveInputs(inConfigInputs(isReplacement ? 'replacement' : 'page'), {
    inConfig: {flag: inConfigFlag, suggested: true},
  })
  if (addToConfig) {
    await persistYamlEntry(input, isReplacement)
  } else {
    log.warning1(
      '[SKIPPED] codoc.yaml et codoc.lock non modifiés - publication ponctuelle, hors suivi ' +
        '(pas de comparaison future par ID).',
    )
  }
  return addToConfig
}

/**
 * `--parent-page` désigne la page publiée elle-même (même titre que le document, préfixe compris) : elle est mise à
 * jour en place, sous son parent actuel, au lieu d'en créer une sous-page homonyme. Après confirmation, la cible,
 * l'entrée et l'entrée yaml prennent ce parent ; renvoie l'id de la page à mettre à jour.
 */
export async function adoptSelfParent(ctx: SyncCtx, input: PublishInput, targets: DocTarget[]): Promise<string | undefined> {
  const target = targets.find((t) => !t.isFolder)
  if (input.isDir || !target || !input.parentPageId) return undefined
  const client = await ctx.registry.connect(input.env)
  const self = await selfParentCandidate(client, target, input.parentPageId)
  if (!self || !(await ctx.confirm(self.decision))) return undefined
  log.info3(`La page parente donnée est "${target.title}" elle-même : mise à jour en place, sous son parent actuel.`)
  input.parentPageId = self.parentId
  input.entry.parentPageId = self.parentId
  input.syntheticDoc.confluence.parentPageId = self.parentId
  target.parentPageId = self.parentId
  return self.id
}

export async function publish(inputPath: string, flags: PublishFlags = {}): Promise<void> {
  // 1. Environnement cible : déduit de la page parente quand elle est connue d'emblée (flag, ou saisie si codoc.yaml
  // ne déclare aucun environnement) - un domaine absent de codoc.yaml est traité avant toute saisie d'identifiants.
  const hasEnvs = Object.keys(loadRawConfig().atlassian?.environments ?? {}).length > 0
  const parentPage = flags.parentPage ?? (hasEnvs ? undefined : await askParentPage(undefined))
  let target: TargetEnv | undefined
  if (parentPage || (parentPage === '' && !hasEnvs)) {
    const parsed = parentPage ? parsePageUrl(parentPage) : undefined
    const domain = parsed?.domain ?? (await askAdHocBaseUrl())
    target = await resolveEnvForDomain(domain, {requireSpaceKey: true, knownSpaceKey: parsed?.spaceKey})
  } else {
    await resolveConfiguredAccess()
  }

  // 2. Config (sans les docs suivies pour une publication ponctuelle : rien ne doit s'y rattacher)
  const config = target?.adHoc ? {...getCodocConfigWithoutEnvs(), docs: []} : getCodocConfigOrEmpty()

  log.startProcess('Publication local → Confluence')

  // 3. Validation + résolution des informations (flag → config → prompt)
  const input = await collectPublishInput(config, inputPath, {...flags, parentPage}, target)

  // 4. Expansion des cibles (fichier unique, ou dossiers + pages pour un glob).
  const targets = await expandDocEntry(input.syntheticDoc, input.env)
  if (!targets.length) throw new Error(`Aucun fichier .md à publier sous "${input.relPath}".`)

  // 5. State + registry (clients par env)
  const state = loadPublishState()
  const now = new Date().toISOString()
  const ctx: SyncCtx = {
    config,
    registry: new EnvRegistry(),
    // input.env peut être absent de la config (ponctuel, ou ajouté à codoc.yaml en cours de commande).
    envByKey: new Map([...config.atlassian.environments, input.env].map((e) => [e.key, e])),
    now,
    confirm: () => Promise.resolve(true),
    codeTargetsByCodocId: new Map([[input.codocId, targets]]),
    defaultBranch: await getDefaultBranch(),
    lock: state,
  }

  // 6. Publication (throw explicite si titre déjà pris ailleurs ; sinon màj/création).
  log.blank()
  log.step1('Publication')
  const lockHit = state.pages[input.codocId]
  const selfId = await adoptSelfParent(ctx, input, targets)
  const published = selfId
    ? await publishCode(ctx, input.entry, selfId)
    : lockHit
      ? await syncMatched(ctx, input.entry, lockHit)
      : await syncNew(ctx, input.entry)
  if (!published) throw new Error(`Aucun fichier .md à publier sous "${input.relPath}".`)

  // 7. Persistance yaml (résolue via --in-config) + lock, uniquement si on garde une trace de cette doc.
  const addToConfig = await maybePersistYamlEntry(input, flags.inConfig)
  if (addToConfig) {
    state.pages[input.codocId] = {...published, maintainedIn: input.maintainedIn}
    state.lastPublished = state.lastPublished || now
    savePublishState(state)
    log.success1('[UPDATED] codoc.lock mis à jour')
    printAgentContextRefresh(refreshAgentContexts())
  }

  log.finalBanner('Publication terminée', {
    'Doc locale': input.yamlPath,
    Environnement: input.env.key,
    ...(input.isDir
      ? {'Pages publiées': String(targets.filter((t) => !t.isFolder).length)}
      : {Page: targets.find((t) => !t.isFolder)?.title ?? input.title}),
  })
}
