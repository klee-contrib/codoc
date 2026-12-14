#!/usr/bin/env node
// Release locale des extensions éditeur, en secours du workflow release-extensions.yml (tag
// codoc-extensions/x.y.z) : `npm run release:extensions -- [options]`
//
//   - VS Code / Kiro (vscode-extension/) : typecheck, tests, .vsix, publication sur le Marketplace VS Code et Open VSX ;
//   - IntelliJ (intellij-plugin/) : buildPlugin, verifyPluginStructure, [verifyPlugin]. Le zip se joint à la main à
//     une Release GitHub (avec updatePlugins.xml : scripts/intellij-update-plugins.mjs).
//
// Tokens lus dans .env-codoc (racine du dépôt) puis ~/.env-codoc ; l'environnement du shell prime :
//   - VSCE_PAT : PAT Azure DevOps (scope Marketplace › Manage, toutes organisations), Marketplace VS Code ;
//   - OVSX_PAT : https://open-vsx.org/user-settings/tokens, Open VSX.
//
// Options :
//   --only vscode|intellij   une seule extension
//   --dry-run                build et vérifications seulement, rien n'est publié
//   --skip-tests             saute typecheck et tests de l'extension VS Code
//   --verify                 lance le Plugin Verifier IntelliJ (télécharge plusieurs IDE la 1re fois)

import {spawnSync} from 'node:child_process'
import {existsSync, readFileSync} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import dotenv from 'dotenv'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const VSCODE_DIR = path.join(ROOT, 'vscode-extension')
const INTELLIJ_DIR = path.join(ROOT, 'intellij-plugin')
const IS_WINDOWS = process.platform === 'win32'

// --- Options -------------------------------------------------------------------------------------------------

const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const onlyIndex = args.indexOf('--only')
const only = onlyIndex === -1 ? undefined : args[onlyIndex + 1]
if (only && only !== 'vscode' && only !== 'intellij') fail(`--only : "vscode" ou "intellij" attendu, reçu "${only}"`)
const dryRun = flag('--dry-run')
const skipTests = flag('--skip-tests')
const verify = flag('--verify')

// Premier fichier chargé prioritaire (dotenv n'écrase pas une variable déjà définie).
for (const file of [path.join(ROOT, '.env-codoc'), path.join(os.homedir(), '.env-codoc')]) {
  if (existsSync(file)) dotenv.config({path: file, quiet: true})
}

// --- Utilitaires ---------------------------------------------------------------------------------------------

function fail(message) {
  console.error(`\n✖ ${message}`)
  process.exit(1)
}

function step(title) {
  console.log(`\n▶ ${title}`)
}

/** Lance une commande (sortie affichée) ; échoue le script si elle échoue. */
function run(command, commandArgs, {cwd} = {}) {
  // npm/npx/gradlew.bat sont des scripts .cmd/.bat sous Windows : passage par le shell (arguments fixes).
  // Une seule chaîne (et non command + args) pour éviter l'avertissement DEP0190 de Node. Guillemets pour un
  // chemin seulement : `"npm"` entre guillemets fausse le %~dp0 de npm.cmd (il cherche npm dans le dossier courant).
  const quoted = command.includes(path.sep) ? `"${command}"` : command
  const result = IS_WINDOWS
    ? spawnSync([quoted, ...commandArgs].join(' '), {cwd, stdio: 'inherit', shell: true})
    : spawnSync(command, commandArgs, {cwd, stdio: 'inherit'})
  if (result.status !== 0) fail(`Échec : ${command} ${commandArgs.join(' ')} (dans ${cwd})`)
  return result.status === 0
}

const summary = []

// --- VS Code / Kiro → Marketplace VS Code, Open VSX ----------------------------------------------------------

async function releaseVscode() {
  const pkg = JSON.parse(readFileSync(path.join(VSCODE_DIR, 'package.json'), 'utf8'))
  const {publisher, name, version} = pkg
  const vsix = path.join(VSCODE_DIR, `${name}-${version}.vsix`)
  console.log(`\n=== Extension VS Code / Kiro : ${publisher}.${name} ${version} ===`)

  const published = await openVsxHasVersion(publisher, name, version)
  if (published && !dryRun) {
    summary.push(
      `VS Code : ${version} déjà publiée sur Open VSX, rien fait (monter "version" dans vscode-extension/package.json)`,
    )
    return
  }

  step('Installation des dépendances (npm ci)')
  run('npm', ['ci', '--no-audit', '--no-fund'], {cwd: VSCODE_DIR})
  if (!skipTests) {
    step('Typecheck et tests')
    run('npm', ['run', 'typecheck'], {cwd: VSCODE_DIR})
    run('npm', ['test'], {cwd: VSCODE_DIR})
  }
  step('Build et packaging (.vsix)')
  run('npm', ['run', 'package'], {cwd: VSCODE_DIR})
  if (!existsSync(vsix)) fail(`.vsix introuvable : ${vsix}`)

  if (dryRun) {
    summary.push(
      `VS Code : ${path.relative(ROOT, vsix)} prêt (dry-run${published ? ', version déjà sur Open VSX' : ''})`,
    )
    return
  }
  // vsce et ovsx lisent leur token dans VSCE_PAT / OVSX_PAT : il n'apparaît pas dans la ligne de commande.
  if (process.env.VSCE_PAT) {
    step('Publication sur le Marketplace VS Code')
    run('npx', ['vsce', 'publish', '--packagePath', path.basename(vsix)], {cwd: VSCODE_DIR})
    summary.push(
      `VS Code : ${version} publiée sur https://marketplace.visualstudio.com/items?itemName=${publisher}.${name}`,
    )
  } else {
    summary.push(`VS Code : NON publiée sur le Marketplace VS Code (VSCE_PAT absent de .env-codoc)`)
  }
  if (process.env.OVSX_PAT) {
    step('Publication sur Open VSX')
    run('npx', ['--yes', 'ovsx', 'publish', path.basename(vsix)], {cwd: VSCODE_DIR})
    summary.push(`VS Code : ${version} publiée sur https://open-vsx.org/extension/${publisher}/${name}`)
  } else {
    summary.push(
      `VS Code : NON publiée sur Open VSX (OVSX_PAT absent de .env-codoc), .vsix : ${path.relative(ROOT, vsix)}`,
    )
  }
}

async function openVsxHasVersion(publisher, name, version) {
  try {
    const response = await fetch(`https://open-vsx.org/api/${publisher}/${name}/${version}`)
    return response.ok
  } catch {
    console.warn('  (Open VSX injoignable : vérification de version sautée)')
    return false
  }
}

// --- IntelliJ → zip ------------------------------------------------------------------------------------------

function releaseIntellij() {
  // build.gradle.kts reprend la version de l'extension VS Code.
  const {version} = JSON.parse(readFileSync(path.join(VSCODE_DIR, 'package.json'), 'utf8'))
  console.log(`\n=== Plugin IntelliJ ${version} ===`)

  // Chemin absolu : cmd ne cherche pas forcément dans le dossier courant (NoDefaultCurrentDirectoryInExePath).
  const gradlew = path.join(INTELLIJ_DIR, IS_WINDOWS ? 'gradlew.bat' : 'gradlew')
  const tasks = ['buildPlugin', 'verifyPluginStructure']
  if (verify) tasks.push('verifyPlugin')

  step(`Gradle : ${tasks.join(', ')}`)
  run(gradlew, tasks, {cwd: INTELLIJ_DIR})
  const zip = path.join('intellij-plugin', 'build', 'distributions')
  summary.push(
    `IntelliJ : zip ${version} prêt dans ${zip}. Publication : Release GitHub (tag codoc-extensions/${version}) ` +
      'avec updatePlugins.xml (node scripts/intellij-update-plugins.mjs --url <url du zip> --out updatePlugins.xml)',
  )
}

// --- Main ----------------------------------------------------------------------------------------------------

const status = spawnSync('git', ['status', '--porcelain'], {cwd: ROOT, encoding: 'utf8'})
if (status.stdout?.trim())
  console.warn('⚠ Le dépôt a des modifications non commitées : elles partiront dans les paquets.')
if (dryRun) console.log('Mode dry-run : rien ne sera publié.')

if (!only || only === 'vscode') await releaseVscode()
if (!only || only === 'intellij') releaseIntellij()

console.log('\n=== Résumé ===')
for (const line of summary) console.log(`  • ${line}`)
