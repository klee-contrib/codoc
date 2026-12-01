// Résolution interactive des conflits de merge : outil externe (VS Code, IntelliJ, commande perso),
// sinon édition manuelle des marqueurs dans le fichier puis Entrée.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {execa, execaCommand} from 'execa'

import {log} from '../log/logger.js'
import {hasConflictMarkers, MERGE_LABELS} from './three-way.js'

export type MergeTool = {kind: 'vscode'} | {kind: 'idea'} | {kind: 'none'} | {kind: 'custom'; command: string}

// Valeur de config (`CODOC_MERGE_TOOL` > `mergeTool` yaml) → outil ; vide → undefined (auto-détection).
// Ex. `parseMergeTool("idea")` → `{kind: "idea"}` ; `parseMergeTool("meld $LOCAL $BASE $REMOTE -o $MERGED")` → `{kind: "custom", command: "meld ..."}`
export function parseMergeTool(raw: string | undefined): MergeTool | undefined {
  const v = raw?.trim()
  if (!v) return undefined
  const lower = v.toLowerCase()
  if (lower === 'vscode' || lower === 'code') return {kind: 'vscode'}
  if (lower === 'idea' || lower === 'intellij') return {kind: 'idea'}
  if (lower === 'none' || lower === 'manual') return {kind: 'none'}
  return {kind: 'custom', command: v}
}

async function onPath(cmd: string): Promise<boolean> {
  const res = await execa(process.platform === 'win32' ? 'where' : 'which', [cmd], {reject: false})
  return res.exitCode === 0
}

/** Outil configuré, sinon VS Code s'il est dans le PATH, sinon résolution manuelle. */
export async function resolveMergeTool(configured: string | undefined): Promise<MergeTool> {
  const parsed = parseMergeTool(process.env.CODOC_MERGE_TOOL ?? configured)
  if (parsed) return parsed
  return (await onPath('code')) ? {kind: 'vscode'} : {kind: 'none'}
}

interface MergeFiles {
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
    await execaCommand(['code', '--wait', '--merge', f.local, f.remote, f.base, f.merged].map(quote).join(' '), opts)
  } else if (tool.kind === 'idea') {
    await execaCommand(['idea', 'merge', f.local, f.remote, f.base, f.merged].map(quote).join(' '), opts)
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
 * Ouvre la résolution des conflits de `absMerged` (déjà écrit avec les marqueurs). Retourne le texte
 * résolu, ou `undefined` si l'utilisateur abandonne (le fichier est alors restauré à `localText`).
 */
export async function resolveConflicts(params: {
  tool: MergeTool
  absMerged: string
  relPath: string
  localText: string
  baseText: string
  remoteText: string
  conflicts: number
}): Promise<string | undefined> {
  const {tool, absMerged, relPath} = params
  const {input, select} = await import('@inquirer/prompts')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codoc-conflict-'))
  const name = path.basename(relPath, '.md')
  const files: MergeFiles = {
    local: path.join(dir, `${name}.${MERGE_LABELS.local}.md`),
    base: path.join(dir, `${name}.${MERGE_LABELS.base}.md`),
    remote: path.join(dir, `${name}.${MERGE_LABELS.remote}.md`),
    merged: absMerged,
  }
  fs.writeFileSync(files.local, params.localText, 'utf8')
  fs.writeFileSync(files.base, params.baseText, 'utf8')
  fs.writeFileSync(files.remote, params.remoteText, 'utf8')

  try {
    log.warning2(`[CONFLIT] ${relPath} : ${params.conflicts} conflit(s) entre la doc locale et Confluence.`)
    let useTool = tool.kind !== 'none'
    for (;;) {
      if (useTool) {
        log.info4(`Ouverture de l'outil de merge (${tool.kind}) : enregistre puis ferme l'onglet pour continuer.`)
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
          {name: 'Garder tel quel (marqueurs publiés)', value: 'keep'},
          {name: 'Abandonner cette doc pour ce sync', value: 'abort'},
        ],
      })
      if (choice === 'keep') return text
      if (choice === 'abort') {
        fs.writeFileSync(absMerged, params.localText, 'utf8')
        return undefined
      }
      useTool = choice === 'tool'
    }
  } finally {
    fs.rmSync(dir, {recursive: true, force: true})
  }
}
