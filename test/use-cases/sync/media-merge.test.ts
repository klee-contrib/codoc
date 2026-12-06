import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {afterEach, beforeEach, describe, it} from 'node:test'

import {hashBinary} from '../../../src/services/lock/lock-file.js'
import {
  applyMediaChoices,
  confluenceName,
  markMediaConflicts,
  mediaFile,
  mediaMergeInputs,
  mediaVersionCheck,
  MediaConflict,
  planMediaMerge,
  stageConflicts,
} from '../../../src/use-cases/sync/media-merge.js'

describe('media-merge', () => {
  let root: string
  let local: string
  let theirs: string
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'codoc-media-merge-'))
    ;[local, theirs] = ['local', 'theirs'].map((d) => {
      fs.mkdirSync(path.join(root, d))
      return path.join(root, d)
    })
  })
  afterEach(() => fs.rmSync(root, {recursive: true, force: true}))

  const put = (dir: string, name: string, content: string) => fs.writeFileSync(path.join(dir, name), content)
  const read = (dir: string, name: string) => fs.readFileSync(path.join(dir, name), 'utf8')
  const h = (s: string) => hashBinary(Buffer.from(s))

  it('nomme la copie Confluence à côté du fichier', () => {
    assert.equal(confluenceName('flux.png'), 'flux.confluence.png')
    assert.equal(confluenceName('LISEZMOI'), 'LISEZMOI.confluence')
  })

  it('répartit chaque média selon le côté qui a changé depuis le lock', () => {
    const names = ['same.png', 'remote.png', 'mine.png', 'both.png']
    for (const n of names) put(local, n, n === 'mine.png' || n === 'both.png' ? 'local' : 'v1')
    for (const n of names) put(theirs, n, n === 'remote.png' || n === 'both.png' ? 'conf' : 'v1')
    put(local, 'absent.png', 'x')
    const map = new Map([...names, 'absent.png'].map((n) => [n, path.join(local, n)]))
    const plan = planMediaMerge(map, theirs, Object.fromEntries(names.map((n) => [n, h('v1')])))
    assert.deepEqual(
      plan.take.map((f) => path.basename(f.local)),
      ['remote.png'],
    )
    assert.deepEqual(plan.keep, ['mine.png'])
    assert.deepEqual(
      plan.conflicts.map((c) => c.ref),
      ['both.png'],
    )
  })

  it('entoure de marqueurs la ligne qui référence le média, renomme dans un conflit existant', () => {
    const c: MediaConflict = {ref: 'flux.png', files: []}
    const text = ['# T', '![Flux](img/flux.png)', '<<<<<<< local', 'a', '=======', '<img src="img/flux.png">', '>>>>>>> confluence'].join('\r\n')
    const res = markMediaConflicts(text, [c, {ref: 'autre.png', files: []}])
    assert.equal(res.added, 1)
    assert.deepEqual(res.marked, [c])
    assert.equal(
      res.text,
      [
        '# T',
        '<<<<<<< local',
        '![Flux](img/flux.png)',
        '=======',
        '![Flux](img/flux.confluence.png)',
        '>>>>>>> confluence',
        '<<<<<<< local',
        'a',
        '=======',
        '<img src="img/flux.confluence.png">',
        '>>>>>>> confluence',
      ].join('\r\n'),
    )
  })

  it("met la ligne d'un média en conflit des deux côtés pour l'éditeur de merge", () => {
    const res = mediaMergeInputs('![](img/flux.png)\nx', '![](img/flux.png)\ny', [{ref: 'flux.png', files: []}])
    assert.deepEqual(res, {base: '![](img/flux.base.png)\nx', theirs: '![](img/flux.confluence.png)\ny'})
  })

  it('ne confond pas un nom qui en contient un autre', () => {
    const res = markMediaConflicts('![](img/monflux.png)', [{ref: 'flux.png', files: []}])
    assert.equal(res.added, 0)
  })

  it('applique le choix : Confluence seule, les deux, local seul', () => {
    const conflicts = ['a.png', 'b.png', 'c.png'].map((n) => {
      put(local, n, 'local')
      put(theirs, n, 'conf')
      return {ref: n, files: [mediaFile(path.join(local, n), path.join(theirs, n))]}
    })
    stageConflicts(conflicts)
    assert.equal(read(local, 'a.confluence.png'), 'conf')
    const resolved = '![](a.confluence.png)\n![](b.png) ![](b.confluence.png)\n![](c.png)'
    const res = applyMediaChoices(resolved, conflicts)
    assert.equal(res.text, '![](a.png)\n![](b.png) ![](b.confluence.png)\n![](c.png)')
    assert.deepEqual(res.taken, ['a.png'])
    assert.equal(read(local, 'a.png'), 'conf')
    assert.ok(!fs.existsSync(path.join(local, 'a.confluence.png')))
    assert.equal(read(local, 'b.confluence.png'), 'conf')
    assert.equal(read(local, 'c.png'), 'local')
    assert.ok(!fs.existsSync(path.join(local, 'c.confluence.png')))
  })
})

describe('mediaVersionCheck', () => {
  const attachments = new Map([
    ['a.png', 'a.png'],
    ['b.png', 'b.png'],
    ['c.png', 'c.png'],
  ])

  it('ne retélécharge que les pièces jointes dont la version a bougé', () => {
    const remote = new Map([
      ['a.png', 2],
      ['b.png', 5],
    ])
    assert.deepStrictEqual(mediaVersionCheck(['a.png', 'b.png', 'c.png'], attachments, remote, {'a.png': 2, 'b.png': 4}), {
      stale: ['b.png', 'c.png'],
      versions: {'a.png': 2, 'b.png': 5},
    })
  })

  it('lock sans versions ou liste illisible : tout est retéléchargé', () => {
    const remote = new Map([['a.png', 1]])
    assert.deepStrictEqual(mediaVersionCheck(['a.png'], attachments, remote, undefined), {stale: ['a.png'], versions: {'a.png': 1}})
    assert.deepStrictEqual(mediaVersionCheck(['a.png'], attachments, undefined, {'a.png': 1}), {stale: ['a.png'], versions: undefined})
  })
})
