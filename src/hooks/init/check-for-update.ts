import {Hook} from '@oclif/core'
import {exec} from 'node:child_process'

import {loadRawConfig} from '../../config/codoc-config-raw.js'
import {log} from '../../services/log/logger.js'

const PACKAGE_NAME = 'codoc-cli'

interface NpmResult {
  failed: boolean
  stdout: string
  stderr: string
}

/**
 * Lance npm via node:child_process plutôt qu'execa : ce hook tourne à chaque commande et execa
 * (avec ses dépendances) représente une centaine de fichiers à charger au démarrage.
 * Arguments internes uniquement (nom du paquet, version) : pas d'entrée utilisateur.
 */
function npm(args: string[]): Promise<NpmResult> {
  const command = ['npm', ...args.map((arg) => `"${arg}"`)].join(' ')
  return new Promise((resolve) => {
    exec(command, (error, stdout, stderr) => resolve({failed: Boolean(error), stdout, stderr}))
  })
}

export function shouldSkipAutoUpdateCheck(
  env: NodeJS.ProcessEnv,
  isTTY: boolean,
  raw: {autoUpdate?: boolean},
): boolean {
  if (env.CI) return true
  if (!isTTY) return true
  if (raw.autoUpdate === false) return true
  return false
}

async function currentGlobalVersion(): Promise<string | undefined> {
  const result = await npm(['list', '-g', PACKAGE_NAME])
  return result.stdout.split(`${PACKAGE_NAME}@`)[1]?.split(/\s/)[0]
}

/** Compare deux versions "x.y.z" segment par segment - true si `candidate` est strictement plus récente que `current`. */
export function isNewerVersion(candidate: string, current: string): boolean {
  const a = candidate.split('.').map(Number)
  const b = current.split('.').map(Number)
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0)
    if (diff !== 0) return diff > 0
  }
  return false
}

async function latestVersion(): Promise<string | undefined> {
  const result = await npm(['view', PACKAGE_NAME, 'version'])
  return result.failed ? undefined : result.stdout.trim()
}

async function update(version: string): Promise<boolean> {
  const {default: ora} = await import('ora')
  const spinner = ora(`Mise à jour de codoc (${version}) en cours…`).start()
  const result = await npm(['install', '-g', `${PACKAGE_NAME}@${version}`])
  spinner.stop()
  if (result.failed) {
    log.error1(`Mise à jour échouée : ${result.stderr.trim() || 'erreur npm inconnue'}`)
    return false
  }

  log.success1(`[UPDATED] codoc mis à jour en ${version}.`)
  return true
}

/** Relance la commande d'origine (argv tel que tapé par l'utilisateur) via le binaire global fraîchement mis à jour. */
async function rerunWithUpdatedBinary(): Promise<boolean> {
  const {execa} = await import('execa')
  const result = await execa('codoc', process.argv.slice(2), {reject: false, stdio: 'inherit'})
  if (result.failed && !result.exitCode) return false

  process.exit(result.exitCode ?? 0)
}

const hook: Hook<'init'> = async function () {
  if (shouldSkipAutoUpdateCheck(process.env, Boolean(process.stdout.isTTY), loadRawConfig())) return

  try {
    const [current, latest] = await Promise.all([currentGlobalVersion(), latestVersion()])
    if (!current || !latest || !isNewerVersion(latest, current)) return

    this.warn(`Une nouvelle version de codoc est disponible : ${current} → ${latest}.`)
    const updated = await update(latest)
    if (!updated) return

    const rerun = await rerunWithUpdatedBinary()
    if (!rerun) {
      this.warn('[SKIPPED] Relance automatique impossible - relance ta commande pour utiliser la nouvelle version.')
    }
  } catch (err) {
    this.warn(`[SKIPPED] Vérification de mise à jour ignorée : ${(err as Error).message}`)
  }
}

export default hook
