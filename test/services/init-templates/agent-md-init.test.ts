import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {agentMdContent} from '../../../src/services/init-templates/agent-md-init.js'

const docIndex = '.codoc/index/doc.md'

describe('agentMdContent', () => {
  it("aiguille doc / code vers l'index de la doc, sans mention de tickets sans lot importé", () => {
    const md = agentMdContent({docIndex})
    assert.ok(!/tickets/i.test(md))
    assert.match(
      md,
      /## Où chercher\n[\s\S]*\*\*documentation\*\* : commence par `\.codoc\/index\/doc\.md`[\s\S]*\*\*code\*\*[\s\S]*## Réponse/,
    )
  })

  it("ne liste aucune doc : le détail est dans l'index, lu seulement si l'agent choisit la doc", () => {
    const md = agentMdContent({docIndex})
    assert.ok(!md.includes('## Documentation'))
    assert.ok(!md.includes('Confluence fait foi'))
  })

  it('sans doc déclarée : le dit au lieu de pointer vers un index absent', () => {
    const md = agentMdContent()
    assert.ok(md.includes('**documentation** (aucune doc indexée par codoc)'))
    assert.ok(!md.includes('.codoc/index'))
  })

  it("tickets : URL Jira, fichiers de chaque dossier et recherche par grep, sans index", () => {
    const md = agentMdContent({
      docIndex,
      jira: {baseUrl: 'https://acme.atlassian.net', dirs: ['docs/jira/DEP', 'docs/bugs/<PROJET>']},
    })
    assert.ok(
      md.includes(
        '**tickets** du Jira https://acme.atlassian.net : un fichier par ticket, `docs/jira/DEP/<CLÉ>.md` ou `docs/bugs/<PROJET>/<CLÉ>.md`. Cherche par grep',
      ),
    )
    assert.ok(md.includes('`status:`') && md.includes('`sprints:`'))
    assert.ok(md.includes('`git log --all --grep=<CLÉ>`'))
    assert.ok(md.includes('`jira.url`'))
    assert.ok(!md.includes('.codoc/index/jira'))
    assert.ok(md.indexOf('**tickets**') < md.indexOf('## Réponse'))
  })

  it('reste court : chargé à chaque échange', () => {
    const md = agentMdContent({docIndex, jira: {baseUrl: 'https://acme.atlassian.net', dirs: ['doc/jira/DEP']}})
    assert.ok(md.length < 2500, `${md.length} caractères`)
  })
})
