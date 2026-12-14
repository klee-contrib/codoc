#!/usr/bin/env node
// updatePlugins.xml du plugin IntelliJ (dépôt de plugins personnalisé, à la place du JetBrains Marketplace) :
//   node scripts/intellij-update-plugins.mjs --url <URL du .zip> [--out updatePlugins.xml]
//
// Lancé par .github/workflows/release-extensions.yml, qui joint le fichier à la Release GitHub. Les IDE l'ajoutent
// une fois : Settings › Plugins › ⚙ › Manage Plugin Repositories… →
// https://github.com/klee-contrib/codoc/releases/latest/download/updatePlugins.xml
//
// Sources : id, nom, éditeur, description et notes de version dans plugin.xml ; version dans
// vscode-extension/package.json (reprise par build.gradle.kts) ; build minimal (sinceBuild) dans build.gradle.kts.

import {readFileSync, writeFileSync} from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function fail(message) {
  console.error(`✖ ${message}`)
  process.exit(1)
}

function option(name) {
  const index = process.argv.indexOf(name)
  return index === -1 ? undefined : process.argv[index + 1]
}

const url = option('--url')
const out = option('--out') ?? 'updatePlugins.xml'
if (!url || !url.startsWith('https://')) fail('--url <URL https du .zip> attendu')

const read = (file) => readFileSync(path.join(ROOT, file), 'utf8')
const pluginXml = read('intellij-plugin/src/main/resources/META-INF/plugin.xml')
const gradle = read('intellij-plugin/build.gradle.kts')
const {version} = JSON.parse(read('vscode-extension/package.json'))

/** Contenu brut d'un élément de plugin.xml (CDATA compris), ou échec s'il manque. */
function element(name) {
  const match = pluginXml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`))
  if (!match) fail(`<${name}> introuvable dans plugin.xml`)
  return match[1].trim()
}

const sinceBuild = gradle.match(/sinceBuild\s*=\s*"([^"]+)"/)?.[1]
if (!sinceBuild) fail('sinceBuild introuvable dans build.gradle.kts')
const vendorUrl = pluginXml.match(/<vendor\s+url="([^"]+)"/)?.[1]

const escapeAttr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<plugins>
  <plugin id="${escapeAttr(element('id'))}" url="${escapeAttr(url)}" version="${escapeAttr(version)}">
    <idea-version since-build="${escapeAttr(sinceBuild)}"/>
    <name>${element('name')}</name>
    <vendor${vendorUrl ? ` url="${escapeAttr(vendorUrl)}"` : ''}>${element('vendor')}</vendor>
    <description>${element('description')}</description>
    <change-notes>${element('change-notes')}</change-notes>
  </plugin>
</plugins>
`

writeFileSync(out, xml)
console.log(`${out} : ${element('id')} ${version} (build ${sinceBuild}+) → ${url}`)
