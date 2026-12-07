// Résolution interactive des conflits de merge : éditeur de merge natif (VS Code, Kiro, IntelliJ) ou commande perso,
// sinon édition manuelle des marqueurs dans le fichier puis Entrée.

import fs from 'node:fs'
import path from 'node:path'

import {execa, execaCommand} from 'execa'

import {USER_ENV_FILE} from '../../config/codoc-paths.js'
import {upsertEnvLine} from '../env-files.js'
import {log} from '../log/logger.js'
import {hasConflictMarkers, MERGE_LABELS} from './three-way.js'

/** `vscode` : éditeur de merge 3 volets de VS Code (`code`) ou Kiro (`kiro`) ; `idea` : celui d'IntelliJ. */
export type MergeTool =
  | {kind: 'vscode'; cli: string}
  | {kind: 'idea'; cli: string}
  | {kind: 'none'}
  | {kind: 'custom'; command: string}

// Valeur de `CODOC_MERGE_TOOL` → outil ; vide → undefined (choix demandé).
// Ex. `parseMergeTool("kiro")` → `{kind: "vscode", cli: "kiro"}` ; `parseMergeTool("idea")` → `{kind: "idea"}` ; `parseMergeTool("meld $LOCAL $BASE $REMOTE -o $MERGED")` → `{kind: "custom", command: "meld ..."}`
export function parseMergeTool(raw: string | undefined): MergeTool | undefined {
  const v = raw?.trim()
  if (!v) return undefined
  const lower = v.toLowerCase()
  if (lower === 'vscode' || lower === 'code') return {kind: 'vscode', cli: 'code'}
  if (lower === 'kiro') return {kind: 'vscode', cli: 'kiro'}
  if (lower === 'idea' || lower === 'intellij') return {kind: 'idea', cli: 'idea'}
  if (lower === 'idea64') return {kind: 'idea', cli: 'idea64'}
  if (lower === 'none' || lower === 'manual') return {kind: 'none'}
  return {kind: 'custom', command: v}
}

async function onPath(cmd: string): Promise<boolean> {
  const res = await execa(process.platform === 'win32' ? 'where' : 'which', [cmd], {reject: false})
  return res.exitCode === 0
}

/**
 * IDE dont le terminal intégré lance codoc : Kiro et VS Code posent `TERM_PROGRAM=vscode` (Kiro se reconnaît à son
 * askpass git), les IDE JetBrains `TERMINAL_EMULATOR=JetBrains-JediTerm`.
 */
export function hostEditorCli(env: NodeJS.ProcessEnv = process.env): 'code' | 'idea' | 'kiro' | undefined {
  const askpass = `${env.VSCODE_GIT_ASKPASS_NODE ?? ''} ${env.VSCODE_GIT_ASKPASS_MAIN ?? ''}`.toLowerCase()
  if (env.TERM_PROGRAM?.toLowerCase() === 'kiro' || askpass.includes('kiro')) return 'kiro'
  if (env.TERM_PROGRAM === 'vscode') return 'code'
  if (env.TERMINAL_EMULATOR?.startsWith('JetBrains')) return 'idea'
  return undefined
}

const TOOL_NAMES: Record<string, string> = {code: 'VS Code', kiro: 'Kiro', idea: 'IntelliJ', idea64: 'IntelliJ'}

/** Éditeurs de merge installés (CLI dans le PATH), l'IDE hôte du terminal en tête ; un seul lanceur IntelliJ. */
export async function detectMergeTools(): Promise<string[]> {
  const host = hostEditorCli()
  const hostClis = host === 'idea' ? ['idea', 'idea64'] : host ? [host] : []
  const found: string[] = []
  for (const cli of new Set([...hostClis, 'code', 'kiro', 'idea', 'idea64'])) {
    if (TOOL_NAMES[cli] === 'IntelliJ' && found.some((f) => TOOL_NAMES[f] === 'IntelliJ')) continue
    if (await onPath(cli)) found.push(cli)
  }
  return found
}

/**
 * Outil de `CODOC_MERGE_TOOL` (variable ou `~/.env-codoc`), sinon choix parmi les éditeurs détectés sur le poste
 * (l'IDE hôte présélectionné), mémorisable dans `~/.env-codoc`. Aucun éditeur détecté : résolution manuelle.
 */
export async function resolveMergeTool(): Promise<MergeTool> {
  const parsed = parseMergeTool(process.env.CODOC_MERGE_TOOL)
  if (parsed) return parsed
  const available = await detectMergeTools()
  if (available.length === 0) return {kind: 'none'}
  const {confirm, select} = await import('@inquirer/prompts')
  const value = await select({
    message: 'Outil de résolution des conflits',
    choices: [
      ...available.map((cli) => ({name: `${TOOL_NAMES[cli]} (${cli})`, value: cli})),
      {name: 'Résolution manuelle (marqueurs dans le fichier)', value: 'none'},
    ],
    default: available[0],
  })
  process.env.CODOC_MERGE_TOOL = value
  if (await confirm({message: `Mémoriser ce choix dans ${USER_ENV_FILE} (CODOC_MERGE_TOOL) ?`, default: true})) {
    upsertEnvLine(USER_ENV_FILE, 'CODOC_MERGE_TOOL', value)
  }
  return parseMergeTool(value)!
}

export interface MergeFiles {
  base: string
  local: string
  remote: string
  merged: string
}

const quote = (p: string) => `"${p.replace(/"/g, '\\"')}"`

async function launch(tool: MergeTool, f: MergeFiles): Promise<void> {
  // shell: true pour résoudre les lanceurs .cmd/.bat (code.cmd, idea.bat) sous Windows.
  const opts = {shell: true, stdio: 'inherit'} as const
  if (tool.kind === 'vscode') {
    // Éditeur de merge natif : local | Confluence, résultat en dessous ; fermer l'onglet termine `--wait`.
    await execaCommand([tool.cli, '--wait', '--merge', f.local, f.remote, f.base, f.merged].map(quote).join(' '), opts)
  } else if (tool.kind === 'idea') {
    await execaCommand([tool.cli, 'merge', f.local, f.remote, f.base, f.merged].map(quote).join(' '), opts)
  } else if (tool.kind === 'custom') {
    const cmd = tool.command
      .replaceAll('$BASE', quote(f.base))
      .replaceAll('$LOCAL', quote(f.local))
      .replaceAll('$REMOTE', quote(f.remote))
      .replaceAll('$MERGED', quote(f.merged))
    await execaCommand(cmd, opts)
  }
}

/**
 * Ouvre la résolution des conflits de la doc `absDoc` dans un fichier de travail posé à côté (le .md n'est pas
 * touché), initialisé à `markedText` (texte fusionné avec marqueurs). Retourne le texte résolu, ou `undefined` si
 * l'utilisateur abandonne. `onInterrupt` : nettoyage supplémentaire sur Ctrl-C.
 */
export async function resolveConflicts(params: {
  tool: MergeTool
  absDoc: string
  relPath: string
  markedText: string
  localText: string
  baseText: string
  remoteText: string
  conflicts: number
  onInterrupt?: () => void
}): Promise<string | undefined> {
  const {tool, relPath} = params
  const {input, select} = await import('@inquirer/prompts')
  // Versions à comparer posées à côté du .md : chemins d'images relatifs valides, donc aperçu codoc fidèle.
  const files = mergeSideFiles(params.absDoc)
  const absMerged = files.merged
  const temp = [files.local, files.base, files.remote, files.merged]
  const cleanup = () => {
    for (const f of temp) fs.rmSync(f, {force: true})
  }
  // Ctrl-C pendant l'outil de merge : le `finally` ne s'exécute pas. Fichiers de travail retirés ; aucune doc n'a été
  // modifiée et le lock n'a pas bougé : le prochain sync refait le merge.
  const onSigint = () => {
    cleanup()
    params.onInterrupt?.()
    process.exit(130)
  }
  process.once('SIGINT', onSigint)
  fs.writeFileSync(absMerged, params.markedText, 'utf8')
  fs.writeFileSync(files.local, params.localText, 'utf8')
  fs.writeFileSync(files.base, params.baseText, 'utf8')
  fs.writeFileSync(files.remote, params.remoteText, 'utf8')

  try {
    log.warning2(`[CONFLIT] ${relPath} : ${params.conflicts} conflit(s) entre la doc locale et Confluence.`)
    let useTool = tool.kind !== 'none'
    for (;;) {
      if (useTool) {
        log.info4(
          tool.kind === 'vscode'
            ? `Ouverture du merge ${TOOL_NAMES[tool.cli] ?? tool.cli} (local | Confluence, résultat en dessous ; aperçu codoc via le bouton de l'extension) : « Complete Merge » reprend le sync.`
            : tool.kind === 'idea'
              ? `Ouverture du merge IntelliJ (local | résultat | Confluence) : « Apply » reprend le sync.`
              : `Ouverture de l'outil de merge : enregistre puis ferme-le pour continuer.`,
        )
        try {
          await launch(tool, files)
        } catch (err) {
          log.warning4(`Outil de merge indisponible (${(err as Error).message}) : résolution manuelle.`)
          useTool = false
          continue
        }
      } else {
        log.info4(`Résous les marqueurs <<<<<<< / >>>>>>> dans ${absMerged} (local = ta version, confluence = la page).`)
        await input({message: 'Appuie sur Entrée une fois les conflits résolus et le fichier enregistré'})
      }

      const text = fs.readFileSync(absMerged, 'utf8')
      if (!hasConflictMarkers(text)) return text

      const choice = await select({
        message: `${relPath} contient encore des marqueurs de conflit.`,
        choices: [
          ...(tool.kind === 'none' ? [] : [{name: "Rouvrir l'outil de merge", value: 'tool'}]),
          {name: 'Résoudre à la main dans le fichier', value: 'manual'},
          {name: 'Abandonner le sync (aucune doc modifiée)', value: 'abort'},
        ],
      })
      if (choice === 'abort') return undefined
      useTool = choice === 'tool'
    }
  } finally {
    process.removeListener('SIGINT', onSigint)
    cleanup()
  }
}

/**
 * Chemins des versions local / base / Confluence et du résultat (`x.merge.md`) posés à côté de la doc `absDoc`, sans
 * écraser un fichier existant (une doc peut s'appeler `x.local.md`) : `x.local.md`, sinon `x.2.local.md`…
 * L'extension reconnaît le merge codoc au suffixe `.local.md`.
 */
export function mergeSideFiles(absDoc: string): MergeFiles {
  const dir = path.dirname(absDoc)
  const name = path.basename(absDoc, '.md')
  for (let i = 1; ; i++) {
    const stem = i === 1 ? name : `${name}.${i}`
    const files: MergeFiles = {
      local: path.join(dir, `${stem}.${MERGE_LABELS.local}.md`),
      base: path.join(dir, `${stem}.${MERGE_LABELS.base}.md`),
      remote: path.join(dir, `${stem}.${MERGE_LABELS.remote}.md`),
      merged: path.join(dir, `${stem}.merge.md`),
    }
    if (![files.local, files.base, files.remote, files.merged].some((f) => fs.existsSync(f))) return files
  }
}
