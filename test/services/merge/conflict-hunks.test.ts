import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {
  hunkResult,
  type MergeSegment,
  parseConflicts,
  serializeConflicts,
  sideText,
} from '../../../src/services/merge/conflict-hunks.js'
import {threeWayMerge} from '../../../src/services/merge/three-way.js'

const conflict = (segments: MergeSegment[]) =>
  segments.filter((s): s is Extract<MergeSegment, {kind: 'conflict'}> => s.kind === 'conflict')

describe('parseConflicts', () => {
  it('découpe parties communes et conflits diff3', () => {
    const text = 'a\n<<<<<<< local\nb\n||||||| base\nx\n=======\nc\n>>>>>>> confluence\nd\n'
    assert.deepStrictEqual(parseConflicts(text), [
      {kind: 'common', text: 'a\n'},
      {kind: 'conflict', local: 'b\n', base: 'x\n', remote: 'c\n'},
      {kind: 'common', text: 'd\n'},
    ])
  })

  it('relit sans perte le texte non résolu (CRLF rendu en LF)', async () => {
    const {text} = await threeWayMerge('# T\n\nlocal\n\nfin\n', '# T\n\nbase\n\nfin\n', '# T\n\nconfluence\n\nfin\n')
    assert.strictEqual(serializeConflicts(parseConflicts(text)), text)
    assert.strictEqual(serializeConflicts(parseConflicts(text.replace(/\n/g, '\r\n'))), text)
  })

  it('laisse en texte commun un conflit mal fermé ou des marqueurs étrangers', () => {
    const text = '<<<<<<< HEAD\na\n=======\nb\n>>>>>>> autre\n<<<<<<< local\nc\n'
    assert.deepStrictEqual(parseConflicts(text), [{kind: 'common', text}])
  })

  it('garde un conflit vide d’un côté', () => {
    const [c] = conflict(parseConflicts('<<<<<<< local\n=======\nb\n>>>>>>> confluence'))
    assert.deepStrictEqual(c, {kind: 'conflict', local: '', remote: 'b\n'})
  })
})

describe('serializeConflicts / sideText', () => {
  const text = 'a\n<<<<<<< local\nb\n=======\nc\n>>>>>>> confluence\nd\n<<<<<<< local\ne\n=======\nf\n>>>>>>> confluence\n'

  it('remplace les conflits résolus et garde les autres', () => {
    const segments = parseConflicts(text)
    const [first, second] = conflict(segments)
    first.choice = 'both'
    assert.strictEqual(hunkResult(second), undefined)
    assert.strictEqual(serializeConflicts(segments), 'a\nb\nc\nd\n<<<<<<< local\ne\n=======\nf\n>>>>>>> confluence\n')
    second.choice = 'custom'
    second.custom = 'g\n'
    assert.strictEqual(serializeConflicts(segments), 'a\nb\nc\nd\ng\n')
  })

  it('reconstitue chaque version', () => {
    const segments = parseConflicts(text)
    assert.strictEqual(sideText(segments, 'local'), 'a\nb\nd\ne\n')
    assert.strictEqual(sideText(segments, 'remote'), 'a\nc\nd\nf\n')
  })
})
