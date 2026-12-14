import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import yaml from 'js-yaml'

import type {JiraIssue} from '../../../src/clients/jira/jira-types.js'
import {
  fieldValue,
  formatDateTime,
  formatSize,
  GENERATED_NOTICE,
  renderIssueMarkdown,
} from '../../../src/services/jira/issue-markdown.js'

const BASE = 'https://x.atlassian.net'
const para = (text: string) => ({type: 'doc', content: [{type: 'paragraph', content: [{type: 'text', text}]}]})

const issue: JiraIssue = {
  id: '1',
  key: 'DEP-1',
  fields: {
    summary: 'Ajouter *le* filtre',
    description: para('Le besoin.'),
    issuetype: {name: 'Story'},
    status: {name: 'En cours', statusCategory: {key: 'indeterminate'}},
    priority: {name: 'High'},
    assignee: {accountId: 'a1', displayName: 'Jean Dupont'},
    labels: ['front'],
    components: [],
    created: '2026-03-01T10:00:00.000+0100',
    updated: '2026-03-05T14:12:00.000+0100',
    project: {key: 'DEP'},
    parent: {key: 'DEP-0'},
    customfield_20: [{id: 3, name: 'Sprint 12', state: 'active'}],
    customfield_16: 5,
    subtasks: [
      {key: 'DEP-2', fields: {summary: 'Fait', status: {name: 'Terminé', statusCategory: {key: 'done'}}}},
      {key: 'DEP-3', fields: {summary: 'À faire', status: {name: 'À faire', statusCategory: {key: 'new'}}}},
    ],
    issuelinks: [{type: {name: 'Blocks', inward: 'est bloqué par', outward: 'bloque'}, outwardIssue: {key: 'OPS-9', fields: {summary: 'Infra'}}}],
  },
}

function render(overrides: Partial<Parameters<typeof renderIssueMarkdown>[0]> = {}) {
  return renderIssueMarkdown({
    issue,
    browseUrl: `${BASE}/browse/DEP-1`,
    comments: [],
    remoteLinks: [],
    attachments: [],
    sprintFieldId: 'customfield_20',
    customFields: {storyPoints: 'customfield_16', absent: 'customfield_99'},
    adf: {jiraBaseUrl: BASE, issueHref: (k) => (k.startsWith('DEP-') ? `${k}.md` : undefined)},
    ...overrides,
  })
}

function frontMatter(md: string): any {
  return yaml.load(/^---\n([\s\S]*?)\n---/.exec(md)![1])
}

describe('renderIssueMarkdown', () => {
  it('met les champs renseignés dans le front matter `jira`', () => {
    assert.deepEqual(frontMatter(render()).jira, {
      key: 'DEP-1',
      url: `${BASE}/browse/DEP-1`,
      project: 'DEP',
      type: 'Story',
      status: 'En cours',
      statusCategory: 'indeterminate',
      priority: 'High',
      assignee: 'Jean Dupont',
      parent: 'DEP-0',
      sprints: ['Sprint 12'],
      labels: ['front'],
      created: '2026-03-01T10:00:00.000+0100',
      updated: '2026-03-05T14:12:00.000+0100',
      fields: {storyPoints: 5},
    })
  })

  it('rend titre, description, sous-tâches et liens', () => {
    const md = render()
    assert.ok(md.includes(`\n${GENERATED_NOTICE}\n\n# [DEP-1] Ajouter \\*le\\* filtre\n`))
    assert.ok(md.includes('## Description\n\nLe besoin.'))
    assert.ok(md.includes('## Sous-tâches\n\n- [x] [DEP-2](DEP-2.md) Fait — *Terminé*\n- [ ] [DEP-3](DEP-3.md) À faire — *À faire*'))
    assert.ok(md.includes(`## Liens\n\n- **bloque** [OPS-9](${BASE}/browse/OPS-9) Infra`))
    assert.ok(!md.includes('## Commentaires'))
    assert.ok(md.endsWith('\n') && !md.endsWith('\n\n'))
  })

  it('rend pièces jointes, liens distants et commentaires', () => {
    const md = render({
      attachments: [
        {attachment: {id: '7', filename: 'mon plan.pdf', size: 1536}, href: 'attachments/DEP-1/mon plan.pdf', local: true},
        {attachment: {id: '8', filename: 'video.mp4', size: 50 * 1024 * 1024}, href: `${BASE}/a/8`, local: false},
      ],
      remoteLinks: [{id: 1, object: {url: 'https://wiki/x', title: 'Spec'}}],
      comments: [
        {id: 'c1', author: {accountId: 'a', displayName: 'Ana'}, body: para('Ok'), created: '2026-03-02T09:30:00.000+0100'},
        {id: 'c2', created: '2026-03-03T09:30:00.000+0100', updated: '2026-03-04T08:00:00.000+0100'},
      ],
    })
    assert.ok(md.includes('- [mon plan.pdf](attachments/DEP-1/mon%20plan.pdf) — 1,5 Ko'))
    assert.ok(md.includes(`- [video.mp4](${BASE}/a/8) — 50 Mo (dans Jira)`))
    assert.ok(md.includes('- **lien** [Spec](https://wiki/x)'))
    assert.ok(md.includes('### Ana — 2026-03-02 09:30\n\nOk\n\n### Anonyme — 2026-03-03 09:30 (modifié le 2026-03-04 08:00)\n\n*(vide)*'))
  })

  it('regroupe les commits, garde les merge requests sans doublon ni préfixe', () => {
    const git = 'https://gitlab/g/p/-'
    const md = render({
      remoteLinks: [
        {id: 1, relationship: 'mentioned on', object: {url: `${git}/commit/35e401c23049c41be0df44e7b4e9cf2a4d1a0216`, title: 'Commit - DEP-1: a'}},
        {id: 2, relationship: 'mentioned on', object: {url: `${git}/merge_requests/389`, title: 'Merge request - DEP-1: Impression'}},
        {id: 3, relationship: 'mentioned on', object: {url: `${git}/commit/c68cc3a391e252de421846a77e08542f8fb52cac`, title: 'Commit - DEP-1: b'}},
        {id: 4, relationship: 'mentioned on', object: {url: `${git}/merge_requests/389`, title: 'Merge request - DEP-1: Impression'}},
        {id: 5, relationship: 'mentioned in', object: {url: 'https://wiki/p', title: 'PV recette'}},
      ],
    })
    const links = /## Liens\n\n([\s\S]*?)\n(?:\n##|$)/.exec(md)![1].split('\n')
    assert.deepEqual(links.slice(1), [
      `- **merge request** [DEP-1: Impression](${git}/merge_requests/389)`,
      '- **mentioned in** [PV recette](https://wiki/p)',
      '- **commits** 2 : `git log --all --grep=DEP-1`',
    ])
  })

  it('tronque les longs blocs de code des commentaires, avec un lien vers le commentaire', () => {
    const log = Array.from({length: 40}, (_, i) => `ligne ${i + 1}`).join('\n')
    const body = {type: 'doc', content: [{type: 'codeBlock', content: [{type: 'text', text: log}]}]}
    const md = render({comments: [{id: 'c9', body, created: '2026-03-02T09:30:00.000+0100'}]})
    assert.ok(md.includes(`ligne 30\n\`\`\`\n\n*… 10 ligne(s) de plus : [voir dans Jira](${BASE}/browse/DEP-1?focusedCommentId=c9)*`))
    assert.ok(!md.includes('ligne 31'))
  })
})

describe('helpers', () => {
  it('fieldValue : libellés, listes, ADF, vides', () => {
    assert.equal(fieldValue({value: 'Rouge', id: '1'}), 'Rouge')
    assert.deepEqual(fieldValue([{name: 'v1'}, null, {displayName: 'Ana'}]), ['v1', 'Ana'])
    assert.equal(fieldValue(para('Texte')), 'Texte')
    assert.equal(fieldValue([]), undefined)
    assert.equal(fieldValue(''), undefined)
    assert.equal(fieldValue(0), 0)
  })

  it('formatSize et formatDateTime', () => {
    assert.equal(formatSize(512), '512 o')
    assert.equal(formatSize(1024), '1 Ko')
    assert.equal(formatSize(5 * 1024 * 1024), '5 Mo')
    assert.equal(formatDateTime('2026-03-05T14:12:00.000+0100'), '2026-03-05 14:12')
  })
})
