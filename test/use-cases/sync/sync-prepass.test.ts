import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {syncDecisions} from '../../../src/config/codoc-inputs.js'
import {memoizeConfirm} from '../../../src/use-cases/sync/sync-prepass.js'

describe('memoizeConfirm', () => {
  it('pose une même question une seule fois et rejoue la réponse', async () => {
    const asked: string[] = []
    const confirm = memoizeConfirm(async (d) => {
      asked.push(d.label)
      return d.label.includes('"A"')
    })
    assert.equal(await confirm(syncDecisions.adoptPage('A', 'u1')), true)
    assert.equal(await confirm(syncDecisions.adoptPage('A', 'u1')), true)
    assert.equal(await confirm(syncDecisions.adoptPage('B', 'u2')), false)
    assert.equal(await confirm(syncDecisions.adoptPage('A', 'u3')), true)
    assert.equal(asked.length, 3)
  })
})
