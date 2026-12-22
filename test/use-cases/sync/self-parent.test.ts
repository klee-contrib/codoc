import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {ConfluencePage} from '../../../src/clients/confluence/clients/pages-client.js'
import {ConfluenceClient} from '../../../src/clients/confluence/confluence-client.js'
import {DocTarget} from '../../../src/use-cases/shared/list-documents.js'
import {adoptSelfParent, PublishInput} from '../../../src/use-cases/publish/publish.js'
import {publishPage, selfParentCandidate, SyncCtx} from '../../../src/use-cases/sync/sync-actions.js'

const env = {key: 'da', baseUrl: 'https://wiki.example.com', spaceKey: 'DOC', jira: {}} as DocTarget['env']
const mk = (ref: string, text: string) => `<ac:inline-comment-marker ac:ref="${ref}">${text}</ac:inline-comment-marker>`

// Espace fictif : 1 (accueil) > 10 "Guide" (page publiée) ; 20 "Docs" (vraie parente, sans enfant).
const remote: Record<string, ConfluencePage> = {
  '1': {id: '1', title: 'Accueil', storageXml: '', hasImages: false},
  '10': {
    id: '10',
    title: '[X] Guide',
    parentId: '1',
    storageXml: `<p>Un ${mk('c1', 'texte')} commenté</p><p>${mk('c2', 'supprimé')}</p>`,
    hasImages: false,
  },
  '20': {id: '20', title: 'Docs', parentId: '1', storageXml: '', hasImages: false},
}

function fakeClient() {
  const calls: {created: unknown[][]; updated: unknown[][]} = {created: [], updated: []}
  const notFound = () => Object.assign(new Error('404'), {response: {status: 404}})
  const client = {
    configuration: {baseUrl: env.baseUrl, spaceKey: env.spaceKey},
    pages: {
      fetchPage: async (id: string) => {
        if (!remote[id]) throw notFound()
        return remote[id]
      },
      fetchChildren: async () => [],
      findByTitle: async () => undefined,
      create: async (...args: unknown[]) => {
        calls.created.push(args)
        return {id: '99'}
      },
      update: async (...args: unknown[]) => {
        calls.updated.push(args)
        return {id: String(args[0])}
      },
      setAppearance: async () => {},
      getVersionNumber: async () => 2,
    },
    folders: {children: async () => []},
    attachments: {},
  } as unknown as ConfluenceClient
  return {client, calls}
}

const target: DocTarget = {
  sourceFile: 'doc/guide.md',
  markdown: '# Guide\n\nUn texte commenté\n',
  id: 'x',
  title: '[X] Guide',
  titlePrefix: '[X] ',
  maintainedIn: 'code',
  env,
}

describe('selfParentCandidate', () => {
  it('reconnaît la page publiée donnée comme parente (même titre, préfixe compris) et garde son parent', async () => {
    const {client} = fakeClient()
    const found = await selfParentCandidate(client, target, '10')
    assert.equal(found?.id, '10')
    assert.equal(found?.parentId, '1')
    assert.match(found!.decision.label, /Adoption de la page "\[X\] Guide"/)
  })

  it('ignore une vraie page parente (titre différent) ou introuvable', async () => {
    const {client} = fakeClient()
    assert.equal(await selfParentCandidate(client, target, '20'), undefined)
    assert.equal(await selfParentCandidate(client, target, '404'), undefined)
  })
})

describe('adoptSelfParent (publish --parent-page)', () => {
  const setup = (parentPageId: string, answer = true) => {
    const {client} = fakeClient()
    const asked: string[] = []
    const ctx = {
      registry: {connect: async () => client},
      confirm: async (d: {label: string}) => (asked.push(d.label), answer),
    } as unknown as SyncCtx
    const t = {...target, parentPageId}
    const input = {
      env,
      isDir: false,
      parentPageId,
      entry: {parentPageId},
      syntheticDoc: {confluence: {parentPageId}},
    } as unknown as PublishInput
    return {ctx, input, t, asked}
  }

  it('page cible donnée en parente : son id, et son parent actuel partout (cible, entrée, yaml)', async () => {
    const {ctx, input, t, asked} = setup('10')
    assert.equal(await adoptSelfParent(ctx, input, [t]), '10')
    assert.equal(asked.length, 1)
    assert.deepEqual(
      [input.parentPageId, input.entry.parentPageId, input.syntheticDoc.confluence.parentPageId, t.parentPageId],
      ['1', '1', '1', '1'],
    )
  })

  it('refus de la confirmation ou vraie parente : rien ne change', async () => {
    for (const [pid, answer] of [['10', false], ['20', true]] as const) {
      const {ctx, input, t} = setup(pid, answer)
      assert.equal(await adoptSelfParent(ctx, input, [t]), undefined)
      assert.deepEqual([input.parentPageId, input.syntheticDoc.confluence.parentPageId, t.parentPageId], [pid, pid, pid])
    }
  })
})

describe('publishPage', () => {
  it('parente = page cible : mise à jour en place sous son parent, commentaires inline conservés', async () => {
    const {client, calls} = fakeClient()
    const self = (await selfParentCandidate(client, target, '10'))!
    const xml = '<p>Un texte commenté</p><p>nouveau</p>'
    const confirm = async () => true
    const published = await publishPage(confirm, client, target, xml, [], Number(self.parentId), self.id)
    assert.equal(published.id, '10')
    assert.equal(calls.created.length, 0)
    const [id, title, body, parentId] = calls.updated[0]
    assert.deepEqual([id, title, parentId], ['10', '[X] Guide', 1])
    assert.equal(body, `<p>Un ${mk('c1', 'texte')} commenté</p><p>nouveau</p>`)
  })

  it('vraie parente : comportement inchangé (création sous la parente)', async () => {
    const {client, calls} = fakeClient()
    const published = await publishPage(async () => true, client, target, '<p>x</p>', [], 20, undefined)
    assert.equal(published.id, '99')
    assert.equal(calls.updated.length, 0)
    assert.deepEqual(calls.created[0], ['[X] Guide', '<p>x</p>', 20])
  })
})
