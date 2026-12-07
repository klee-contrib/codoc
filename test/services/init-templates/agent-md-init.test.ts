import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {agentMdContent} from '../../../src/services/init-templates/agent-md-init.js'
import type {AppConfig} from '../../../src/types/codoc-types.js'

const config = {docs: []} as unknown as AppConfig

describe('agentMdContent - tickets Jira', () => {
  it("n'ajoute aucune section Jira sans lot importé", () => {
    const md = agentMdContent(config)
    assert.ok(!md.includes('## Tickets Jira'))
    assert.match(md, /_Aucune documentation indexée._\n\n## Réponse/)
  })

  it('liste chaque lot (dossier sans glob final, JQL) entre les docs et la section Réponse', () => {
    const md = agentMdContent(config, undefined, [
      {path: 'docs/jira/', jql: 'project = DEP AND sprint in openSprints()'},
      {path: 'docs/bugs/**', jql: 'type = Bug'},
    ])
    assert.match(md, /## Tickets Jira\n\n.*lecture seule.*\n\n- `docs\/jira` - JQL : `project = DEP AND sprint in openSprints\(\)`\n- `docs\/bugs` - JQL : `type = Bug`\n\n## Réponse/)
    assert.ok(md.indexOf('## Tickets Jira') > md.indexOf('_Aucune documentation indexée._'))
  })
})
