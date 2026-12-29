import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {ConfluencePagesClient} from '../../../../src/clients/confluence/clients/pages-client.js'
import type {ConfluenceHttp} from '../../../../src/clients/confluence/confluence-client.js'
import type {ConfluenceConfig} from '../../../../src/types/codoc-types.js'

type Call = {method: string; path: string; opts?: any}

function kyResponse(value: unknown): any {
  const p: any = Promise.resolve(value)
  p.json = async () => value
  p.text = async () => (typeof value === 'string' ? value : JSON.stringify(value))
  p.arrayBuffer = async () => value
  return p
}

function fakeHttp(handlers: {
  get?: (path: string, opts: any, callIndex: number) => unknown
  post?: (path: string, opts: any) => unknown
  put?: (path: string, opts: any) => unknown
}): {http: ConfluenceHttp; calls: Call[]} {
  const calls: Call[] = []
  const getCallCounts = new Map<string, number>()

  const v1 = {
    get: (path: string, opts?: any) => {
      calls.push({method: 'GET', path, opts})
      const i = getCallCounts.get(path) ?? 0
      getCallCounts.set(path, i + 1)
      return kyResponse(handlers.get?.(path, opts, i))
    },
    post: (path: string, opts?: any) => {
      calls.push({method: 'POST', path, opts})
      return kyResponse(handlers.post?.(path, opts))
    },
    put: (path: string, opts?: any) => {
      calls.push({method: 'PUT', path, opts})
      return kyResponse(handlers.put?.(path, opts))
    },
    delete: (path: string) => {
      calls.push({method: 'DELETE', path})
      return kyResponse(undefined)
    },
  }

  return {http: {baseUrl: 'https://example.atlassian.net', v1, v2: v1} as unknown as ConfluenceHttp, calls}
}

const config: ConfluenceConfig = {
  key: 'default',
  baseUrl: 'https://example.atlassian.net',
  username: 'u',
  apiToken: 't',
  spaceKey: 'DA',
  jira: {},
}

describe('ConfluencePagesClient.fetchChildren', () => {
  it('suit la pagination par curseur (_links.next) jusqu’à la dernière tranche', async () => {
    const page1 = Array.from({length: 250}, (_, i) => ({id: String(i), title: `Page ${i}`, type: 'page'}))
    const page2 = [{id: '250', title: 'Page 250', type: 'page'}, {id: '251', title: 'Page 251', type: 'page'}]

    const {http, calls} = fakeHttp({
      get: (_path, _opts, callIndex) =>
        callIndex === 0
          ? {results: page1, _links: {next: '/wiki/api/v2/pages/123/direct-children?cursor=abc&limit=250'}}
          : {results: page2, _links: {}},
    })
    const client = new ConfluencePagesClient(http, config)

    const result = await client.fetchChildren('123')

    assert.strictEqual(result.length, 252)
    assert.deepEqual(result[0], {id: '0', title: 'Page 0'})
    assert.deepEqual(result[251], {id: '251', title: 'Page 251'})

    const getCalls = calls.filter((c) => c.method === 'GET')
    assert.deepEqual(
      getCalls.map((c) => [c.path, c.opts.searchParams.cursor]),
      [
        ['pages/123/direct-children', undefined],
        ['pages/123/direct-children', 'abc'],
      ],
    )
  })

  it("s'arrête dès le premier batch incomplet (pas d'appel superflu)", async () => {
    const {http, calls} = fakeHttp({get: () => ({results: [{id: '1', title: 'Unique', type: 'page'}]})})
    const client = new ConfluencePagesClient(http, config)

    const result = await client.fetchChildren('123')

    assert.strictEqual(result.length, 1)
    assert.strictEqual(calls.filter((c) => c.method === 'GET').length, 1)
  })

  it('ne garde que les pages (direct-children renvoie aussi les dossiers et tableaux blancs)', async () => {
    const {http} = fakeHttp({
      get: () => ({
        results: [
          {id: '1', title: 'Page', type: 'page'},
          {id: '2', title: 'Dossier', type: 'folder'},
          {id: '3', title: 'Tableau blanc', type: 'whiteboard'},
        ],
      }),
    })

    assert.deepEqual(await new ConfluencePagesClient(http, config).fetchChildren('123'), [{id: '1', title: 'Page'}])
  })
})

describe('ConfluencePagesClient.findByTitle', () => {
  it("essaie les variantes d'apostrophe dans l'ordre et s'arrête à la première trouvée", async () => {
    const {http, calls} = fakeHttp({
      get: (path, opts) => {
        if (path === "spaces") return {results: [{id: "7"}]}
        const variant = opts.searchParams.title as string
        return {results: variant.includes('’') ? [{id: '42', title: variant}] : []}
      },
    })
    const client = new ConfluencePagesClient(http, config)

    const result = await client.findByTitle("Guide de l'utilisateur")

    assert.deepEqual(result, {id: '42', title: "Guide de l’utilisateur"})
    assert.deepEqual(
      calls.map((c) => c.path),
      ["spaces", "pages", "pages"],
    )
    assert.strictEqual(calls[1].opts.searchParams["space-id"], "7")
  })

  it("retourne undefined sans chercher de page si l'espace est introuvable", async () => {
    const {http, calls} = fakeHttp({get: () => ({results: []})})
    const client = new ConfluencePagesClient(http, config)

    assert.strictEqual(await client.findByTitle("Titre", "XX"), undefined)
    assert.deepEqual(
      calls.map((c) => c.path),
      ["spaces"],
    )
  })

  it('retourne undefined si aucune variante ne matche', async () => {
    const {http} = fakeHttp({get: () => ({results: []})})
    const client = new ConfluencePagesClient(http, config)

    assert.strictEqual(await client.findByTitle('Introuvable'), undefined)
  })
})

describe('ConfluencePagesClient.exists / testConnection', () => {
  it('exists renvoie true si la requête réussit', async () => {
    const {http} = fakeHttp({get: () => ({id: '1'})})
    const client = new ConfluencePagesClient(http, config)
    assert.strictEqual(await client.exists('1'), true)
  })

  it("exists renvoie false sur n'importe quelle erreur (404, réseau, auth...) - comportement actuel documenté, pas de distinction de cause", async () => {
    const http: ConfluenceHttp = {
      baseUrl: 'https://x',
      v1: {
        get: () => {
          throw new Error('network down')
        },
      },
      v2: {},
    } as unknown as ConfluenceHttp
    const client = new ConfluencePagesClient(http, config)
    assert.strictEqual(await client.exists('1'), false)
  })
})

describe('ConfluencePagesClient.create', () => {
  it('utilise defaultParentPageId de la config si aucun parentId explicite', async () => {
    const {http, calls} = fakeHttp({get: () => ({results: [{id: '7'}]}), post: () => ({id: 'new-id'})})
    const client = new ConfluencePagesClient(http, {...config, defaultParentPageId: '999'})

    await client.create('Titre', '<p/>')

    const postCall = calls.find((c) => c.method === 'POST')!
    assert.strictEqual(postCall.opts.json.parentId, '999')
    assert.strictEqual(postCall.opts.json.spaceId, '7')
  })

  it('un parentId explicite prend le pas sur defaultParentPageId', async () => {
    const {http, calls} = fakeHttp({get: () => ({results: [{id: '7'}]}), post: () => ({id: 'new-id'})})
    const client = new ConfluencePagesClient(http, {...config, defaultParentPageId: '999'})

    await client.create('Titre', '<p/>', 111)

    const postCall = calls.find((c) => c.method === 'POST')!
    assert.strictEqual(postCall.opts.json.parentId, '111')
  })
})

describe('ConfluencePagesClient.update (versions)', () => {
  it("deux PUT d'affilée : la 2e version part de la 1re écrite même si la relecture est en retard", async () => {
    const sent: number[] = []
    const {http} = fakeHttp({
      get: () => ({id: '1', title: 'T', version: {number: 47}}), // relecture figée (retard Confluence)
      put: (_p, opts) => {
        sent.push(opts.json.version.number)
        return {id: '1', version: {number: opts.json.version.number}}
      },
    })
    const client = new ConfluencePagesClient(http, config)

    await client.update('1', 'T', '<p>a</p>')
    await client.update('1', 'T', '<p>b</p>')

    assert.deepEqual(sent, [48, 49])
    assert.strictEqual(await client.getVersionNumber('1'), 49)
  })

  it('réessaie un PUT refusé en 409 avec la version relue', async () => {
    const sent: number[] = []
    const {http} = fakeHttp({
      get: (_p, _o, i) => ({id: '1', title: 'T', version: {number: i === 0 ? 47 : 48}}),
      put: (_p, opts) => {
        sent.push(opts.json.version.number)
        if (sent.length === 1) throw Object.assign(new Error('409'), {response: {status: 409}})
        return {id: '1', version: {number: opts.json.version.number}}
      },
    })

    await new ConfluencePagesClient(http, config).update('1', 'T', '<p>a</p>')

    assert.deepEqual(sent, [48, 49])
  })

  it("ne réessaie pas les autres erreurs", async () => {
    let puts = 0
    const {http} = fakeHttp({
      get: () => ({id: '1', title: 'T', version: {number: 1}}),
      put: () => {
        puts++
        throw Object.assign(new Error('400'), {response: {status: 400}})
      },
    })

    await assert.rejects(new ConfluencePagesClient(http, config).update('1', 'T', 'x'), /400/)
    assert.strictEqual(puts, 1)
  })
})

describe('ConfluencePagesClient : emoji du titre', () => {
  it('fetchPage le demande et le lit', async () => {
    const {http, calls} = fakeHttp({
      get: (path) =>
        path.startsWith('spaces/')
          ? {key: 'SP'}
          : {
              id: '1',
              title: 'T',
              spaceId: '7',
              version: {number: 3},
              properties: {results: [{key: 'emoji-title-published', value: '1f7e2'}]},
            },
    })
    const page = await new ConfluencePagesClient(http, config).fetchPage('1')
    assert.strictEqual(page.titleEmoji, '1f7e2')
    assert.strictEqual(calls[0].opts.searchParams['include-properties'], true)
  })

  it('setTitleEmoji : crée la propriété absente, met à jour l’autre, ignore celle déjà à jour', async () => {
    const {http, calls} = fakeHttp({
      get: (_path, opts) =>
        opts.searchParams.key === 'emoji-title-published'
          ? {results: [{id: 'p1', value: '1f44d', version: {number: 2}}]}
          : {results: []},
    })
    await new ConfluencePagesClient(http, config).setTitleEmoji('1', '1f7e2')
    const writes = calls.filter((c) => c.method !== 'GET').map((c) => [c.method, c.path, c.opts.json])
    assert.deepEqual(writes, [
      ['PUT', 'pages/1/properties/p1', {key: 'emoji-title-published', value: '1f7e2', version: {number: 3, message: ''}}],
      ['POST', 'pages/1/properties', {key: 'emoji-title-draft', value: '1f7e2'}],
    ])

    const {http: upToDate, calls: none} = fakeHttp({get: () => ({results: [{id: 'p', value: '1f7e2', version: {number: 1}}]})})
    await new ConfluencePagesClient(upToDate, config).setTitleEmoji('1', '1f7e2')
    assert.ok(none.every((c) => c.method === 'GET'))
  })
})
