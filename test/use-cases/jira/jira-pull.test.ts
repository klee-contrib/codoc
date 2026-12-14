import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {afterEach, beforeEach, describe, it} from 'node:test'

import type {JiraIssue} from '../../../src/clients/jira/jira-types.js'
import type {ImageCompressor} from '../../../src/services/jira/attachment-media.js'
import type {JiraIssueState} from '../../../src/services/lock/lock-file.js'
import type {JiraConfig} from '../../../src/types/codoc-types.js'
import {
  issueSourceFile,
  JiraPullClient,
  JiraPullDeps,
  pullJiraIssues,
  safeFileName,
} from '../../../src/use-cases/jira/jira-pull.js'

const BASE = 'https://x.atlassian.net'

function makeIssue(key: string, updated: string, extra: JiraIssue['fields'] = {}): JiraIssue {
  return {id: key, key, fields: {summary: `Ticket ${key}`, updated, project: {key: key.split('-')[0]}, ...extra}}
}

/** Faux Jira : `issues` est l'état courant du site, modifiable entre deux imports. */
function fakeJira(issues: JiraIssue[]) {
  const downloads: string[] = []
  const fullFetches: string[] = []
  const client: JiraPullClient = {
    baseUrl: BASE,
    browseUrl: (key) => `${BASE}/browse/${key}`,
    async *searchIssues(jql, fields) {
      const m = /^key in \((.*)\)$/.exec(jql)
      if (m) {
        fullFetches.push(...m[1].split(','))
        yield* issues.filter((i) => m[1].split(',').includes(i.key))
        return
      }
      assert.deepEqual(fields, ['updated'])
      yield* issues.map((i) => ({id: i.id, key: i.key, fields: {updated: i.fields.updated}}))
    },
    getAllComments: async (i) => i.fields.comment?.comments ?? [],
    getRemoteLinks: async () => [],
    findSprintFieldId: async () => undefined,
    async downloadAttachment(id) {
      downloads.push(id)
      return new TextEncoder().encode(`contenu ${id}`)
    },
  } as JiraPullClient
  return {client, downloads, fullFetches, issues}
}

describe('pullJiraIssues', () => {
  let root: string
  let lock: Record<string, JiraIssueState>
  let saves: number
  const config: JiraConfig = {
    baseUrl: BASE,
    username: 'u',
    apiToken: 't',
    fields: {},
    issues: [{codocId: 'lot', jql: 'project = DEP', path: 'doc/jira', attachments: true, maxAttachmentBytes: 100}],
  }

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'codoc-jira-'))
    lock = {}
    saves = 0
  })
  afterEach(() => fs.rmSync(root, {recursive: true, force: true}))

  const deps = (client: JiraPullClient, answer = true, conf = config): JiraPullDeps => ({
    config: conf,
    client,
    root,
    lock,
    save: () => saves++,
    confirm: async () => answer,
  })
  const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n')
  const exists = (rel: string) => fs.existsSync(path.join(root, rel))

  const attachments = [
    {id: '11', filename: 'capture.png', size: 10, content: `${BASE}/att/11`},
    {id: '12', filename: 'capture.png', size: 10, content: `${BASE}/att/12`},
    {id: '13', filename: 'gros.zip', size: 1000, content: `${BASE}/att/13`},
  ]
  const description = {
    type: 'doc',
    content: [
      {type: 'paragraph', content: [{type: 'text', text: 'Voir DEP-2', marks: [{type: 'link', attrs: {href: `${BASE}/browse/DEP-2`}}]}]},
      {type: 'mediaSingle', content: [{type: 'media', attrs: {id: 'uuid', type: 'file', alt: 'capture.png'}}]},
    ],
  }

  it('écrit un .md par ticket avec ses pièces jointes, puis ne régénère que ce qui a changé', async () => {
    const jira = fakeJira([
      makeIssue('DEP-1', 't1', {attachment: attachments, description}),
      makeIssue('DEP-2', 't1'),
    ])

    const r1 = await pullJiraIssues(deps(jira.client))

    assert.deepEqual(r1.written, ['DEP-1', 'DEP-2'])
    const md = read('doc/jira/DEP/DEP-1.md')
    assert.ok(md.includes('[Voir DEP-2](DEP-2.md)'))
    assert.ok(md.includes('![capture.png](attachments/DEP-1/capture.png)'))
    assert.ok(md.includes('- [capture.png](attachments/DEP-1/capture-12.png)'))
    assert.ok(md.includes(`- [gros.zip](${BASE}/att/13) — 1000 o (dans Jira)`))
    assert.equal(read('doc/jira/DEP/attachments/DEP-1/capture-12.png'), 'contenu 12')
    assert.deepEqual(jira.downloads, ['11', '12'])
    assert.equal(r1.linkedAttachments, 1)
    assert.deepEqual(lock['DEP-1'].attachments, {
      'doc/jira/DEP/attachments/DEP-1/capture.png': '11',
      'doc/jira/DEP/attachments/DEP-1/capture-12.png': '12',
    })
    assert.equal(lock['DEP-2'].entry, 'lot')
    assert.equal(saves, 2)

    // Rien n'a bougé : aucune relecture complète.
    jira.fullFetches.length = 0
    const r2 = await pullJiraIssues(deps(jira.client))
    assert.deepEqual(r2.written, [])
    assert.equal(r2.unchanged, 2)
    assert.deepEqual(jira.fullFetches, [])

    // DEP-1 modifié dans Jira, une pièce jointe retirée : relu, sans retélécharger les autres.
    jira.issues[0] = makeIssue('DEP-1', 't2', {attachment: [attachments[0]], description})
    const r3 = await pullJiraIssues(deps(jira.client))
    assert.deepEqual(r3.written, ['DEP-1'])
    assert.deepEqual(jira.downloads, ['11', '12'])
    assert.ok(!exists('doc/jira/DEP/attachments/DEP-1/capture-12.png'))
    assert.ok(exists('doc/jira/DEP/attachments/DEP-1/capture.png'))
  })

  it('régénère un .md modifié ou supprimé localement, et tout avec --full', async () => {
    const jira = fakeJira([makeIssue('DEP-1', 't1'), makeIssue('DEP-2', 't1')])
    await pullJiraIssues(deps(jira.client))

    fs.appendFileSync(path.join(root, 'doc/jira/DEP/DEP-1.md'), 'retouche\n')
    fs.rmSync(path.join(root, 'doc/jira/DEP/DEP-2.md'))
    assert.deepEqual((await pullJiraIssues(deps(jira.client))).written, ['DEP-1', 'DEP-2'])
    assert.ok(!read('doc/jira/DEP/DEP-1.md').includes('retouche'))

    assert.deepEqual((await pullJiraIssues(deps(jira.client), {full: true})).written, ['DEP-1', 'DEP-2'])
  })

  it('supprime les tickets sortis de la requête sur confirmation, les garde sinon', async () => {
    const jira = fakeJira([makeIssue('DEP-1', 't1', {attachment: [attachments[0]]}), makeIssue('DEP-2', 't1')])
    await pullJiraIssues(deps(jira.client))
    jira.issues.shift()

    const kept = await pullJiraIssues(deps(jira.client, false))
    assert.deepEqual(kept.kept, ['DEP-1'])
    assert.ok(exists('doc/jira/DEP/DEP-1.md') && lock['DEP-1'])

    const removed = await pullJiraIssues(deps(jira.client, true))
    assert.deepEqual(removed.deleted, ['DEP-1'])
    assert.ok(!exists('doc/jira/DEP/DEP-1.md'))
    assert.ok(!exists('doc/jira/DEP/attachments/DEP-1'))
    assert.equal(lock['DEP-1'], undefined)
    assert.ok(exists('doc/jira/DEP/DEP-2.md'))
  })

  it("n'écrit aucun index : le front matter des tickets suffit", async () => {
    await pullJiraIssues(deps(fakeJira([makeIssue('DEP-1', 't1')]).client))
    assert.ok(!exists('.codoc'))
    assert.deepEqual(fs.readdirSync(path.join(root, 'doc/jira/DEP')), ['DEP-1.md'])
  })

  it("--dry-run n'écrit rien", async () => {
    const jira = fakeJira([makeIssue('DEP-1', 't1')])
    const r = await pullJiraIssues(deps(jira.client), {dryRun: true})
    assert.deepEqual(r.written, ['DEP-1'])
    assert.ok(!exists('doc'))
    assert.deepEqual(lock, {})
    assert.equal(saves, 0)
  })

  it('--entry limite au lot et laisse les autres tickets du lock intacts', async () => {
    const conf: JiraConfig = {
      ...config,
      issues: [config.issues[0], {jql: 'project = OPS', path: 'doc/ops', attachments: false, maxAttachmentBytes: 0}],
    }
    lock['OPS-1'] = {entry: 'doc/ops', sourceFile: 'doc/ops/OPS/OPS-1.md', updated: 't0', hash: 'h', format: 1}
    const jira = fakeJira([makeIssue('DEP-1', 't1')])

    const r = await pullJiraIssues(deps(jira.client, true, conf), {entry: 'lot'})
    assert.deepEqual(r.deleted, [])
    assert.ok(lock['OPS-1'])
    await assert.rejects(pullJiraIssues(deps(jira.client, true, conf), {entry: 'inconnu'}), /Lot Jira "inconnu" introuvable/)
  })
})

describe('pullJiraIssues : réduction des images et fichiers sensibles', () => {
  let root: string
  let lock: Record<string, JiraIssueState>
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'codoc-jira-img-'))
    lock = {}
  })
  afterEach(() => fs.rmSync(root, {recursive: true, force: true}))

  const entry = {codocId: 'lot', jql: 'project = DEP', path: 'doc/jira', attachments: true, maxAttachmentBytes: 100}
  const config = (images?: {maxWidth: number; quality: number}): JiraConfig => ({
    baseUrl: BASE,
    username: 'u',
    apiToken: 't',
    fields: {},
    issues: [{...entry, ...(images ? {images} : {})}],
  })
  /** Faux réducteur : « contenu 11 » → « w11 » ; l'image 12 ne s'allège pas. */
  const compressed: string[] = []
  const compressImage: ImageCompressor = async (input, opts) => {
    const text = new TextDecoder().decode(input)
    compressed.push(`${text}@${opts.maxWidth}`)
    return text.endsWith('12') ? undefined : new TextEncoder().encode(`w${text.split(' ')[1]}`)
  }
  const deps = (client: JiraPullClient, conf: JiraConfig, withCompressor = true): JiraPullDeps => ({
    config: conf,
    client,
    root,
    lock,
    save: () => {},
    confirm: async () => true,
    ...(withCompressor ? {compressImage} : {}),
  })
  const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8')
  const exists = (rel: string) => fs.existsSync(path.join(root, rel))
  const dir = 'doc/jira/DEP/attachments/DEP-1'
  const attachments = [
    {id: '11', filename: 'capture.png', size: 10},
    {id: '12', filename: 'photo.jpg', size: 10},
    {id: '13', filename: 'anim.gif', size: 10},
    {id: '14', filename: 'release.keystore', size: 10},
    {id: '15', filename: '.env.prod', size: 10},
  ]
  const description = {
    type: 'doc',
    content: [{type: 'mediaSingle', content: [{type: 'media', attrs: {id: 'u', type: 'file', alt: 'capture.png'}}]}],
  }

  it('convertit en WebP, garde une image non allégée, ne télécharge pas les fichiers sensibles', async () => {
    compressed.length = 0
    const jira = fakeJira([makeIssue('DEP-1', 't1', {attachment: attachments, description})])
    const images = {maxWidth: 800, quality: 70}

    const r = await pullJiraIssues(deps(jira.client, config(images)))

    assert.deepEqual(jira.downloads, ['11', '12', '13'])
    assert.deepEqual(compressed, ['contenu 11@800', 'contenu 12@800'])
    assert.equal(read(`${dir}/capture.webp`), 'w11')
    assert.equal(read(`${dir}/photo.jpg`), 'contenu 12')
    assert.equal(read(`${dir}/anim.gif`), 'contenu 13')
    assert.ok(!exists(`${dir}/release.keystore`))
    assert.deepEqual(lock['DEP-1'].attachments, {
      [`${dir}/capture.webp`]: '11@webp-w800-q70',
      [`${dir}/photo.jpg`]: '12@webp-w800-q70',
      [`${dir}/anim.gif`]: '13',
    })
    assert.equal(r.sensitiveAttachments, 2)
    assert.equal(r.linkedAttachments, 0)
    assert.equal(r.savedBytes, 'contenu 11'.length - 'w11'.length)
    const md = read('doc/jira/DEP/DEP-1.md')
    assert.ok(md.includes('![capture.png](attachments/DEP-1/capture.webp)'))
    assert.ok(md.includes(`- [release.keystore](${BASE}/rest/api/3/attachment/content/14) — 10 o (dans Jira)`))

    // Réimport complet, mêmes réglages : rien n'est retéléchargé ni recompressé.
    await pullJiraIssues(deps(jira.client, config(images)), {full: true})
    assert.deepEqual(jira.downloads, ['11', '12', '13'])
    assert.equal(compressed.length, 2)

    // Réglages changés : nouvelle réduction.
    await pullJiraIssues(deps(jira.client, config({maxWidth: 1280, quality: 70})), {full: true})
    assert.deepEqual(compressed.slice(2), ['contenu 11@1280', 'contenu 12@1280'])
    assert.equal(lock['DEP-1'].attachments?.[`${dir}/capture.webp`], '11@webp-w1280-q70')
  })

  it('réduit les originaux déjà importés sans les retélécharger, et les garde sans réducteur', async () => {
    compressed.length = 0
    const jira = fakeJira([makeIssue('DEP-1', 't1', {attachment: attachments.slice(0, 1), description})])

    // Sans sharp : fichier d'origine, marque = id.
    await pullJiraIssues(deps(jira.client, config({maxWidth: 1920, quality: 80}), false))
    assert.deepEqual(lock['DEP-1'].attachments, {[`${dir}/capture.png`]: '11'})

    // Avec : l'original local est réduit, puis supprimé.
    await pullJiraIssues(deps(jira.client, config({maxWidth: 1920, quality: 80})), {full: true})
    assert.deepEqual(jira.downloads, ['11'])
    assert.deepEqual(lock['DEP-1'].attachments, {[`${dir}/capture.webp`]: '11@webp-w1920-q80'})
    assert.ok(!exists(`${dir}/capture.png`))
    assert.equal(read(`${dir}/capture.webp`), 'w11')
  })
})

describe('helpers', () => {
  it('issueSourceFile et safeFileName', () => {
    assert.equal(issueSourceFile('doc\\jira\\', 'DEP-918', process.cwd()), 'doc/jira/DEP/DEP-918.md')
    assert.equal(safeFileName('a/b:c?.png'), 'a_b_c_.png')
    assert.equal(safeFileName('..'), 'fichier')
  })
})
