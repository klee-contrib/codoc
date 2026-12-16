import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {afterEach, beforeEach, describe, it} from 'node:test'

import type {AppConfig} from '../../../src/types/codoc-types.js'
import {LEGACY_DOC_INDEX_FILE, removeLegacyDocIndex, renderDocIndex} from '../../../src/use-cases/agent-context/doc-index.js'

let root: string
const put = (rel: string, content: string) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), {recursive: true})
  fs.writeFileSync(path.join(root, rel), content, 'utf8')
}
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

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'codoc-doc-index-'))
  put('README.md', '# Projet\n')
  put('doc/api/Sommaire.md', '# Sommaire\n')
  put('doc/api/Sécurité/Jetons.md', '# Jetons\n')
})
afterEach(() => fs.rmSync(root, {recursive: true, force: true}))

describe('renderDocIndex', () => {
  it("une ligne par entrée (sujets, copie Confluence), surcharges en retrait et relatives à l'entrée, sans URL", () => {
    const {content} = renderDocIndex(config([apiDoc, readme]), root)
    assert.equal(
      content,
      '- `doc/api/` (copie Confluence) : API, auth\n  - `Sécurité/` : jetons, OAuth\n  - `Sommaire.md` : sommaire\n- `README.md` : installation',
    )
  })

  it("surcharge introuvable (ex. chemin slugifié) : absente de l'index et signalée, sans deviner le chemin", () => {
    const {content, missing} = renderDocIndex(config([apiDoc]), root)
    assert.deepEqual(missing, ['doc/api/securite'])
    assert.ok(!content.includes('slugifié'))
  })

  it('sans mots-clés : sujet = titre Confluence, sinon chemin', () => {
    const {content} = renderDocIndex(config([{path: 'README.md', maintainedIn: 'code', confluence: {title: 'Lisez-moi'}}]), root)
    assert.equal(content, '- `README.md` : Lisez-moi')
  })

  it('reste compact : ni liste de pages ni titres', () => {
    const {content} = renderDocIndex(config([apiDoc, readme]), root)
    assert.ok(!content.includes('Jetons'))
    assert.ok(content.length < 300, `${content.length} caractères`)
  })
})

describe('removeLegacyDocIndex', () => {
  it("retire l'ancien .codoc/index/doc.md et son dossier vide, sans toucher au reste", () => {
    assert.equal(LEGACY_DOC_INDEX_FILE, '.codoc/index/doc.md')
    put(LEGACY_DOC_INDEX_FILE, '# Index\n')
    removeLegacyDocIndex(root)
    assert.ok(!exists('.codoc/index'))
    assert.ok(exists('README.md'))
    removeLegacyDocIndex(root)
  })

  it("garde le dossier .codoc/index s'il contient autre chose", () => {
    put(LEGACY_DOC_INDEX_FILE, '# Index\n')
    put('.codoc/index/autre.md', 'x')
    removeLegacyDocIndex(root)
    assert.ok(!exists(LEGACY_DOC_INDEX_FILE))
    assert.ok(exists('.codoc/index/autre.md'))
  })
})
