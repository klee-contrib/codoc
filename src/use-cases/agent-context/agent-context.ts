import path from 'node:path'

import {getCodocConfig} from '../../config/codoc-config.js'
import {resolveJiraBaseUrl} from '../../config/codoc-config-jira.js'
import {loadRawConfig} from '../../config/codoc-config-raw.js'
import {INPUTS} from '../../config/codoc-inputs.js'
import {PROJECT_ROOT} from '../../config/codoc-paths.js'
import {agentMdContent, JiraContext} from '../../services/init-templates/agent-md-init.js'
import {ensureDir, fileExists, readFile, removePath, writeFile} from '../../services/files-service.js'
import {JiraIssueState, loadPublishState, PublishState} from '../../services/lock/lock-file.js'
import {InputsContext, resolveInputs} from '../../services/resolve-inputs.js'
import {cleanDocPath} from '../shared/doc-path.js'
import {removeLegacyDocIndex, renderDocIndex} from './doc-index.js'
import {
  AGENT_CONTEXT_TARGETS,
  AgentContextTarget,
  AgentContextTargetKey,
  findTarget,
  isAgentContextTargetKey,
} from './targets.js'

const LEGACY_AGENT_MD_REL = path.join('.github', 'codoc-agent.md')
export const BLOCK_START = '<!-- codoc-agent:start -->'
export const BLOCK_END = '<!-- codoc-agent:end -->'

export interface AgentContextResult {
  created: string[]
  warnings: string[]
}

/** `codoc agent-context` : génère le contexte agent IA pour une ou plusieurs cibles. */
export function agentContext(keys: AgentContextTargetKey[], projectRoot: string = PROJECT_ROOT): AgentContextResult {
  const created: string[] = []
  const warnings: string[] = []
  if (!keys.length) return {created, warnings}
  let body: string
  try {
    body = prepareContext(projectRoot, warnings)
  } catch (err) {
    for (const key of keys) warnings.push(failure(findTarget(key), err))
    return {created, warnings}
  }
  for (const key of keys) generateTarget(findTarget(key), projectRoot, body, created, warnings)
  return {created, warnings}
}

/**
 * Cibles déjà générées dans le projet : fichier dédié présent (ou ancien `.github/codoc-agent.md`
 * pour `agent`), ou fichier partagé contenant le bloc balisé codoc.
 */
export function detectGeneratedTargets(projectRoot: string = PROJECT_ROOT): AgentContextTargetKey[] {
  return AGENT_CONTEXT_TARGETS.filter((t) => {
    const absPath = path.join(projectRoot, t.relPath)
    if (t.strategy === 'block') return fileExists(absPath) && readFile(absPath).includes(BLOCK_START)
    return fileExists(absPath) || (t.key === 'agent' && fileExists(path.join(projectRoot, LEGACY_AGENT_MD_REL)))
  }).map((t) => t.key)
}

/** Regénère les contextes agent déjà présents (ex. après un sync, pour reporter les nouvelles URL du lock). */
export function refreshAgentContexts(projectRoot: string = PROJECT_ROOT): AgentContextResult {
  return agentContext(detectGeneratedTargets(projectRoot), projectRoot)
}

/**
 * Flag (liste explicite, validée) → sinon prompt interactif multi-sélection. Ne regarde jamais le
 * disque : générer une cible écrase toujours son fichier existant (`writeDedicated`/`writeBlock`).
 * `context` est injectable pour les tests.
 */
export async function resolveAgentContextTargets(
  targetsFlag: string[] | undefined,
  context?: InputsContext,
): Promise<AgentContextTargetKey[]> {
  if (targetsFlag !== undefined) {
    const invalid = targetsFlag.filter((t) => !isAgentContextTargetKey(t))
    if (invalid.length) {
      throw new Error(
        `Cible(s) "${invalid.join(', ')}" inconnue(s). Valeurs possibles : ${AGENT_CONTEXT_TARGETS.map((t) => t.key).join(', ')}.`,
      )
    }
  }

  const {agentTargets} = await resolveInputs(
    INPUTS,
    {
      agentTargets: {
        flag: targetsFlag,
        choices: AGENT_CONTEXT_TARGETS.map((t) => ({name: `${t.label} — ${t.description}`, value: t.key})),
      },
    },
    context,
  )
  return [...new Set(agentTargets as AgentContextTargetKey[])]
}

/** Corps du contexte, index de la doc intégré (une fois pour toutes les cibles) ; surcharges introuvables en avertissement. */
function prepareContext(projectRoot: string, warnings: string[]): string {
  const config = getCodocConfig()
  const state = loadPublishState()
  const {content, missing} = renderDocIndex(config, projectRoot)
  removeLegacyDocIndex(projectRoot)
  for (const p of missing) {
    warnings.push(
      `Index de la doc : surcharge \`${p}\` introuvable, ignorée. Corrige son \`path\` (keywordOverrides) dans codoc.yaml.`,
    )
  }
  return agentMdContent({docIndex: content, jira: jiraContext(state)})
}

function generateTarget(
  target: AgentContextTarget,
  projectRoot: string,
  body: string,
  created: string[],
  warnings: string[],
): void {
  try {
    const content =
      target.key === 'kiro'
        ? kiroSteeringContent(body)
        : target.strategy === 'block'
          ? `${body}
Si une consigne écrite hors de ce bloc contredit celui-ci, elle prime.
`
          : body
    const absPath = path.join(projectRoot, target.relPath)
    const legacyAbsPath = path.join(projectRoot, LEGACY_AGENT_MD_REL)
    const hadLegacy = target.key === 'agent' && fileExists(legacyAbsPath)

    const status = target.strategy === 'block' ? writeBlock(absPath, content) : writeDedicated(absPath, content)

    if (hadLegacy) removePath(legacyAbsPath)
    created.push(
      `${target.label} (${target.relPath}) : ${hadLegacy ? 'déplacé depuis .github/codoc-agent.md' : status}`,
    )
  } catch (err) {
    warnings.push(failure(target, err))
  }
}

const failure = (target: AgentContextTarget, err: unknown): string =>
  `${target.label} (${target.relPath}) : impossible de générer - ${
    (err as Error).message.split('\n')[0]
  }. Remplis codoc.yaml puis relance \`codoc agent-context\`.`

/** Lots `jira.issues` de codoc.yaml et URL Jira (sans exiger d'identifiants Jira) ; lots incomplets ignorés. */
function jiraContext(state: PublishState): JiraContext {
  const raw = loadRawConfig()
  const paths = (raw.jira?.issues ?? []).flatMap((e) => {
    const p = e?.path?.toString().trim()
    return p && e?.jql?.toString().trim() ? [p] : []
  })
  return {baseUrl: resolveJiraBaseUrl(raw), dirs: jiraTicketDirs(paths, state.jiraIssues)}
}

/**
 * Dossiers des tickets de chaque lot : ceux déjà importés (lock), sinon `<path>/<PROJET>`.
 * Ex. `["doc/jira/"]` + ticket `doc/jira/DEP/DEP-1.md` → `["doc/jira/DEP"]`
 */
export function jiraTicketDirs(paths: string[], issues: Record<string, JiraIssueState> = {}): string[] {
  const imported = Object.values(issues).map((s) => path.posix.dirname(s.sourceFile))
  const dirs = paths.flatMap((raw) => {
    const p = cleanDocPath(raw)
    const found = imported.filter((d) => path.posix.dirname(d) === p)
    return found.length ? found : [`${p}/<PROJET>`]
  })
  return [...new Set(dirs)].sort()
}

/** Frontmatter Kiro : doit être la toute première chose du fichier (https://kiro.dev/docs/steering/). */
export function kiroSteeringContent(body: string): string {
  return `---\ninclusion: always\n---\n\n${body}`
}

/** Fichier dédié et entièrement possédé par codoc : contenu remplacé intégralement. */
export function writeDedicated(absPath: string, content: string): 'créé' | 'regénéré' {
  const existed = fileExists(absPath)
  writeFile(absPath, content)
  return existed ? 'regénéré' : 'créé'
}

/** Fichier potentiellement partagé avec d'autres instructions : injection idempotente par bloc balisé. */
export function writeBlock(absPath: string, content: string): 'créé' | 'regénéré' {
  const block = `${BLOCK_START}\n${content.trim()}\n${BLOCK_END}`

  if (!fileExists(absPath)) {
    ensureDir(path.dirname(absPath))
    writeFile(absPath, `${block}\n`)
    return 'créé'
  }

  const existing = readFile(absPath)
  const blockRe = new RegExp(`${escapeRegex(BLOCK_START)}[\\s\\S]*?${escapeRegex(BLOCK_END)}`)
  if (blockRe.test(existing)) {
    writeFile(absPath, existing.replace(blockRe, block))
    return 'regénéré'
  }

  const separator = existing.endsWith('\n') ? '\n' : '\n\n'
  writeFile(absPath, `${existing}${separator}${block}\n`)
  return 'créé'
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
