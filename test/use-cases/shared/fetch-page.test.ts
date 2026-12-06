import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {ConfluenceClient} from '../../../src/clients/confluence/confluence-client.js'
import {fetchPageOrUndefined} from '../../../src/use-cases/shared/fetch-page.js'

const failingWith = (status: number) =>
  ({
    pages: {
      fetchPage: async () => {
        throw Object.assign(new Error(`HTTP ${status}`), {response: {status}})
      },
    },
  }) as unknown as ConfluenceClient

describe('fetchPageOrUndefined', () => {
  it('404 → undefined (page supprimée)', async () => {
    assert.equal(await fetchPageOrUndefined(failingWith(404), '1'), undefined)
  })

  it('autre erreur (droits, 5xx, réseau) → propagée, jamais prise pour une suppression', async () => {
    await assert.rejects(fetchPageOrUndefined(failingWith(403), '1'), /HTTP 403/)
    await assert.rejects(fetchPageOrUndefined(failingWith(503), '1'), /HTTP 503/)
  })
})
