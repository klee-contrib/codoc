import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {compareVersions} from '../../../src/config/codoc-version.js'
import {MARKDOWN_MIGRATIONS, migrateMarkdown, pendingMigrations} from '../../../src/services/conversion/markdown-migrations.js'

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
