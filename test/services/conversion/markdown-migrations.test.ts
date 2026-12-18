import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {compareVersions} from '../../../src/config/codoc-version.js'
import {confluenceStorageToMarkdown} from '../../../src/services/conversion/confluenceToMarkdown/index.js'
import {
  flattenedSwaggerCount,
  MARKDOWN_MIGRATIONS,
  migrateMarkdown,
  pendingMigrations,
} from '../../../src/services/conversion/markdown-migrations.js'
import {renderConfluencePage} from '../../../src/services/conversion/markdownToConfluence/index.js'

// Sortie d'un pull codoc < 0.5.0 → sortie d'un pull 0.5.0.
const OLD = `# Titre

<table data-table-width="1800" data-layout="align-start">
<colgroup><col style="width: 226.0px;"><col style="width: 532.0px;"></colgroup>
<tbody>
<tr><th>A</th><th>B</th></tr>
<tr><td rowspan="2" data-highlight-colour="#f4f5f7">x</td><td><img src="img/b.png" alt="b.png" data-layout="center"></td></tr>
<tr><td>2</td></tr>
</tbody>
</table>

Statut : <span data-confluence-status="Green" style="background-color:#E3FCEF;color:#006644">DONE</span> validé.

<img src="img/a.png" alt="a.png" width="360" data-layout="center">

<img src="https://x.io/a.png" alt="a.png" width="360" data-layout="center">

<img src="img/c.png" alt="Schéma" width="360" data-layout="center">
`

const NEW = `# Titre

<table data-table-width="1800" data-layout="align-start" data-widths="226 532">
<tr><th>A</th><th>B</th></tr>
<tr><td rowspan="2" data-bg="#f4f5f7">x</td><td><img src="img/b.png" alt="b.png" data-layout="center"></td></tr>
<tr><td>2</td></tr>
</table>

Statut : <span data-confluence-status="Green">DONE</span> validé.

<img src="img/a.png" width="360" data-layout="center">

<img src="https://x.io/a.png" alt="a.png" width="360" data-layout="center">

<img src="img/c.png" alt="Schéma" width="360" data-layout="center">
`

describe('migrateMarkdown', () => {
  it('met la sortie d’un ancien pull au format courant', () => {
    assert.equal(migrateMarkdown(OLD, MARKDOWN_MIGRATIONS), NEW)
  })

  it('est idempotent (rejouable à chaque montée de version)', () => {
    assert.equal(migrateMarkdown(NEW, MARKDOWN_MIGRATIONS), NEW)
  })

  it('garde <tbody> et sa ligne quand le tableau a plusieurs sections', () => {
    const md = '<table>\n<thead>\n<tr><th>A</th></tr>\n</thead>\n<tbody>\n<tr><td>1</td></tr>\n</tbody>\n</table>\n'
    assert.equal(migrateMarkdown(md, MARKDOWN_MIGRATIONS), md)
  })

  it('ne touche pas aux blocs de code, y compris dans une citation', () => {
    const code = '```html\n<span data-confluence-status="Green" style="color:red">X</span>\n```\n'
    const quoted = '> ```\n> <img src="img/a.png" alt="a.png" width="1" data-layout="center">\n> ```\n'
    assert.equal(migrateMarkdown(code + '\n' + quoted, MARKDOWN_MIGRATIONS), code + '\n' + quoted)
  })

  it('sans migration à appliquer, rend le texte inchangé (fins de ligne comprises)', () => {
    assert.equal(migrateMarkdown('a\r\nb', []), 'a\r\nb')
  })
})

const b64 = (xml: string) => Buffer.from(xml, 'utf8').toString('base64')
const publish = (markdown: string) => renderConfluencePage(markdown, {diagramBaseName: 'p', sourceFile: 'doc/p.md'}).xml

// Macro inconnue dans une cellule : XML échappé (pull < 0.5.0, blancs déjà réduits) → base64 (pull 0.5.0).
const MACRO = '<ac:structured-macro ac:name="unknown-x"><ac:plain-text-body><![CDATA[ligne 1 ligne "2" & <3>]]></ac:plain-text-body></ac:structured-macro>'
const OLD_CELL_MACRO =
  '<table>\n<tr><td><div data-confluence-macro-preserved="1">&lt;ac:structured-macro ac:name="unknown-x"&gt;' +
  '&lt;ac:plain-text-body&gt;&lt;![CDATA[ligne 1 ligne "2" &amp; &lt;3&gt;]]&gt;&lt;/ac:plain-text-body&gt;' +
  '&lt;/ac:structured-macro&gt;</div></td></tr>\n</table>\n'
const NEW_CELL_MACRO = `<table>\n<tr><td><div data-confluence-macro="${b64(MACRO)}"></div></td></tr>\n</table>\n`

describe('migrateMarkdown - macros préservées en cellule de tableau', () => {
  it('ancienne sortie du pull → nouvelle sortie (même forme qu’un pull 0.5.0 du même XML)', () => {
    assert.equal(migrateMarkdown(OLD_CELL_MACRO, MARKDOWN_MIGRATIONS), NEW_CELL_MACRO)
    assert.equal(confluenceStorageToMarkdown(`<table><tbody><tr><td>${MACRO}</td></tr></tbody></table>`), NEW_CELL_MACRO.trimEnd())
  })

  it('idempotent, et page publiée inchangée', () => {
    assert.equal(migrateMarkdown(NEW_CELL_MACRO, MARKDOWN_MIGRATIONS), NEW_CELL_MACRO)
    assert.equal(publish(NEW_CELL_MACRO), publish(OLD_CELL_MACRO))
  })
})

// Swagger préservé par un pull < 0.5.0 : définition aplatie, irrécupérable hors ligne (signalée, publication bloquée).
const swagger = (content: string) =>
  '<ac:adf-extension><ac:adf-node type="extension"><ac:adf-attribute key="extension-key">' +
  'a/b/static/swagger-integration</ac:adf-attribute><ac:adf-attribute key="parameters">' +
  `<ac:adf-parameter key="guest-params"><ac:adf-parameter key="open-api-content">${content}</ac:adf-parameter>` +
  '</ac:adf-parameter></ac:adf-attribute></ac:adf-node></ac:adf-extension>'
const FLAT = swagger('openapi: 3.0.3 info: title: API - donn&eacute;es version: 1.0.0 paths: {}')
const KEPT = swagger('openapi: 3.0.3\ninfo:\n  title: API\n  version: 1.0.0\npaths: {}')

describe('flattenedSwaggerCount', () => {
  it('compte les swaggers aplatis (base64, dans une citation ou en ancienne forme de cellule)', () => {
    const md = [
      `<div data-confluence-macro="${b64(FLAT)}"></div>`,
      `> <div data-confluence-macro="${b64(FLAT)}"></div>`,
      `<table><tr><td><div data-confluence-macro-preserved="1">${FLAT.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</div></td></tr></table>`,
    ].join('\n\n')
    assert.equal(flattenedSwaggerCount(md), 3)
    assert.equal(flattenedSwaggerCount(migrateMarkdown(md, MARKDOWN_MIGRATIONS)), 3, 'toujours signalés après migrate')
  })

  it('ignore les swaggers intacts, les autres macros et les blocs de code', () => {
    const md = [
      `<div data-confluence-macro="${b64(KEPT)}"></div>`,
      `<div data-confluence-macro="${b64(MACRO)}"></div>`,
      '```html',
      `<div data-confluence-macro="${b64(FLAT)}"></div>`,
      '```',
      '```openapi\nopenapi: 3.0.3\ninfo:\n  title: A\n```',
    ].join('\n\n')
    assert.equal(flattenedSwaggerCount(md), 0)
  })
})

describe('compareVersions', () => {
  it('compare numériquement chaque segment', () => {
    assert.equal(compareVersions('0.10.0', '0.9.1'), 1)
    assert.equal(compareVersions('0.4.1', '0.5.0'), -1)
    assert.equal(compareVersions('0.5.0', '0.5.0-beta.1'), 0)
  })
})

describe('pendingMigrations', () => {
  it('toutes sans version connue, aucune depuis la version courante', () => {
    assert.equal(pendingMigrations(undefined).length, MARKDOWN_MIGRATIONS.length)
    assert.deepEqual(pendingMigrations('0.4.1').map((m) => m.since), ['0.5.0'])
    assert.deepEqual(pendingMigrations('0.5.0'), [])
  })
})
