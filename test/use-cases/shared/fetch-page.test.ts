import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {ConfluenceClient} from '../../../src/clients/confluence/confluence-client.js'
import {fetchPageOrUndefined, PageCache, peekPage, takePage} from '../../../src/use-cases/shared/fetch-page.js'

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

// Client factice : compte les lectures complètes, version courante modifiable.
function fakeClient(state: {version: number; fetches: number}) {
  return {
    pages: {
      fetchPage: async (id: string) => {
        state.fetches++
        return {id, title: 'T', storageXml: '', version: state.version}
      },
      getVersionNumber: async () => state.version,
    },
  } as unknown as ConfluenceClient
}

describe('peekPage / takePage', () => {
  it('les pré-passes et l’application lisent la page une seule fois', async () => {
    const state = {version: 3, fetches: 0}
    const client = fakeClient(state)
    const cache: PageCache = new Map()
    await peekPage(cache, client, 'dev', '1')
    await peekPage(cache, client, 'dev', '1')
    const page = await takePage(cache, client, 'dev', '1')
    assert.equal(page?.version, 3)
    assert.equal(state.fetches, 1)
    assert.equal(cache.size, 0)
  })

  it('page modifiée depuis la pré-passe → relue à l’application', async () => {
    const state = {version: 3, fetches: 0}
    const client = fakeClient(state)
    const cache: PageCache = new Map()
    await peekPage(cache, client, 'dev', '1')
    state.version = 4
    assert.equal((await takePage(cache, client, 'dev', '1'))?.version, 4)
    assert.equal(state.fetches, 2)
  })

  it('cache par environnement, et sans cache (non interactif) → lecture directe', async () => {
    const state = {version: 1, fetches: 0}
    const client = fakeClient(state)
    const cache: PageCache = new Map()
    await peekPage(cache, client, 'dev', '1')
    await peekPage(cache, client, 'prod', '1')
    await takePage(undefined, client, 'dev', '1')
    assert.equal(state.fetches, 3)
  })
})
