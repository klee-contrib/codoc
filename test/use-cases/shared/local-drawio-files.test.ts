import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {afterEach, beforeEach, describe, it} from 'node:test'

import {hashContent} from '../../../src/services/lock/lock-file.js'
import {
  docSourceMarks,
  drawioFilenameFor,
  hashDocSource,
  localDrawioReader,
} from '../../../src/use-cases/shared/local-drawio-files.js'

describe('local-drawio-files', () => {
  let dir: string
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codoc-drawio-files-'))
  })
  afterEach(() => fs.rmSync(dir, {recursive: true, force: true}))

  // .md hors du dossier d'images : ses liens `img/…` ne résolvent pas, repli sur `imagesDir`.
  const src = () => path.join(dir, 'doc.md')
  const md = '# Doc\n\n![Archi.png](img/Archi.png)\n'

  it('drawioFilenameFor remplace .png par .drawio', () => {
    assert.equal(drawioFilenameFor('Archi.png'), 'Archi.drawio')
  })

  it('localDrawioReader lit le .drawio voisin, undefined sinon', () => {
    fs.writeFileSync(path.join(dir, 'Archi.drawio'), '<mxfile/>')
    const read = localDrawioReader(dir)!
    assert.equal(read('Archi.png'), '<mxfile/>')
    assert.equal(read('Autre.png'), undefined)
    assert.equal(localDrawioReader(undefined), undefined)
  })

  it('pull de dossier : .drawio dans le sous-dossier miroir du PNG pointé par le .md (nom avec espaces)', () => {
    const sub = path.join(dir, 'img', 'Front End', 'Mobile')
    fs.mkdirSync(sub, {recursive: true})
    fs.writeFileSync(path.join(sub, 'Diagramme sans nom.png'), '')
    fs.writeFileSync(path.join(sub, 'Diagramme sans nom.drawio'), '<mxfile/>')
    const page = '![Diagramme sans nom.png](<img/Front End/Mobile/Diagramme sans nom.png>)\n'
    const sourceFile = path.join(dir, 'page.md')
    const read = localDrawioReader(path.join(dir, 'img'), {markdown: page, sourceFile})!
    assert.equal(read('Diagramme sans nom.png'), '<mxfile/>')
    assert.notEqual(hashDocSource(page, path.join(dir, 'img'), sourceFile), hashContent(page))
  })

  it('sans .drawio : identique à hashContent (locks existants inchangés)', () => {
    assert.equal(hashDocSource(md, dir, src()), hashContent(md))
    assert.equal(hashDocSource(md, undefined, src()), hashContent(md))
  })

  it('un .drawio référencé modifié change l’empreinte', () => {
    fs.writeFileSync(path.join(dir, 'Archi.drawio'), '<mxfile>v1</mxfile>')
    const v1 = hashDocSource(md, dir, src())
    assert.notEqual(v1, hashContent(md))
    fs.writeFileSync(path.join(dir, 'Archi.drawio'), '<mxfile>v2</mxfile>')
    assert.notEqual(hashDocSource(md, dir, src()), v1)
  })

  it('un .drawio non référencé par le markdown est ignoré', () => {
    fs.writeFileSync(path.join(dir, 'Autre.drawio'), '<mxfile/>')
    assert.equal(hashDocSource(md, dir, src()), hashContent(md))
  })

  it('image en HTML (<img src>) aussi prise en compte', () => {
    fs.writeFileSync(path.join(dir, 'Archi.drawio'), '<mxfile/>')
    const html = '<p><img src="img/Archi.png" width="200"></p>\n'
    assert.notEqual(hashDocSource(html, dir, src()), hashContent(html))
  })

  it('docSourceMarks : empreinte de la doc + empreinte de chaque .drawio référencé', () => {
    fs.writeFileSync(path.join(dir, 'Archi.drawio'), '<mxfile/>')
    assert.deepEqual(docSourceMarks(md, dir, src()), {
      sourceHash: hashDocSource(md, dir, src()),
      drawioHashes: {'Archi.drawio': hashContent('<mxfile/>')},
      mediaHashes: undefined,
    })
  })

  it('docSourceMarks sans diagramme : drawioHashes présent mais undefined (écrase l’ancienne valeur au spread)', () => {
    const marks = docSourceMarks(md, dir, src())
    assert.equal(marks.sourceHash, hashContent(md))
    assert.ok('drawioHashes' in marks)
    assert.equal(marks.drawioHashes, undefined)
  })
})
