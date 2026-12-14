// Section `jira:` de codoc.yaml → configuration de l'import des tickets (`codoc jira pull`).
// Lue à la demande : un projet sans import Jira n'a ni à la remplir ni à fournir d'identifiants Jira.

import {JiraConfig, JiraIssuesEntryConfig} from '../types/codoc-types.js'
import {confluenceEnvVarNames} from './codoc-config-atlassian.js'
import {loadRawConfig, RawCodocConfig, RawJiraIssuesEntry} from './codoc-config-raw.js'

export const JIRA_USER_VAR = 'JIRA_USERNAME'
export const JIRA_TOKEN_VAR = 'JIRA_API_TOKEN'

/** Taille maximale par défaut d'une pièce jointe téléchargée. */
export const DEFAULT_MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024

/** Réduction par défaut des images téléchargées : 1920 px de large, WebP qualité 80. */
const DEFAULT_IMAGE_COMPRESSION = {maxWidth: 1920, quality: 80} as const

/** Entier yaml dans [min, max] ; `fallback` si absent. Ex. `intIn("90", 1, 100, 80, 'q')` → 90 */
function intIn(raw: string | number | undefined, min: number, max: number, fallback: number, at: string): number {
  if (raw === undefined || raw === '') return fallback
  const n = Number(raw)
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${at} invalide : « ${raw} » (attendu : entier de ${min} à ${max})`)
  return n
}

const SIZE_UNITS: Record<string, number> = {'': 1, b: 1, kb: 1024, mb: 1024 ** 2, gb: 1024 ** 3}

/**
 * Taille yaml → octets. Nombre nu = octets ; unités B, KB, MB, GB (base 1024, casse et espace indifférents).
 * Ex. `parseSize("5MB")` → 5 242 880, `parseSize("1.5 kb")` → 1536, `parseSize(2048)` → 2048, `parseSize("5 Mo")` → erreur
 */
export function parseSize(raw: string | number): number {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) return Math.floor(raw)
  const m = String(raw).trim().toLowerCase().match(/^(\d+(?:\.\d+)?)\s*([kmg]?b)?$/)
  if (!m) throw new Error(`Taille invalide : « ${raw} » (attendu : nombre d'octets ou 500KB, 5MB, 1GB)`)
  return Math.floor(Number(m[1]) * SIZE_UNITS[m[2] ?? ''])
}

/** URL sans `/` final. Ex. `https://x.atlassian.net/` → `https://x.atlassian.net` */
function trimUrl(url: string): string {
  return url.trim().replace(/\/+$/, '')
}

function hostOf(url: string): string | undefined {
  try {
    return new URL(url).host.toLowerCase()
  } catch {
    return undefined
  }
}

/**
 * URL Jira : `jira.baseUrl`, sinon celle de l'unique environnement Atlassian (Jira et Confluence Cloud partagent
 * le domaine `*.atlassian.net`). `undefined` si rien ne permet de la déduire.
 */
export function resolveJiraBaseUrl(raw: RawCodocConfig): string | undefined {
  if (raw.jira?.baseUrl) return trimUrl(raw.jira.baseUrl)
  const envs = Object.values(raw.atlassian?.environments ?? {})
  return envs.length === 1 && envs[0].baseUrl ? trimUrl(envs[0].baseUrl) : undefined
}

/**
 * Identifiants Jira : `JIRA_USERNAME` / `JIRA_API_TOKEN`, sinon ceux d'un environnement Confluence du même domaine
 * (un jeton d'API Atlassian Cloud vaut pour Jira et Confluence). Les deux valeurs viennent toujours de la même source.
 */
export function resolveJiraCredentials(
  raw: RawCodocConfig,
  baseUrl: string,
  env: NodeJS.ProcessEnv = process.env,
): {username?: string; apiToken?: string} {
  if (env[JIRA_USER_VAR] || env[JIRA_TOKEN_VAR]) return {username: env[JIRA_USER_VAR], apiToken: env[JIRA_TOKEN_VAR]}
  const host = hostOf(baseUrl)
  for (const [key, e] of Object.entries(raw.atlassian?.environments ?? {})) {
    if (!e.baseUrl || hostOf(e.baseUrl) !== host) continue
    const {userVar, tokenVar} = confluenceEnvVarNames(key)
    if (env[userVar] && env[tokenVar]) return {username: env[userVar], apiToken: env[tokenVar]}
  }
  return {}
}

function parseIssuesEntry(raw: RawJiraIssuesEntry, index: number, missing: string[]): JiraIssuesEntryConfig {
  const at = `jira.issues[${index}]`
  const jql = raw.jql?.toString().trim()
  const path = raw.path?.toString().trim()
  if (!jql) missing.push(`${at}.jql   → codoc.yaml`)
  if (!path) missing.push(`${at}.path  → codoc.yaml`)
  return {
    codocId: raw.codocId?.toString(),
    jql: jql!,
    path: path!,
    attachments: raw.attachments ?? true,
    maxAttachmentBytes:
      raw.maxAttachmentSize === undefined ? DEFAULT_MAX_ATTACHMENT_BYTES : parseSize(raw.maxAttachmentSize),
    ...(raw.compressImages === false
      ? {}
      : {
          images: {
            maxWidth: intIn(raw.imageMaxWidth, 16, 16384, DEFAULT_IMAGE_COMPRESSION.maxWidth, `${at}.imageMaxWidth`),
            quality: intIn(raw.imageQuality, 1, 100, DEFAULT_IMAGE_COMPRESSION.quality, `${at}.imageQuality`),
          },
        }),
  }
}

/** Ex. `{storyPoints: "customfield_10016"}` ; ignore les valeurs vides. */
function parseFields(raw: Record<string, string | number> | undefined): Record<string, string> {
  return Object.fromEntries(
    Object.entries(raw ?? {})
      .map(([k, v]) => [k, String(v ?? '').trim()])
      .filter(([, v]) => v),
  )
}

/** Vrai si codoc.yaml déclare au moins un lot de tickets à importer. */
export function hasJiraIssues(raw: RawCodocConfig = loadRawConfig()): boolean {
  return (raw.jira?.issues?.length ?? 0) > 0
}

/** Configuration d'import Jira ; erreur listant toutes les valeurs manquantes. */
export function parseJiraConfig(raw: RawCodocConfig, env: NodeJS.ProcessEnv = process.env): JiraConfig {
  const missing: string[] = []
  const baseUrl = resolveJiraBaseUrl(raw)
  if (!baseUrl) missing.push('jira.baseUrl  → codoc.yaml')

  const {username, apiToken} = baseUrl ? resolveJiraCredentials(raw, baseUrl, env) : {}
  if (baseUrl && !username) missing.push(`${JIRA_USER_VAR} → .env-codoc ou ~/.env-codoc`)
  if (baseUrl && !apiToken) missing.push(`${JIRA_TOKEN_VAR} → .env-codoc ou ~/.env-codoc`)

  const issues = (raw.jira?.issues ?? []).map((e, i) => parseIssuesEntry(e ?? {}, i, missing))
  if (!issues.length) missing.push('jira.issues (au moins un lot : jql + path)  → codoc.yaml')

  if (missing.length) {
    throw new Error('Configuration Jira incomplète - valeurs manquantes :\n\n' + missing.map((m) => `  ${m}`).join('\n') + '\n')
  }

  return {baseUrl: baseUrl!, username: username!, apiToken: apiToken!, issues, fields: parseFields(raw.jira?.fields)}
}

export function getJiraConfig(): JiraConfig {
  return parseJiraConfig(loadRawConfig({required: true}))
}
