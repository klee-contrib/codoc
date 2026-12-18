import '../../services/lock/temp-project-root.js'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {describe, it, mock} from 'node:test'

import {STATE_FILE} from '../../../src/config/codoc-paths.js'
import {CODOC_VERSION} from '../../../src/config/codoc-version.js'
import {loadPublishState, makePageState, PublishState, savePublishState} from '../../../src/services/lock/lock-file.js'
import {log} from '../../../src/services/log/logger.js'
import {checkLocalDocsFormat, upgradeLocalDocs} from '../../../src/use-cases/shared/local-docs-migration.js'
import {hashDocSource} from '../../../src/use-cases/shared/local-drawio-files.js'

const OLD = 'Statut : <span data-confluence-status="Green" style="color:#006644">OK</span>\r\n'
const NEW = 'Statut : <span data-confluence-status="Green">OK</span>\r\n'

const page = (sourceFile: string, markdown: string) =>
  makePageState({
    pageId: sourceFile,
    environment: 'default',
    title: sourceFile,
    url: `https://x/wiki/${sourceFile}`,
    sourceFile,
    maintainedIn: 'code',
    publishedAt: '2026-01-01T00:00:00.000Z',
    sourceHash: hashDocSource(markdown, undefined, sourceFile),
  })

const readLock = () => JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as PublishState

describe('checkLocalDocsFormat', () => {
  it('lock sans version : avertit sans réécrire les .md ni noter de version', () => {
    fs.writeFileSync('intact.md', OLD)
    savePublishState({lastPublished: '', pages: {a: page('intact.md', OLD)}})

    assert.equal(checkLocalDocsFormat(loadPublishState()), true)

    assert.equal(fs.readFileSync('intact.md', 'utf8'), OLD)
    assert.equal(readLock().codocVersion, undefined, 'format antérieur : version non notée tant que migrate n’a pas tourné')
  })

  it('aucune doc suivie : rien à signaler', () => {
    assert.equal(checkLocalDocsFormat({lastPublished: '', pages: {}}), false)
  })

  it('refuse un lock écrit par une version plus récente', () => {
    assert.throws(
      () => checkLocalDocsFormat({codocVersion: '999.0.0', lastPublished: '', pages: {}}),
      /codoc 999\.0\.0, plus récent que la version installée/,
    )
  })
})

describe('savePublishState', () => {
  it('ne rétrograde jamais une version plus récente', () => {
    savePublishState({codocVersion: '999.0.0', lastPublished: '', pages: {}})
    assert.equal(readLock().codocVersion, '999.0.0')
  })
})

describe('upgradeLocalDocs', () => {
  it('lock sans version : migre les .md, garde « non modifié » / « modifié » et note la version courante', () => {
    fs.writeFileSync('intact.md', OLD)
    fs.writeFileSync('edited.md', OLD + 'Ajout local.\r\n')
    const state: PublishState = {lastPublished: '', pages: {a: page('intact.md', OLD), b: page('edited.md', OLD)}}

    assert.equal(upgradeLocalDocs(state), 2)

    assert.equal(fs.readFileSync('intact.md', 'utf8'), NEW, 'fins de ligne CRLF conservées')
    assert.equal(fs.readFileSync('edited.md', 'utf8'), NEW + 'Ajout local.\r\n')
    const lock = readLock()
    assert.equal(Object.keys(lock)[0], 'codocVersion')
    assert.equal(lock.codocVersion, CODOC_VERSION)
    assert.equal(lock.pages.a.sourceHash, hashDocSource(NEW, undefined, 'intact.md'), 'non modifié : empreinte suivie')
    assert.equal(lock.pages.b.sourceHash, hashDocSource(OLD, undefined, 'edited.md'), 'modifié : reste modifié')
  })

  it('relancé : .md déjà au format courant, rien à réécrire', () => {
    const before = fs.readFileSync('intact.md', 'utf8')
    assert.equal(upgradeLocalDocs(loadPublishState()), 0)
    assert.equal(fs.readFileSync('intact.md', 'utf8'), before)
    assert.equal(readLock().codocVersion, CODOC_VERSION)
  })

  it('media card : renomme `cdn_…-<hash>.png` en `media-<hash>.png` (fichier, .md, clés du lock), .md toujours « non modifié »', () => {
    const old = 'cdn_allowAnimated=true&client=927e&coll-1a2b3c4d.png'
    const md = (name: string) => `<img src="img/${name.replace(/&/g, '&amp;')}" alt="cdn?allowAnimated=true&amp;client=927e">\n`
    fs.mkdirSync('img', {recursive: true})
    fs.writeFileSync(`img/${old}`, 'png')
    fs.writeFileSync('media.md', md(old))
    const entry = {...page('media.md', md(old)), mediaHashes: {[old]: 'h1'}, mediaVersions: {[old]: 3}}

    upgradeLocalDocs({lastPublished: '', pages: {m: entry}})

    assert.equal(fs.readFileSync('media.md', 'utf8').replace(/\r\n/g, '\n'), md('media-1a2b3c4d.png'))
    assert.ok(fs.existsSync('img/media-1a2b3c4d.png') && !fs.existsSync(`img/${old}`))
    const lock = readLock().pages.m
    assert.equal(lock.sourceHash, hashDocSource(md('media-1a2b3c4d.png'), undefined, 'media.md'))
    assert.deepEqual(lock.mediaHashes, {'media-1a2b3c4d.png': 'h1'})
    assert.deepEqual(lock.mediaVersions, {'media-1a2b3c4d.png': 3})
  })

  it('swagger aplati par un ancien pull : signalé (à re-tirer), .md laissé tel quel', () => {
    const flat =
      '<ac:adf-extension><ac:adf-node type="extension"><ac:adf-attribute key="extension-key">a/b/static/swagger-integration' +
      '</ac:adf-attribute><ac:adf-parameter key="open-api-content">openapi: 3.0.3 info: title: A version: 1</ac:adf-parameter>' +
      '</ac:adf-node></ac:adf-extension>'
    const md = `# API\n\n<div data-confluence-macro="${Buffer.from(flat).toString('base64')}"></div>\n`
    fs.writeFileSync('swagger.md', md)
    const warnings = mock.method(log, 'warning0', () => {})
    const infos = mock.method(log, 'info0', () => {})
    try {
      assert.equal(upgradeLocalDocs({lastPublished: '', pages: {s: page('swagger.md', md)}}), 0)
    } finally {
      warnings.mock.restore()
      infos.mock.restore()
    }
    assert.equal(fs.readFileSync('swagger.md', 'utf8'), md)
    assert.match(warnings.mock.calls.map((c) => c.arguments[0]).join('\n'), /1 fichier\(s\) contiennent un swagger tiré par codoc < 0\.5\.0/)
    assert.ok(infos.mock.calls.some((c) => c.arguments[0] === '  - swagger.md'))
  })

  it('refuse un lock écrit par une version plus récente', () => {
    assert.throws(
      () => upgradeLocalDocs({codocVersion: '999.0.0', lastPublished: '', pages: {}}),
      /codoc 999\.0\.0, plus récent que la version installée/,
    )
  })
})
