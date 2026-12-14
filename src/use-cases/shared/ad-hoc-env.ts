import {getCodocConfig, resetCodocConfigCache} from '../../config/codoc-config.js'
import {loadRawConfig} from '../../config/codoc-config-raw.js'
import {confluenceEnvVarNames} from '../../config/codoc-config-atlassian.js'
import {
  confluenceAccessInputs,
  DEFAULT_CONFLUENCE_TOKEN_VAR,
  DEFAULT_CONFLUENCE_USER_VAR,
  defaultCredentialInputs,
  unknownEnvInputs,
} from '../../config/codoc-inputs.js'
import {CONFIG_PATH} from '../../config/codoc-paths.js'
import {fileExists} from '../../services/files-service.js'
import {log} from '../../services/log/logger.js'
import {consoleContext, InputsContext, requestAll, resolveInputs} from '../../services/resolve-inputs.js'
import {ConfluenceConfig} from '../../types/codoc-types.js'
import {addAtlassianEnvironment} from './codoc-yaml.js'
import {envKeyFromDomain, matchEnvByDomain} from './env-select.js'

export interface TargetEnv {
  env: ConfluenceConfig
  /** Commande ponctuelle : ni codoc.yaml ni codoc.lock ne sont modifiés. */
  adHoc: boolean
}

interface UnknownEnvOptions {
  /** spaceKey indispensable même en ponctuel (publish). */
  requireSpaceKey: boolean
  /** spaceKey lu dans l'URL, s'il y figure. */
  knownSpaceKey?: string
}

/** Identifiants des environnements de codoc.yaml : variables d'environnement, sinon saisie (sauvegarde proposée). */
export async function resolveConfiguredAccess(): Promise<void> {
  const access = confluenceAccessInputs(loadRawConfig().atlassian?.environments)
  await resolveInputs(access, requestAll(access))
}

export function isConfiguredDomain(domain: string): boolean {
  return Object.values(loadRawConfig().atlassian?.environments ?? {}).some(
    (env) => URL.canParse(env?.baseUrl ?? '') && new URL(env!.baseUrl!).hostname === domain,
  )
}

/** Environnement de codoc.yaml correspondant au domaine (identifiants résolus), sinon `resolveUnknownEnv`. */
export async function resolveEnvForDomain(domain: string, options: UnknownEnvOptions): Promise<TargetEnv> {
  if (!isConfiguredDomain(domain)) return resolveUnknownEnv(domain, options)
  await resolveConfiguredAccess()
  return {env: matchEnvByDomain(getCodocConfig().atlassian.environments, domain)!, adHoc: false}
}

/**
 * Domaine Atlassian absent de codoc.yaml. Si codoc.yaml existe, propose d'y ajouter l'environnement AVANT toute
 * saisie d'identifiants (pour qu'ils puissent être sauvegardés dans .env-codoc sous la clé de cet environnement).
 * Sans codoc.yaml, ou sur refus, la commande est ponctuelle.
 */
export async function resolveUnknownEnv(
  domain: string,
  options: UnknownEnvOptions,
  context: InputsContext = consoleContext(),
): Promise<TargetEnv> {
  const key = envKeyFromDomain(domain, Object.keys(loadRawConfig().atlassian?.environments ?? {}))
  const baseUrl = `https://${domain}`
  const knownSpaceKey = options.knownSpaceKey?.trim() || undefined

  log.blank()
  if (fileExists(CONFIG_PATH)) {
    log.warning1(`Environnement ${baseUrl} non défini dans codoc.yaml.`)
    const {addEnv} = await resolveInputs(
      unknownEnvInputs(key, baseUrl),
      {addEnv: {suggested: context.interactive}},
      context,
    )
    if (addEnv) {
      const env = await addEnvToConfig(key, baseUrl, knownSpaceKey)
      if (env) return {env, adHoc: false}
    }
  } else {
    log.warning1(`Pas de codoc.yaml dans le dossier courant : ${baseUrl} est utilisé sans configuration.`)
  }

  log.info1('Commande ponctuelle : ni codoc.yaml ni codoc.lock ne seront modifiés.')
  return {env: await askAdHocEnv(key, baseUrl, options.requireSpaceKey, knownSpaceKey, context), adHoc: true}
}

/** Ajoute l'environnement à codoc.yaml, puis demande ses identifiants (sauvegarde proposée dans .env-codoc).
 * Renvoie undefined si codoc.yaml n'a pas pu être modifié (la commande devient alors ponctuelle). */
async function addEnvToConfig(
  key: string,
  baseUrl: string,
  knownSpaceKey: string | undefined,
): Promise<ConfluenceConfig | undefined> {
  if (knownSpaceKey) log.info1(`spaceKey "${knownSpaceKey}" déduit de l'URL.`)
  const {spaceKey} = await resolveInputs(unknownEnvInputs(key, baseUrl), {spaceKey: {flag: knownSpaceKey}})

  const result = await addAtlassianEnvironment(key, baseUrl, spaceKey)
  if (result === 'manual' || result === 'exists') {
    log.warning1(
      result === 'manual'
        ? `Structure de codoc.yaml non reconnue automatiquement - ajoute toi-même : ` +
            `atlassian.environments.${key} : baseUrl: ${baseUrl}, spaceKey: ${spaceKey}.`
        : `Un environnement "${key}" existe déjà dans codoc.yaml - rien n'a été modifié.`,
    )
    return undefined
  }
  log.success1(`[UPDATED] codoc.yaml : environnement "${key}" ajouté.`)
  resetCodocConfigCache()

  // getCodocConfig exige les identifiants de tous les environnements, dont le nouveau.
  await resolveConfiguredAccess()
  return getCodocConfig().atlassian.environments.find((e) => e.key === key)
}

/** Contexte dont les réponses ne sont pas mémorisées. */
const withoutRemember = (context: InputsContext): InputsContext => ({...context, remember: () => Promise.resolve()})

async function askAdHocEnv(
  key: string,
  baseUrl: string,
  requireSpaceKey: boolean,
  knownSpaceKey: string | undefined,
  context: InputsContext,
): Promise<ConfluenceConfig> {
  if (knownSpaceKey) log.info1(`spaceKey "${knownSpaceKey}" déduit de l'URL.`)
  const answers = await resolveInputs(
    unknownEnvInputs(key, baseUrl),
    {
      spaceKey: {flag: knownSpaceKey, when: requireSpaceKey},
      isolatedSpaceKey: {flag: knownSpaceKey, optional: true, when: !requireSpaceKey},
    },
    withoutRemember(context),
  )
  const {username, apiToken} = await askAdHocCredentials(key, baseUrl, context)
  return {
    key,
    baseUrl,
    username,
    apiToken,
    spaceKey: answers.spaceKey ?? answers.isolatedSpaceKey ?? '',
    jira: {},
  }
}

/**
 * Identifiants d'une commande ponctuelle, par ordre de priorité :
 * 1. `CONFLUENCE_<CLÉ>_USERNAME` / `_API_TOKEN` propres au domaine, s'ils sont définis ;
 * 2. `CONFLUENCE_USERNAME` / `CONFLUENCE_API_KEY`, après confirmation (refus → saisie sans sauvegarde) ;
 * 3. sinon saisie, sauvegarde proposée sous ces noms par défaut.
 */
async function askAdHocCredentials(
  key: string,
  baseUrl: string,
  context: InputsContext,
): Promise<{apiToken: string; username: string}> {
  const {userVar, tokenVar} = confluenceEnvVarNames(key)
  const read = (name: string) => context.env[name]?.trim() || undefined
  const [domainUser, domainToken] = [read(userVar), read(tokenVar)]
  if (domainUser && domainToken) return {username: domainUser, apiToken: domainToken}

  const [defaultUser, defaultToken] = [read(DEFAULT_CONFLUENCE_USER_VAR), read(DEFAULT_CONFLUENCE_TOKEN_VAR)]
  const defaults = defaultCredentialInputs(baseUrl, defaultUser)
  if (defaultUser && defaultToken) {
    const {useDefaults} = await resolveInputs(defaults, {useDefaults: {suggested: true}}, context)
    if (useDefaults) return {username: defaultUser, apiToken: defaultToken}
    return resolveInputs(unknownEnvInputs(key, baseUrl), {username: {}, apiToken: {}}, withoutRemember(context))
  }

  return resolveInputs(defaults, {username: {}, apiToken: {}}, context)
}
