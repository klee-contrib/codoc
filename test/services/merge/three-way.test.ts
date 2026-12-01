import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {parseMergeTool} from '../../../src/services/merge/merge-tool.js'
import {hasConflictMarkers, threeWayMerge} from '../../../src/services/merge/three-way.js'

describe('threeWayMerge', () => {
  it('fusionne sans conflit des modifs sur des lignes distinctes', async () => {
    const res = await threeWayMerge('a\nb\nc\nD\ne\n', 'a\nb\nc\nd\ne\n', 'A\nb\nc\nd\ne\n')
    assert.deepStrictEqual(res, {text: 'A\nb\nc\nD\ne\n', conflicts: 0})
  })

  it('normalise les CRLF', async () => {
    const res = await threeWayMerge('A\r\nb\r\nc\r\nd\r\n', 'a\nb\nc\nd\n', 'a\r\nb\r\nc\r\nD\r\n')
    assert.deepStrictEqual(res, {text: 'A\nb\nc\nD\n', conflicts: 0})
  })

  it('signale un conflit avec marqueurs diff3', async () => {
    const res = await threeWayMerge('a\nX\nc\n', 'a\nb\nc\n', 'a\nY\nc\n')
    assert.strictEqual(res.conflicts, 1)
    assert.match(res.text, /^<{7} local$/m)
    assert.match(res.text, /^\|{7} base$/m)
    assert.match(res.text, /^>{7} confluence$/m)
    assert.ok(hasConflictMarkers(res.text))
  })
})

describe('hasConflictMarkers', () => {
  it('détecte les marqueurs', () => {
    assert.ok(hasConflictMarkers('<<<<<<< local\na\n=======\nb\n>>>>>>> confluence\n'))
  })

  it('ignore un souligné setext ou du texte ordinaire', () => {
    assert.ok(!hasConflictMarkers('Titre\n=======\ntexte <<<<<<<< x\n'))
  })
})

describe('parseMergeTool', () => {
  it('reconnaît les outils connus', () => {
    assert.deepStrictEqual(parseMergeTool('VSCode'), {kind: 'vscode'})
    assert.deepStrictEqual(parseMergeTool('intellij'), {kind: 'idea'})
    assert.deepStrictEqual(parseMergeTool('none'), {kind: 'none'})
  })

  it('vide → undefined (auto-détection)', () => {
    assert.strictEqual(parseMergeTool(undefined), undefined)
    assert.strictEqual(parseMergeTool('  '), undefined)
  })

  it('autre valeur → commande perso', () => {
    assert.deepStrictEqual(parseMergeTool('meld $LOCAL $BASE $REMOTE -o $MERGED'), {
      kind: 'custom',
      command: 'meld $LOCAL $BASE $REMOTE -o $MERGED',
    })
  })
})
