import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {afterEach, beforeEach, describe, it} from 'node:test'

import type {PublishState} from '../../../src/services/lock/lock-file.js'
import type {AppConfig} from '../../../src/types/codoc-types.js'
import {DOC_INDEX_FILE, renderDocIndex, writeDocIndex} from '../../../src/use-cases/agent-context/doc-index.js'

let root: string
const put = (rel: string, content: string) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), {recursive: true})
  fs.writeFileSync(path.join(root, rel), content, 'utf8')
}
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8')
const exists = (rel: string) => fs.existsSync(path.join(root, rel))
const config = (docs: unknown[]) => ({docs}) as unknown as AppConfig

const apiDoc = {
  path: 'doc/api/**',
  keywords: ['API', 'auth'],
  maintainedIn: 'confluence',
  confluence: {},
  keywordOverrides: [
    {path: 'doc/api/Sécurité', keywords: ['jetons', 'OAuth']},
    {path: 'doc/api/Sommaire', keywords: ['sommaire']},
    {path: 'doc/api/securite', keywords: ['chemin slugifié']},
  ],
}
const readme = {path: 'README.md', keywords: ['installation'], maintainedIn: 'code', confluence: {title: 'Lisez-moi'}}

const lock: PublishState = {
  lastPublished: '',
  pages: {
    p1: {
      confluencePageId: '1',
      environment: 'prod',
      title: 'API',
      confluenceUrl: 'https://acme.atlassian.net/wiki/x/1',
      sourceFile: 'doc/api',
      publishedAt: '',
      maintainedIn: 'confluence',
    },
  },
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'codoc-doc-index-'))
  put('README.md', '# Projet\n')
  put('doc/api/Sommaire.md', '# Sommaire\n')
  put('doc/api/Sécurité/Jetons.md', '# Jetons\n')
})
afterEach(() => fs.rmSync(root, {recursive: true, force: true}))

describe('renderDocIndex', () => {
  it("une ligne par entrée (sujets, ⚑, URL), surcharges en retrait et relatives à l'entrée", () => {
    const {content} = renderDocIndex(config([apiDoc, readme]), root, lock)
    assert.ok(
      content.includes(
        '- `doc/api/` ⚑ : API, auth - https://acme.atlassian.net/wiki/x/1\n  - `Sécurité/` : jetons, OAuth\n  - `Sommaire.md` : sommaire\n- `README.md` : installation\n',
      ),
    )
  })

  it("surcharge introuvable (ex. chemin slugifié) : absente de l'index et signalée, sans deviner le chemin", () => {
    const {content, missing} = renderDocIndex(config([apiDoc]), root)
    assert.deepEqual(missing, ['doc/api/securite'])
    assert.ok(!content.includes('slugifié'))
  })

  it('sans mots-clés : sujet = titre Confluence, sinon chemin', () => {
    const {content} = renderDocIndex(config([{path: 'README.md', maintainedIn: 'code', confluence: {title: 'Lisez-moi'}}]), root)
    assert.ok(content.includes('- `README.md` : Lisez-moi\n'))
  })

  it('reste compact : ni liste de pages ni titres', () => {
    const {content} = renderDocIndex(config([apiDoc, readme]), root, lock)
    assert.ok(!content.includes('Jetons'))
    assert.ok(content.length < 800, `${content.length} caractères`)
  })
})

describe('writeDocIndex', () => {
  it("écrit dans .codoc/index, hors de la doc, et retire l'index sans doc", () => {
    assert.equal(DOC_INDEX_FILE, '.codoc/index/doc.md')
    assert.deepEqual(writeDocIndex(config([apiDoc, readme]), root), ['doc/api/securite'])
    assert.ok(read(DOC_INDEX_FILE).includes('README.md'))
    assert.ok(!exists('doc/api/INDEX.md'))

    writeDocIndex(config([]), root)
    assert.ok(!exists(DOC_INDEX_FILE))
  })
})
