import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {firstHeading, parseMergeList} from '../../../src/services/merge/merge-list.js'

describe('merge-list', () => {
  it('prend le premier titre de niveau 1', () => {
    assert.equal(firstHeading('Intro\n\n## Sous-titre\n\n# Guide d’installation ##\n\n# Autre\n'), 'Guide d’installation')
    assert.equal(firstHeading('## Pas de H1\n'), undefined)
  })

  it('lit une liste et ignore les entrées incomplètes', () => {
    const text = JSON.stringify({
      docs: [{doc: 'docs/a.md', merge: 'docs/a/a.merge.md', conflicts: 2, title: 'A'}, {doc: 'docs/b.md'}],
    })
    assert.deepEqual(parseMergeList(text), {docs: [{doc: 'docs/a.md', merge: 'docs/a/a.merge.md', conflicts: 2, title: 'A'}]})
  })

  it("rejette ce qui n'est pas une liste", () => {
    assert.equal(parseMergeList(''), undefined)
    assert.equal(parseMergeList('{"docs": 3}'), undefined)
  })
})
