import path from 'node:path'

import {getCodocConfig} from '../../config/codoc-config.js'
import {loadRawConfig} from '../../config/codoc-config-raw.js'
import {INPUTS} from '../../config/codoc-inputs.js'
import {PROJECT_ROOT} from '../../config/codoc-paths.js'
import {agentMdContent, JiraIssuesSummary} from '../../services/init-templates/agent-md-init.js'
import {ensureDir, fileExists, readFile, removePath, writeFile} from '../../services/files-service.js'
import {loadPublishState} from '../../services/lock/lock-file.js'
import {InputsContext, resolveInputs} from '../../services/resolve-inputs.js'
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
  for (const key of keys) generateTarget(findTarget(key), projectRoot, created, warnings)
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

function generateTarget(target: AgentContextTarget, projectRoot: string, created: string[], warnings: string[]): void {
  try {
    const config = getCodocConfig()
    const body = agentMdContent(config, loadPublishState(), jiraIssuesSummary())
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
    warnings.push(
      `${target.label} (${target.relPath}) : impossible de générer - ${
        (err as Error).message.split('\n')[0]
      }. Remplis codoc.yaml puis relance \`codoc agent-context\`.`,
    )
  }
}

/** Lots `jira.issues` de codoc.yaml (sans exiger d'identifiants Jira) ; incomplets ignorés. */
function jiraIssuesSummary(): JiraIssuesSummary[] {
  return (loadRawConfig().jira?.issues ?? []).flatMap((e) => {
    const p = e?.path?.toString().trim()
    const jql = e?.jql?.toString().trim()
    return p && jql ? [{path: p, jql}] : []
  })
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
