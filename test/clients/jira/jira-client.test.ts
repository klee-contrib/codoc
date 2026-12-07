import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {JIRA_STANDARD_FIELDS, JiraHttp, JiraIssuesClient} from '../../../src/clients/jira/jira-client.js'
import type {JiraIssue} from '../../../src/clients/jira/jira-types.js'

type Call = {path: string; opts?: any}

function kyResponse(value: unknown): any {
  const p: any = Promise.resolve(value)
  p.json = async () => value
  p.arrayBuffer = async () => value
  return p
}

function fakeHttp(respond: (path: string, opts: any, callIndex: number) => unknown): {http: JiraHttp; calls: Call[]} {
  const calls: Call[] = []
  const counts = new Map<string, number>()
  const http = {
    get: (path: string, opts?: any) => {
      calls.push({path, opts})
      const i = counts.get(path) ?? 0
      counts.set(path, i + 1)
      return kyResponse(respond(path, opts, i))
    },
  } as unknown as JiraHttp
  return {http, calls}
}

const issue = (key: string, fields: JiraIssue['fields'] = {}): JiraIssue => ({id: key, key, fields})

async function collect<T>(it: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = []
  for await (const x of it) out.push(x)
  return out
}

describe('JiraIssuesClient.searchIssues', () => {
  it('suit nextPageToken page après page et transmet jql et champs', async () => {
    const {http, calls} = fakeHttp((_p, _o, i) =>
      i === 0 ? {issues: [issue('A-1'), issue('A-2')], nextPageToken: 'tok'} : {issues: [issue('A-3')], isLast: true},
    )
    const client = new JiraIssuesClient(http, 'https://x.atlassian.net')

    const keys = (await collect(client.searchIssues('project = A', ['summary', 'customfield_1']))).map((i) => i.key)

    assert.deepEqual(keys, ['A-1', 'A-2', 'A-3'])
    assert.equal(calls.length, 2)
    assert.equal(calls[0].path, 'search/jql')
    assert.deepEqual(calls[0].opts.searchParams, {jql: 'project = A', fields: 'summary,customfield_1', maxResults: 100})
    assert.equal(calls[1].opts.searchParams.nextPageToken, 'tok')
  })

  it("s'arrête sur isLast même si un jeton est renvoyé", async () => {
    const {http, calls} = fakeHttp(() => ({issues: [issue('A-1')], nextPageToken: 'tok', isLast: true}))
    const client = new JiraIssuesClient(http, 'https://x.atlassian.net')
    await collect(client.searchIssues('x'))
    assert.equal(calls.length, 1)
    assert.equal(calls[0].opts.searchParams.fields, JIRA_STANDARD_FIELDS.join(','))
  })
})

describe('JiraIssuesClient.getAllComments', () => {
  const comment = (id: string) => ({id, created: '2026-01-01T00:00:00.000+0000'})

  it('réutilise les commentaires de la recherche quand ils sont complets', async () => {
    const {http, calls} = fakeHttp(() => assert.fail('aucun appel attendu'))
    const client = new JiraIssuesClient(http, 'https://x.atlassian.net')
    const embedded = {comments: [comment('1')], startAt: 0, maxResults: 20, total: 1}
    assert.deepEqual(await client.getAllComments(issue('A-1', {comment: embedded})), [comment('1')])
    assert.equal(calls.length, 0)
  })

  it('pagine sur issue/<clé>/comment quand la recherche est tronquée', async () => {
    const {http, calls} = fakeHttp((_p, _o, i) =>
      i === 0
        ? {comments: [comment('1'), comment('2')], startAt: 0, maxResults: 2, total: 3}
        : {comments: [comment('3')], startAt: 2, maxResults: 2, total: 3},
    )
    const client = new JiraIssuesClient(http, 'https://x.atlassian.net')
    const embedded = {comments: [comment('1')], startAt: 0, maxResults: 1, total: 3}

    const ids = (await client.getAllComments(issue('A-1', {comment: embedded}))).map((c) => c.id)

    assert.deepEqual(ids, ['1', '2', '3'])
    assert.equal(calls[0].path, 'issue/A-1/comment')
    assert.equal(calls[1].opts.searchParams.startAt, 2)
  })
})

describe('JiraIssuesClient : champs, pièces jointes, URL', () => {
  it('trouve le champ sprint par son type et ne demande les champs qu\'une fois', async () => {
    const {http, calls} = fakeHttp(() => [
      {id: 'summary', name: 'Résumé', custom: false},
      {id: 'customfield_10020', name: 'Sprint', custom: true, schema: {custom: 'com.pyxis.greenhopper.jira:gh-sprint'}},
    ])
    const client = new JiraIssuesClient(http, 'https://x.atlassian.net')
    assert.equal(await client.findSprintFieldId(), 'customfield_10020')
    await client.listFields()
    assert.equal(calls.length, 1)
  })

  it('télécharge une pièce jointe par son id', async () => {
    const {http, calls} = fakeHttp(() => new Uint8Array([1, 2, 3]).buffer)
    const client = new JiraIssuesClient(http, 'https://x.atlassian.net')
    assert.deepEqual([...(await client.downloadAttachment('10001'))], [1, 2, 3])
    assert.equal(calls[0].path, 'attachment/content/10001')
  })

  it('construit l\'URL de consultation', () => {
    const client = new JiraIssuesClient(fakeHttp(() => undefined).http, 'https://x.atlassian.net')
    assert.equal(client.browseUrl('DEP-918'), 'https://x.atlassian.net/browse/DEP-918')
  })
})
