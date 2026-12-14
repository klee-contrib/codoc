// Résolution interactive des conflits de merge : éditeur de merge natif (VS Code, Kiro, IntelliJ) ou commande perso,
// sinon édition manuelle des marqueurs dans le fichier puis Entrée.

import fs from 'node:fs'
import path from 'node:path'

import {execa} from 'execa'

import {USER_ENV_FILE} from '../../config/codoc-paths.js'
import {upsertEnvLine} from '../env-files.js'
import {log} from '../log/logger.js'
import {MERGE_LABELS} from './conflict-hunks.js'
import {linkMover} from './merge-links.js'
import {firstHeading, MERGE_LIST_FILE, type MergeList} from './merge-list.js'
import {hasConflictMarkers} from './three-way.js'

/**
 * `vscode` : VS Code (`code`) ou Kiro (`kiro`), avec l'éditeur de merge codoc de l'extension (`editor: 'codoc'`) ou
 * l'éditeur de merge 3 volets natif (`'native'`) ; non précisé : codoc si l'extension est installée. `idea` : IntelliJ,
 * avec l'éditeur de merge codoc du plugin (`'codoc'`) ou l'outil de merge natif (`'native'`, par défaut).
 */
export type MergeTool =
  | {kind: 'vscode'; cli: string; editor?: MergeEditor}
  | {kind: 'idea'; cli: string; editor?: MergeEditor}
  | {kind: 'none'}
  | {kind: 'custom'; command: string}

type MergeEditor = 'codoc' | 'native'

/** Identifiant de l'extension codoc (VS Code / Kiro), qui fournit l'éditeur de merge codoc. */
const CODOC_EXTENSION_ID = 'klee-contrib.codoc-klee'

// Valeur de `CODOC_MERGE_TOOL` → outil ; vide → undefined (choix demandé).
// Ex. `parseMergeTool("kiro-native")` → `{kind: "vscode", cli: "kiro", editor: "native"}`
// Ex. `parseMergeTool("kiro")` → `{kind: "vscode", cli: "kiro"}` ; `parseMergeTool("idea")` → `{kind: "idea"}` ; `parseMergeTool("meld $LOCAL $BASE $REMOTE -o $MERGED")` → `{kind: "custom", command: "meld ..."}`
export function parseMergeTool(raw: string | undefined): MergeTool | undefined {
  const v = raw?.trim()
  if (!v) return undefined
  const lower = v.toLowerCase()
  if (lower === 'vscode' || lower === 'code') return {kind: 'vscode', cli: 'code'}
  if (lower === 'kiro') return {kind: 'vscode', cli: 'kiro'}
  const editor = /^(vscode|code|kiro)-(codoc|native)$/.exec(lower)
  if (editor) return {kind: 'vscode', cli: editor[1] === 'kiro' ? 'kiro' : 'code', editor: editor[2] as MergeEditor}
  if (lower === 'none' || lower === 'manual') return {kind: 'none'}
  // IntelliJ : `idea`, `idea64`, `intellij` ou chemin complet d'un lanceur (installation hors PATH, détectée par
  // `findIntellijLauncher`), suivi au besoin de `-codoc` / `-native`.
  const suffix = /-(codoc|native)$/i.exec(v)
  const launcher = suffix ? v.slice(0, -suffix[0].length) : v
  const short = /^(idea|intellij|idea64)$/i.exec(launcher)?.[1].toLowerCase()
  if (short || isIntellijLauncher(launcher)) {
    const tool: MergeTool = {kind: 'idea', cli: short === 'idea64' ? 'idea64' : short ? 'idea' : launcher}
    return suffix ? {...tool, editor: suffix[1].toLowerCase() as MergeEditor} : tool
  }
  return {kind: 'custom', command: v}
}

// Ex. `C:\Program Files\JetBrains\IntelliJ IDEA 2026.2.3\bin\idea64.exe` → true ; `meld $LOCAL` → false
function isIntellijLauncher(v: string): boolean {
  if (!/[\\/]/.test(v) || v.includes('$')) return false
  return /^idea(64)?(\.exe|\.cmd|\.bat|\.sh)?$/i.test(path.basename(v.replace(/\\/g, '/')))
}

async function onPath(cmd: string): Promise<boolean> {
  const res = await execa(process.platform === 'win32' ? 'where' : 'which', [cmd], {reject: false})
  return res.exitCode === 0
}

/** Sous-dossiers de `dir` dont le nom commence par `prefix`, version la plus récente en tête. */
function installDirs(dir: string | undefined, prefix: string): string[] {
  if (!dir) return []
  try {
    return fs
      .readdirSync(dir)
      .filter((n) => n.startsWith(prefix))
      .sort((a, b) => b.localeCompare(a, undefined, {numeric: true}))
      .map((n) => path.join(dir, n))
  } catch {
    return []
  }
}

/**
 * Lanceur IntelliJ installé hors PATH (cas courant sous Windows) : script Toolbox, sinon installation standard
 * (la plus récente). Ex. → `C:\Program Files\JetBrains\IntelliJ IDEA 2026.2.3\bin\idea64.exe`
 */
export function findIntellijLauncher(
  env: NodeJS.ProcessEnv = process.env,
  platform = process.platform,
): string | undefined {
  const home = env.HOME ?? env.USERPROFILE
  const candidates: string[] = []
  if (platform === 'win32') {
    if (env.LOCALAPPDATA) candidates.push(path.join(env.LOCALAPPDATA, 'JetBrains', 'Toolbox', 'scripts', 'idea.cmd'))
    for (const root of [
      env.ProgramFiles && path.join(env.ProgramFiles, 'JetBrains'),
      env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs'),
    ]) {
      for (const d of installDirs(root || undefined, 'IntelliJ IDEA'))
        candidates.push(path.join(d, 'bin', 'idea64.exe'))
    }
  } else if (platform === 'darwin') {
    if (home)
      candidates.push(path.join(home, 'Library', 'Application Support', 'JetBrains', 'Toolbox', 'scripts', 'idea'))
    for (const d of installDirs('/Applications', 'IntelliJ IDEA'))
      candidates.push(path.join(d, 'Contents', 'MacOS', 'idea'))
  } else if (home) {
    candidates.push(path.join(home, '.local', 'share', 'JetBrains', 'Toolbox', 'scripts', 'idea'))
  }
  return candidates.find((c) => fileExistsSync(c))
}

function fileExistsSync(p: string): boolean {
  try {
    return fs.statSync(p).isFile()
  } catch {
    return false
  }
}

const toolName = (cli: string) => TOOL_NAMES[cli] ?? (isIntellijLauncher(cli) ? 'IntelliJ' : cli)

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

/**
 * Éditeurs de merge installés (CLI dans le PATH, ou installation IntelliJ hors PATH), l'IDE hôte du terminal en
 * tête ; un seul lanceur IntelliJ.
 */
async function detectMergeTools(): Promise<string[]> {
  const host = hostEditorCli()
  const hostClis = host === 'idea' ? ['idea', 'idea64'] : host ? [host] : []
  const found: string[] = []
  const hasIntellij = () => found.some((f) => toolName(f) === 'IntelliJ')
  for (const cli of new Set([...hostClis, 'code', 'kiro', 'idea', 'idea64'])) {
    if (TOOL_NAMES[cli] === 'IntelliJ' && hasIntellij()) continue
    if (await onPath(cli)) found.push(cli)
  }
  if (!hasIntellij()) {
    const launcher = findIntellijLauncher()
    if (launcher) host === 'idea' ? found.unshift(launcher) : found.push(launcher)
  }
  return found
}

interface MergeToolChoice {
  name: string
  value: string
  /** Raison affichée quand le choix n'est pas disponible. */
  disabled?: string
}

/**
 * Choix proposés pour les éditeurs détectés : VS Code / Kiro en deux entrées (éditeur de merge codoc, natif), celle de
 * codoc grisée sans l'extension ; IntelliJ aussi en deux entrées (plugin non détectable) ; puis la résolution manuelle.
 * Ex. `mergeToolChoices(['code'], new Set(['code']))` → `code-codoc`, `code-native`, `none`
 */
export function mergeToolChoices(available: string[], withExtension: Set<string>): MergeToolChoice[] {
  const choices = available.flatMap((cli): MergeToolChoice[] => {
    if (toolName(cli) === 'IntelliJ')
      return [
        {name: `IntelliJ : éditeur de merge codoc, rendu Confluence, plugin codoc requis (${cli}-codoc)`, value: `${cli}-codoc`},
        {name: `IntelliJ : outil de merge natif (${cli}-native)`, value: `${cli}-native`},
      ]
    if (cli !== 'code' && cli !== 'kiro') return [{name: `${toolName(cli)} (${cli})`, value: cli}]
    const codoc: MergeToolChoice = {name: `${toolName(cli)} : éditeur de merge codoc, rendu Confluence (${cli}-codoc)`, value: `${cli}-codoc`}
    if (!withExtension.has(cli)) codoc.disabled = `extension codoc absente de ${toolName(cli)}`
    return [codoc, {name: `${toolName(cli)} : éditeur de merge natif (${cli}-native)`, value: `${cli}-native`}]
  })
  return [...choices, {name: 'Résolution manuelle (marqueurs dans le fichier)', value: 'none'}]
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
  const vscodeClis = available.filter((cli) => cli === 'code' || cli === 'kiro')
  const installed = await Promise.all(vscodeClis.map((cli) => hasCodocExtension(cli)))
  const choices = mergeToolChoices(available, new Set(vscodeClis.filter((_, i) => installed[i])))
  const value = await select({
    message: 'Outil de résolution des conflits',
    choices,
    default: choices.find((c) => !c.disabled)?.value,
  })
  process.env.CODOC_MERGE_TOOL = value
  if (await confirm({message: `Mémoriser ce choix dans ${USER_ENV_FILE} (CODOC_MERGE_TOOL) ?`, default: true})) {
    upsertEnvLine(USER_ENV_FILE, 'CODOC_MERGE_TOOL', value)
  }
  return parseMergeTool(value)!
}

interface MergeFiles {
  base: string
  local: string
  remote: string
  merged: string
}

const quote = (p: string) => `"${p.replace(/"/g, '\\"')}"`
// Lanceur par chemin complet (souvent dans `Program Files`) : quoté.
const cliArg = (cli: string) => (/\s/.test(cli) ? quote(cli) : cli)

/** Ligne de commande shell (arguments déjà quotés) qui lance `tool` sur `f` ; `undefined` pour `none`. */
export function mergeCommandLine(tool: MergeTool, f: MergeFiles): string | undefined {
  if ((tool.kind === 'vscode' || tool.kind === 'idea') && tool.editor === 'codoc') {
    // Éditeur de merge codoc (extension / plugin) : s'ouvre d'office sur `x.merge.md` ; « Terminer » ferme l'onglet.
    return [cliArg(tool.cli), '--wait', quote(f.merged)].join(' ')
  }
  if (tool.kind === 'vscode') {
    // Éditeur de merge natif : local | Confluence, résultat en dessous ; fermer l'onglet termine `--wait`.
    return [tool.cli, '--wait', '--merge', ...[f.local, f.remote, f.base, f.merged].map(quote)].join(' ')
  }
  if (tool.kind === 'idea')
    return [
      cliArg(tool.cli),
      'merge',
      ...[f.local, f.remote, f.base, f.merged].map(quote),
    ].join(' ')
  if (tool.kind === 'custom') {
    return tool.command
      .replaceAll('$BASE', quote(f.base))
      .replaceAll('$LOCAL', quote(f.local))
      .replaceAll('$REMOTE', quote(f.remote))
      .replaceAll('$MERGED', quote(f.merged))
  }
  return undefined
}

/** Éditeur de merge codoc : ouvre la liste des docs en conflit et attend sa fermeture (« Terminer » de la liste). */
export function mergeListCommandLine(cli: string, listFile: string): string {
  return [cliArg(cli), '--wait', quote(listFile)].join(' ')
}

async function launch(tool: MergeTool, f: MergeFiles): Promise<void> {
  await run(mergeCommandLine(tool, f))
}

async function run(cmd: string | undefined): Promise<void> {
  if (!cmd) return
  // Ligne passée telle quelle au shell (résout code.cmd, idea.bat sous Windows). Pas d'execaCommand : il découpe
  // sur les espaces sans tenir compte des guillemets, ce qui casse les chemins avec espaces.
  await execa(cmd, {shell: true, stdio: 'inherit'})
}

/** Doc en conflit à résoudre : texte fusionné à marqueurs et les trois versions comparées. */
export interface ConflictDoc {
  /** Chemin absolu de la doc (jamais modifiée ici). */
  absDoc: string
  relPath: string
  markedText: string
  localText: string
  baseText: string
  remoteText: string
  conflicts: number
}

/** Dossier de travail d'une doc : `<root>/<chemin de la doc sans .md>/`. Ex. `docs/guide/a.md` → `<root>/docs/guide/a` */
export function conflictDirOf(root: string, relPath: string): string {
  const rel = path.posix
    .normalize(relPath.replace(/\\/g, '/'))
    .replace(/^(\.\.\/)+/, '')
    .replace(/\.md$/i, '')
  return path.join(root, ...rel.split('/'))
}

interface Workspace {
  doc: ConflictDoc
  dir: string
  files: MergeFiles
  restore: (text: string) => string
}

/** Pose les versions de `doc` dans son dossier de travail, liens relatifs réécrits pour viser les mêmes fichiers. */
function openWorkspace(root: string, doc: ConflictDoc): Workspace {
  const dir = conflictDirOf(root, doc.relPath)
  fs.mkdirSync(dir, {recursive: true})
  const files = mergeSideFiles(path.join(dir, path.basename(doc.absDoc)))
  const links = linkMover(path.dirname(doc.absDoc), dir)
  fs.writeFileSync(files.merged, links.move(doc.markedText), 'utf8')
  fs.writeFileSync(files.local, links.move(doc.localText), 'utf8')
  fs.writeFileSync(files.base, links.move(doc.baseText), 'utf8')
  fs.writeFileSync(files.remote, links.move(doc.remoteText), 'utf8')
  return {doc, dir, files, restore: links.restore}
}

/** Retire les dossiers de travail, puis les dossiers devenus vides jusqu'à `.codoc/` inclus. */
function closeWorkspaces(root: string, spaces: Workspace[]): void {
  for (const w of spaces) {
    for (const f of Object.values(w.files)) fs.rmSync(f, {force: true})
    for (let d = w.dir; d.startsWith(root); d = path.dirname(d)) if (!removeIfEmpty(d)) break
  }
  fs.rmSync(path.join(root, MERGE_LIST_FILE), {force: true})
  removeIfEmpty(root)
  removeIfEmpty(path.dirname(root))
}

function removeIfEmpty(dir: string): boolean {
  try {
    if (fs.readdirSync(dir).length) return false
    fs.rmdirSync(dir)
    return true
  } catch {
    return false
  }
}

const relToCwd = (p: string) => path.relative(process.cwd(), p) || p

/** Vrai si l'extension codoc est installée dans l'éditeur `cli` (`code --list-extensions`). */
async function hasCodocExtension(cli: string): Promise<boolean> {
  const res = await execa(`${cli} --list-extensions`, {shell: true, reject: false, timeout: 20_000})
  return res.exitCode === 0 && String(res.stdout).toLowerCase().split(/\r?\n/).includes(CODOC_EXTENSION_ID)
}

/** Éditeur VS Code / Kiro non précisé : celui de codoc si l'extension est installée, sinon le natif. */
async function withEditor(tool: MergeTool): Promise<MergeTool> {
  if (tool.kind !== 'vscode' || tool.editor) return tool
  return {...tool, editor: (await hasCodocExtension(tool.cli)) ? 'codoc' : 'native'}
}

/** Écrit `<root>/conflits.json` : une ligne par doc dans la première page de l'éditeur de merge codoc. */
function writeMergeList(root: string, spaces: Workspace[]): string {
  const file = path.join(root, MERGE_LIST_FILE)
  const list: MergeList = {
    docs: spaces.map((w) => ({
      doc: w.doc.relPath.replace(/\\/g, '/'),
      title: firstHeading(w.doc.localText),
      merge: path.relative(root, w.files.merged).split(path.sep).join('/'),
      conflicts: w.doc.conflicts,
    })),
  }
  fs.writeFileSync(file, JSON.stringify(list, null, 2) + '\n', 'utf8')
  return file
}

/**
 * Lance l'outil sur toutes les docs : éditeur codoc (VS Code, Kiro, IntelliJ) ouvert sur la liste des docs (fermer la liste rend la main),
 * onglets de merge natifs VS Code / Kiro ouverts ensemble (chacun se termine par « Complete Merge »), un merge à la
 * fois pour IntelliJ et une commande perso.
 */
async function launchAll(tool: MergeTool, root: string, spaces: Workspace[]): Promise<void> {
  if ((tool.kind === 'vscode' || tool.kind === 'idea') && tool.editor === 'codoc') await run(mergeListCommandLine(tool.cli, writeMergeList(root, spaces)))
  else if (tool.kind === 'vscode') await Promise.all(spaces.map((w) => launch(tool, w.files)))
  else for (const w of spaces) await launch(tool, w.files)
}

/**
 * Résout en une fois les conflits de toutes les docs `docs` : leurs fichiers de travail sont posés dans
 * `root/<chemin de la doc>/` (les .md ne sont pas touchés), l'outil de merge est ouvert sur toutes, puis seules les
 * docs qui gardent des marqueurs sont reproposées. Retourne le texte résolu de chaque doc (par `relPath`), ou
 * `undefined` si l'utilisateur abandonne. `onInterrupt` : nettoyage supplémentaire sur Ctrl-C.
 */
export async function resolveConflicts(params: {
  tool: MergeTool
  root: string
  docs: ConflictDoc[]
  onInterrupt?: () => void
}): Promise<Map<string, string> | undefined> {
  const {root} = params
  const tool = await withEditor(params.tool)
  const {input, select} = await import('@inquirer/prompts')
  const spaces: Workspace[] = []
  const cleanup = () => closeWorkspaces(root, spaces)
  // Ctrl-C pendant l'outil de merge : le `finally` ne s'exécute pas. Fichiers de travail retirés ; aucune doc n'a été
  // modifiée et le lock n'a pas bougé : le prochain sync refait le merge.
  const onSigint = () => {
    cleanup()
    params.onInterrupt?.()
    process.exit(130)
  }
  process.once('SIGINT', onSigint)

  try {
    for (const doc of params.docs) spaces.push(openWorkspace(root, doc))
    const total = params.docs.reduce((n, d) => n + d.conflicts, 0)
    log.warning2(
      `[CONFLIT] ${params.docs.length} doc(s) en conflit entre local et Confluence (${total} conflit(s)) - fichiers de travail dans ${relToCwd(root)} :`,
    )
    for (const d of params.docs) log.info4(`${d.relPath} : ${d.conflicts} conflit(s)`)

    const resolved = new Map<string, string>()
    let todo = spaces
    let useTool = tool.kind !== 'none'
    for (;;) {
      if (useTool) {
        log.info4(
          (tool.kind === 'vscode' || tool.kind === 'idea') && tool.editor === 'codoc'
            ? `Ouverture de la liste des ${todo.length} doc(s) en conflit dans ${toolName(tool.cli)} (double-clic : local | résultat | Confluence, rendu Markdown ou Confluence) : « Terminer » sur la liste reprend le sync.`
            : tool.kind === 'vscode'
            ? `Ouverture de ${todo.length} merge(s) ${toolName(tool.cli)} (local | Confluence, résultat en dessous ; aperçu codoc via le bouton de l'extension) : « Complete Merge » sur chacun reprend le sync.`
            : tool.kind === 'idea'
              ? `Ouverture des merges IntelliJ, l'un après l'autre (local | résultat | Confluence) : « Apply » passe au suivant.`
              : `Ouverture de l'outil de merge pour chaque doc : enregistre puis ferme-le pour passer à la suivante.`,
        )
        try {
          await launchAll(tool, root, todo)
        } catch (err) {
          log.warning4(`Outil de merge indisponible (${(err as Error).message}) : résolution manuelle.`)
          useTool = false
          continue
        }
      } else {
        log.info4('Résous les marqueurs <<<<<<< / >>>>>>> (local = ta version, confluence = la page) dans :')
        for (const w of todo) log.info4(`  ${relToCwd(w.files.merged)}`)
        await input({message: 'Appuie sur Entrée une fois tous les conflits résolus et les fichiers enregistrés'})
      }

      const left: Workspace[] = []
      for (const w of todo) {
        const text = fs.readFileSync(w.files.merged, 'utf8')
        if (hasConflictMarkers(text)) left.push(w)
        else resolved.set(w.doc.relPath, w.restore(text))
      }
      if (left.length === 0) return resolved

      const choice = await select({
        message: `${left.length} doc(s) contiennent encore des marqueurs de conflit : ${left.map((w) => w.doc.relPath).join(', ')}`,
        choices: [
          ...(tool.kind === 'none' ? [] : [{name: "Rouvrir l'outil de merge sur ces docs", value: 'tool'}]),
          {name: 'Résoudre à la main dans les fichiers', value: 'manual'},
          {name: 'Abandonner (aucune doc modifiée)', value: 'abort'},
        ],
      })
      if (choice === 'abort') return undefined
      useTool = choice === 'tool'
      todo = left
    }
  } finally {
    process.removeListener('SIGINT', onSigint)
    cleanup()
  }
}

/**
 * Chemins des versions local / base / Confluence et du résultat (`x.merge.md`) posés à côté de `absDoc` (dans son dossier de travail), sans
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
