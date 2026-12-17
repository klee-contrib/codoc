import assert from 'node:assert/strict'
import {before, describe, it, snapshot} from 'node:test'

import {
  confluenceStorageToMarkdown,
  preprocessStorage,
} from '../../../src/services/conversion/confluenceToMarkdown/index.js'
import {convertMarkdownToConfluence} from '../../../src/services/conversion/markdownToConfluence/index.js'
import {findLockedRef, PublishState} from '../../../src/services/lock/lock-file.js'
import {MD_CASES, XML_CASES} from './corpus.js'

snapshot.setDefaultSnapshotSerializers([
  (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value, null, 2)),
])

const JIRA_CFG = {serverId: 'ec6d1637-f9d6-3ae4-9d5e-9dce283383ea', server: 'System Jira'}
const GITLAB_CFG = {baseUrl: 'https://gitlab.example.com/group/project', branch: 'develop'}
const SOURCE_FILE = 'doc/golden.md'
const RT_BASE = 'https://example.atlassian.net/wiki'

// Fixture pour "link-relative-md" (corpus.ts) : ../docs/autre.md, résolu depuis doc/golden.md,
// normalise en docs/autre.md - même convention que PageState.sourceFile.
const FIXTURE_ENV_KEY = 'default'
const FIXTURE_LOCK: PublishState = {
  lastPublished: '2026-01-01T00:00:00.000Z',
  pages: {
    'fixture-autre-doc': {
      confluencePageId: '999999',
      environment: FIXTURE_ENV_KEY,
      title: 'Autre doc',
      confluenceUrl: 'https://example.atlassian.net/wiki/spaces/DOC/pages/999999/Autre+doc',
      sourceFile: 'docs/autre.md',
      publishedAt: '2026-01-01T00:00:00.000Z',
      maintainedIn: 'code',
    },
  },
}
const resolveMdLink = (sourceFile: string) => findLockedRef(FIXTURE_LOCK, FIXTURE_ENV_KEY, sourceFile)?.confluenceUrl

describe('conversion golden-master', () => {
  before(() => {
    process.env.GITLAB_BASE_URL = 'https://gitlab.example.com/group/project'
  })

  describe('markdown → confluence', () => {
    for (const c of MD_CASES) {
      it(`${c.name} (sourceFile)`, (t) => {
        t.assert.snapshot(
          convertMarkdownToConfluence(c.markdown, {sourceFile: SOURCE_FILE, gitlab: GITLAB_CFG, resolveMdLink}),
        )
      })

      if (c.jira) {
        it(`${c.name} (sourceFile + jira)`, (t) => {
          t.assert.snapshot(
            convertMarkdownToConfluence(c.markdown, {
              sourceFile: SOURCE_FILE,
              jira: JIRA_CFG,
              gitlab: GITLAB_CFG,
              resolveMdLink,
            }),
          )
        })
      }
    }
  })

  describe('confluence → markdown', () => {
    for (const c of XML_CASES) {
      it(c.name, (t) => {
        t.assert.snapshot(confluenceStorageToMarkdown(c.xml, c.imgRelPath, c.baseUrl))
      })
    }
  })

  describe('preprocessStorage (étape intermédiaire)', () => {
    for (const c of XML_CASES) {
      it(c.name, (t) => {
        t.assert.snapshot(preprocessStorage(c.xml, c.imgRelPath, c.baseUrl))
      })
    }
  })

  describe('round-trip (conf → md → conf)', () => {
    const names = ['whiteboard-unknown-macro', 'drawio-adf', 'status-macro-standalone', 'status-macro-inline', 'user-mention', 'user-mention-in-table-cell', 'table-cell-multi-paragraph', 'table-cell-styled-paragraph']

    for (const name of names) {
      const c = XML_CASES.find((x) => x.name === name)!

      it(`${name} - md (pull)`, (t) => {
        t.assert.snapshot(confluenceStorageToMarkdown(c.xml, c.imgRelPath, c.baseUrl ?? RT_BASE))
      })

      it(`${name} - back (publish)`, (t) => {
        const md = confluenceStorageToMarkdown(c.xml, c.imgRelPath, c.baseUrl ?? RT_BASE)
        t.assert.snapshot(
          convertMarkdownToConfluence(md, {sourceFile: SOURCE_FILE, jira: JIRA_CFG, gitlab: GITLAB_CFG}),
        )
      })
    }
  })
})

describe('ticket Jira et site cible', () => {
  const md = '[DEP-366](https://a.atlassian.net/browse/DEP-366)\n\n<table><tbody><tr><td><a href="https://a.atlassian.net/browse/DEP-1">DEP-1</a></td></tr></tbody></table>\n'
  const render = (siteUrl: string) => convertMarkdownToConfluence(md, {sourceFile: SOURCE_FILE, jira: JIRA_CFG, siteUrl})

  it('même site → macro jira', () => {
    const xml = render('https://a.atlassian.net')
    assert.equal(xml.match(/ac:name="jira"/g)?.length, 2)
  })

  it('autre site → carte sur l\'URL gardée telle quelle', () => {
    const xml = render('https://b.atlassian.net')
    assert.ok(!xml.includes('ac:name="jira"'))
    assert.ok(xml.includes('href="https://a.atlassian.net/browse/DEP-366" data-card-appearance="inline"'))
    assert.ok(xml.includes('href="https://a.atlassian.net/browse/DEP-1" data-card-appearance="inline"'))
  })
})

describe('panneau note ADF avec largeur', () => {
  const xml =
    '<ac:adf-extension><ac:adf-node type="panel"><ac:adf-attribute key="panel-type">note</ac:adf-attribute>' +
    '<ac:adf-attribute key="local-id">d94a956f4468</ac:adf-attribute><ac:adf-attribute key="containerLevel">panel_c1</ac:adf-attribute>' +
    '<ac:adf-content><p local-id="6c">Panneau note</p></ac:adf-content>' +
    '<ac:adf-mark key="breakout"><ac:adf-attribute key="mode">wide</ac:adf-attribute><ac:adf-attribute key="width">1800</ac:adf-attribute></ac:adf-mark>' +
    '</ac:adf-node><ac:adf-fallback><div class="panel"><div class="panelContent"><p>Panneau note</p></div></div></ac:adf-fallback></ac:adf-extension>'

  it('pull → `> [note] {wide 1800}`', () => {
    const md = confluenceStorageToMarkdown(xml, {} as never)
    assert.match(md, /> \[note\] \{wide 1800\}/)
    assert.match(md, /Panneau note/)
  })
})
