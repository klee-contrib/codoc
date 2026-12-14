import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {describe, it} from 'node:test'

import {ConfluencePage} from '../../../src/clients/confluence/clients/pages-client.js'
import {ConfluenceClient} from '../../../src/clients/confluence/confluence-client.js'
import {threeWayMerge} from '../../../src/services/merge/three-way.js'
import {DocTarget} from '../../../src/use-cases/shared/list-documents.js'
import {roundTripMarkdown, SyncCtx} from '../../../src/use-cases/sync/sync-actions.js'

const env = {key: 'da', baseUrl: 'https://wiki.example.com', spaceKey: 'DOC', jira: {}} as DocTarget['env']

// Client hors ligne : aucun lien de page à résoudre, aucune pièce jointe.
const client = {
  configuration: {baseUrl: env.baseUrl, spaceKey: env.spaceKey},
  pages: {findByTitle: async () => undefined, fetchPageRef: async () => undefined},
  users: {getDisplayName: async () => undefined},
  attachments: {},
} as unknown as ConfluenceClient

const ctx = {
  config: {gitlab: {baseUrl: 'https://gitlab.example.com'}},
  defaultBranch: 'main',
  lock: {},
  envByKey: new Map([[env.key, env]]),
  codeTargetsByCodocId: new Map(),
} as unknown as SyncCtx

const remote: ConfluencePage = {id: '42', title: 'Ma page', storageXml: '<p>ancienne</p>', hasImages: false}

const target = (markdown: string): DocTarget => ({
  sourceFile: 'doc/ma-page.md',
  markdown,
  id: 'x',
  title: 'Ma page',
  maintainedIn: 'both',
  env,
})

const roundTrip = async (markdown: string) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codoc-rt-'))
  try {
    return await roundTripMarkdown(ctx, client, target(markdown), remote, dir)
  } finally {
    fs.rmSync(dir, {recursive: true, force: true})
  }
}

describe('roundTripMarkdown', () => {
  const local = [
    '# Ma page',
    '',
    'Texte  avec   espaces.',
    '',
    '|a|b|',
    '|-|-|',
    '|1|2|',
    '',
    '* point',
    '\t* sous-point',
    '',
  ].join('\n')

  it('garde le titre et le contenu', async () => {
    const md = await roundTrip(local)
    assert.match(md, /^# Ma page\n/)
    for (const word of ['Texte', 'sous-point', '1', '2']) assert.ok(md.includes(word), word)
  })

  it('est stable : un .md déjà dans la forme du convertisseur ne bouge plus', async () => {
    const once = await roundTrip(local)
    assert.strictEqual(await roundTrip(once), once)
  })

  it('ramène deux écritures équivalentes à la même forme', async () => {
    const other = local.replace('|a|b|\n|-|-|\n|1|2|', '| a | b |\n| --- | --- |\n| 1 | 2 |').replace('\t*', '    *')
    assert.strictEqual(await roundTrip(other), await roundTrip(local))
  })

  it('merge sans conflit quand le local ne diffère de la base que par la forme', async () => {
    // Base et Confluence : rendus du convertisseur. Local : écrit à la main, modifié en fin de page.
    const base = await roundTrip(local)
    const theirs = base.replace('Texte', 'Texte modifié sur Confluence')
    const edited = `${local}\nAjout local.\n`
    const merged = await threeWayMerge(await roundTrip(edited), base, theirs)
    assert.strictEqual(merged.conflicts, 0)
    assert.ok(merged.text.includes('Texte modifié sur Confluence'))
    assert.ok(merged.text.includes('Ajout local.'))
  })
})
