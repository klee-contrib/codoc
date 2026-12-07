import {
  AppConfig,
  DocEntryConfig,
  GitLabConfig,
  MAINTAINED_IN,
  MaintainedIn,
} from '../types/codoc-types.js'
import {hasNoAtlassianEnvironments, parseAtlassianEnvironments} from './codoc-config-atlassian.js'
import {
  asStringList,
  loadRawConfig,
  RawDocEntry,
  RawGitLab,
  RawKeywordOverride,
} from './codoc-config-raw.js'

export {onlySingleEnv, resolveDocEnvironmentByKey as resolveDocEnvironment} from './codoc-config-atlassian.js'

let cache: AppConfig | undefined

// Valeur yaml (ou saisie) → MaintainedIn ; absente/vide → `both` (maintenue des deux côtés).
// Une valeur inconnue (faute de frappe) est une erreur : la prendre pour `both` changerait le sens de la synchro.
// Ex. `parseMaintainedIn("Code")` → `"code"`, `parseMaintainedIn(undefined)` → `"both"`, `"cod"` → erreur
export function parseMaintainedIn(raw: string | undefined): MaintainedIn {
  const v = raw?.trim().toLowerCase()
  if (!v) return 'both'
  const known = MAINTAINED_IN.find((m) => m === v)
  if (known) return known
  throw new Error(`maintainedIn invalide : « ${raw} » (attendu : ${MAINTAINED_IN.join(', ')})`)
}

function parseGitlab(raw: RawGitLab | undefined): GitLabConfig {
  return {baseUrl: raw?.baseUrl, defaultBranch: raw?.defaultBranch}
}

/** Ignore les overrides sans `path`, ou dont les `keywords` sont vides une fois normalisés. */
function parseKeywordOverrides(raw: RawKeywordOverride[] | undefined): DocEntryConfig['keywordOverrides'] {
  return (raw ?? [])
    .map((o) => ({path: o.path, keywords: asStringList(o.keywords)}))
    .filter((o): o is {path: string; keywords: string[]} => Boolean(o.path) && o.keywords.length > 0)
}

function parseDocs(raw: RawDocEntry[] | undefined): DocEntryConfig[] {
  return (raw ?? []).map((doc) => ({
    codocId: doc.codocId?.toString(),
    path: doc.path,
    maintainedIn: parseMaintainedIn(doc.maintainedIn),
    env: doc.env,
    imagesDir: doc.imagesDir,
    keywords: asStringList(doc.keywords),
    keywordOverrides: parseKeywordOverrides(doc.keywordOverrides),
    confluence: {
      title: doc.confluence?.title,
      parentPageId: doc.confluence?.parentPageId?.toString(),
      titlePrefix: doc.confluence?.titlePrefix,
    },
  }))
}

export function getGitlabConfig(): GitLabConfig {
  return parseGitlab(loadRawConfig().gitlab)
}

export function getCodocConfig(): AppConfig {
  if (cache) return cache

  const raw = loadRawConfig({required: true})

  cache = {
    atlassian: {environments: parseAtlassianEnvironments(raw)},
    gitlab: parseGitlab(raw.gitlab),
    docs: parseDocs(raw.docs),
  }

  return cache
}

export function getCodocConfigOrEmpty(): AppConfig {
  return hasNoAtlassianEnvironments(loadRawConfig()) ? getCodocConfigWithoutEnvs() : getCodocConfig()
}

/** Config sans aucun environnement Atlassian : n'exige pas leurs identifiants (commande ponctuelle). */
export function getCodocConfigWithoutEnvs(): AppConfig {
  const raw = loadRawConfig()
  return {
    atlassian: {environments: []},
    gitlab: parseGitlab(raw.gitlab),
    docs: parseDocs(raw.docs),
  }
}

/** À appeler après toute écriture de codoc.yaml en cours de process (ex. ajout d'un environnement ad-hoc),
 * pour qu'un prochain appel relise le fichier au lieu de servir l'état pré-écriture. */
export function resetCodocConfigCache(): void {
  cache = undefined
}
