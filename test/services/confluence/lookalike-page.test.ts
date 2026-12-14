import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {findLookalikePage, normalizeTitle} from '../../../src/services/confluence/lookalike-page.js'

type Child = {id: string; title: string}

// Client minimal : enfants d'une page (API v1) ou, à défaut, d'un dossier (API v2).
function fakeClient(pages: Record<string, Child[]>, folders: Record<string, Array<Child & {type: string}>> = {}) {
  return {
    pages: {
      fetchChildren: async (id: string) => {
        if (!(id in pages)) throw new Error('404')
        return pages[id]
      },
    },
    folders: {
      children: async (id: string) => {
        if (!(id in folders)) throw new Error('404')
        return folders[id]
      },
    },
  } as any
}

describe('normalizeTitle', () => {
  it('ignore préfixe, espaces (insécables compris), casse et apostrophes', () => {
    assert.equal(normalizeTitle('[X]Mon  titre', '[X] '), 'mon titre')
    assert.equal(normalizeTitle('[X] Mon Titre', '[X] '), 'mon titre')
    assert.equal(normalizeTitle('L’API', ''), "l'api")
    assert.equal(normalizeTitle('Mon titre', '[X] '), 'mon titre')
  })
})

describe('findLookalikePage', () => {
  it('retrouve la page au titre proche sous le parent', async () => {
    const client = fakeClient({'10': [{id: '1', title: 'Autre'}, {id: '2', title: '[X] Guide  API'}]})
    assert.deepEqual(await findLookalikePage(client, '[X]Guide API', '10', '[X]'), {id: '2', title: '[X] Guide  API'})
  })

  it('préfère le titre exact', async () => {
    const client = fakeClient({'10': [{id: '1', title: 'guide'}, {id: '2', title: 'Guide'}]})
    assert.equal((await findLookalikePage(client, 'Guide', '10'))?.id, '2')
  })

  it('cherche aussi sous un dossier, pages seulement', async () => {
    const client = fakeClient(
      {},
      {
        f1: [
          {id: '3', title: 'Guide', type: 'folder'},
          {id: '4', title: 'guide', type: 'page'},
        ],
      },
    )
    assert.equal((await findLookalikePage(client, 'Guide', 'f1'))?.id, '4')
  })

  it('rien de proche → undefined', async () => {
    const client = fakeClient({'10': [{id: '1', title: 'Guide v2'}]})
    assert.equal(await findLookalikePage(client, 'Guide', '10'), undefined)
  })
})
