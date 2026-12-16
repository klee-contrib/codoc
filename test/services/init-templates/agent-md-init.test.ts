import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {agentMdContent} from '../../../src/services/init-templates/agent-md-init.js'

const docIndex = '- `doc/api/` (copie Confluence) : API, auth\n  - `Sécurité/` : jetons, OAuth'

describe('agentMdContent', () => {
  it("intègre l'index de la doc et la règle de modification, sans procédure de recherche ni format de réponse", () => {
    const md = agentMdContent({docIndex})
    assert.match(md, /## Modifier\n[\s\S]*mets à jour dans le même changement la doc qui le décrit[\s\S]*## Index de la doc\n/)
    assert.ok(md.includes(`${docIndex}\n`))
    assert.ok(md.includes('Ne modifie pas une doc marquée « copie Confluence » : signale ce qui y devient faux.'))
    for (const absent of ['Où chercher', 'Sources :', 'grep', '.codoc/index', '## Réponse']) {
      assert.ok(!md.includes(absent), absent)
    }
  })

  it("sans doc déclarée : le dit, sans section d'index", () => {
    const md = agentMdContent()
    assert.ok(md.includes('Aucune doc déclarée dans `codoc.yaml`.'))
    assert.ok(!md.includes('## Index de la doc'))
    assert.ok(!/tickets?/i.test(md))
  })

  it('tickets : dossiers, URL Jira, champs du front matter et commits liés ; copie à ne pas modifier', () => {
    const md = agentMdContent({
      docIndex,
      jira: {baseUrl: 'https://acme.atlassian.net', dirs: ['docs/jira/DEP', 'docs/bugs/<PROJET>']},
    })
    assert.ok(
      md.includes(
        '- `docs/jira/DEP/<CLÉ>.md`, `docs/bugs/<PROJET>/<CLÉ>.md` (copie Jira de https://acme.atlassian.net) : un fichier par ticket',
      ),
    )
    assert.ok(md.includes('`status:`') && md.includes('`sprints:`'))
    assert.ok(md.includes('`git log --all --grep=<CLÉ>`'))
    assert.ok(md.includes('« copie Confluence » ni un ticket'))
    assert.ok(md.indexOf('## Index de la doc') < md.indexOf('## Tickets Jira'))
  })

  it('reste court hors index : chargé à chaque échange', () => {
    const md = agentMdContent({docIndex, jira: {baseUrl: 'https://acme.atlassian.net', dirs: ['doc/jira/DEP']}})
    assert.ok(md.length - docIndex.length < 900, `${md.length - docIndex.length} caractères`)
  })
})
