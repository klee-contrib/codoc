import assert from 'node:assert/strict'
import {mkdirSync, mkdtempSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {describe, it} from 'node:test'

import {attachmentNameCollisions, localFilesByName} from '../../../src/use-cases/sync/attachment-upload.js'

describe('localFilesByName', () => {
  it('résout les images référencées relativement au .md (chemins encodés compris), sans URL ni .md', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'codoc-att-'))
    mkdirSync(path.join(root, 'img/a b'), {recursive: true})
    writeFileSync(path.join(root, 'img/a b/x.png'), '')
    writeFileSync(path.join(root, 'img/a b/y.png'), '')
    const sourceFile = path.join(root, 'doc/f/p.md')
    const md = [
      '<img src="../../img/a b/x.png" width="400">',
      '![y](../../img/a%20b/y.png)',
      '![z](https://ex.test/z.png) [p](autre.md) <img src="../../img/absente.png">',
    ].join('\n')

    assert.deepStrictEqual(
      localFilesByName(md, sourceFile),
      new Map([
        ['x.png', path.join(root, 'img/a b/x.png')],
        ['y.png', path.join(root, 'img/a b/y.png')],
      ]),
    )
  })
})

describe('attachmentNameCollisions', () => {
  it('signale deux fichiers distincts de même nom (pièces jointes à plat sur Confluence)', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'codoc-att-'))
    for (const d of ['a', 'b']) {
      mkdirSync(path.join(root, d), {recursive: true})
      writeFileSync(path.join(root, d, 'x.png'), d)
    }
    writeFileSync(path.join(root, 'y.png'), '')
    const sourceFile = path.join(root, 'p.md')
    const md = '![](a/x.png) ![](b/x.png) ![](a/x.png) ![](y.png)'
    assert.deepStrictEqual(attachmentNameCollisions(md, sourceFile), [
      ['x.png', [path.join(root, 'a/x.png'), path.join(root, 'b/x.png')]],
    ])
    assert.equal(localFilesByName(md, sourceFile).get('x.png'), path.join(root, 'a/x.png'), 'le premier référencé')
  })
})
