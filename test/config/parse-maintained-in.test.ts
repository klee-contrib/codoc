import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {parseMaintainedIn} from '../../src/config/codoc-config.js'
import {hashContent} from '../../src/services/lock/lock-file.js'

describe('parseMaintainedIn', () => {
  it('absent ou vide → both', () => {
    assert.strictEqual(parseMaintainedIn(undefined), 'both')
    assert.strictEqual(parseMaintainedIn('  '), 'both')
    assert.strictEqual(parseMaintainedIn('Both'), 'both')
  })

  it('valeur inconnue → erreur explicite (jamais prise pour both)', () => {
    assert.throws(() => parseMaintainedIn('cod'), /maintainedIn invalide : « cod »/)
  })

  it('code / confluence, insensible à la casse', () => {
    assert.strictEqual(parseMaintainedIn(' Code '), 'code')
    assert.strictEqual(parseMaintainedIn('CONFLUENCE'), 'confluence')
  })
})

describe('hashContent', () => {
  it('ignore la différence CRLF / LF', () => {
    assert.strictEqual(hashContent('a\r\nb\r\n'), hashContent('a\nb\n'))
    assert.notStrictEqual(hashContent('a\nb\n'), hashContent('a\nc\n'))
    assert.match(hashContent('x'), /^[0-9a-f]{16}$/)
  })
})
