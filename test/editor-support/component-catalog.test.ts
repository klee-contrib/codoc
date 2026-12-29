import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {renderConfluencePage} from '../../src/services/conversion/markdownToConfluence/index.js'
import {
  CODOC_COMPONENTS,
  describeCodeLanguage,
  escapeSnippetText,
  expandSnippet,
} from '../../src/editor-support/component-catalog.js'

const VARIABLES = {CURRENT_YEAR: '2024', CURRENT_MONTH: '01', CURRENT_DATE: '15'}

function publish(markdown: string): string {
  return renderConfluencePage(markdown, {
    diagramBaseName: 'p',
    sourceFile: 'doc/p.md',
    imgRelPath: 'img',
    jira: {serverId: 'srv'},
  }).xml
}

// Élément Confluence attendu pour chaque composant, snippet développé avec ses valeurs par défaut.
const EXPECTED: Record<string, RegExp[]> = {
  'panel-info': [/ac:name="info"/, /<ac:parameter ac:name="title">Titre<\/ac:parameter>/, /<p>Contenu<\/p>/],
  'panel-success': [/ac:name="tip"/, /ac:name="title">Titre</],
  'panel-warning': [/ac:name="note"/, /ac:name="title">Titre</],
  'panel-error': [/ac:name="warning"/, /ac:name="title">Titre</],
  'panel-note': [/<ac:adf-node type="panel"><ac:adf-attribute key="panel-type">note</, /<p>Contenu<\/p>/],
  'panel-panel': [/ac:name="panel"/, /ac:name="panelIconId">atlassian-triangular_flag</, /ac:name="bgColor">#EFFFD6</, /<p>Contenu<\/p>/],
  expand: [/ac:name="expand"/, /ac:name="title">Titre</],
  quote: [/<blockquote>\s*<p>Texte cité<\/p>\s*<\/blockquote>/],
  'layout-2': [/<ac:layout-section ac:type="two_equal" ac:breakout-mode="default">/, /Colonne 1[\s\S]*<\/ac:layout-cell>\s*<ac:layout-cell>\s*<p>Colonne 2/],
  'layout-3': [/ac:type="three_equal"/, /Colonne 3/],
  toc: [/<ac:structured-macro ac:name="toc"[^>]*>\s*<ac:parameter ac:name="maxLevel">3<\/ac:parameter>/],
  excerpt: [/ac:name="excerpt"/, /<ac:parameter ac:name="name">nom<\/ac:parameter>/],
  status: [/ac:name="status"/, /ac:name="title">Statut</, /ac:name="colour">Green</],
  date: [/<time datetime="2024-01-15"\/>/],
  emoticon: [/<ac:emoticon ac:name="information"/],
  'colored-text': [/<span style="color: #de350b">texte<\/span>/],
  mention: [/<ri:user ri:account-id="accountId"/],
  'page-link': [/<ri:page ri:space-key="ESPACE" ri:content-title="Titre de la page" \/>/],
  image: [/<ri:attachment ri:filename="image.png" \/>/],
  attachment: [/ac:name="view-file"/, /ri:filename="document.pdf"/],
  'task-list': [/<ac:task-list>/, /<ac:task-status>incomplete</, /<ac:task-status>complete</],
  code: [/ac:name="code"/, /ac:name="language">bash</],
  mermaid: [/ac:name="drawio"/],
  openapi: [/swagger-integration/, /<ac:adf-parameter key="open-api-content">openapi: 3\.0\.3\ninfo:\n {2}title: Mon API/],
  'jira-issue': [/ac:name="jira"/, /ac:name="key">PROJ-123</],
  'jira-chart': [/ac:name="jirachart"/, /ac:name="periodName">daily</],
  'eazybi-report': [/ac:name="jira-report-gadget"/],
}

describe('catalogue des composants', () => {
  it('a des identifiants uniques et une attente de rendu par composant', () => {
    const ids = CODOC_COMPONENTS.map((c) => c.id)
    assert.strictEqual(new Set(ids).size, ids.length)
    assert.deepStrictEqual([...ids].sort(), Object.keys(EXPECTED).sort())
  })

  for (const component of CODOC_COMPONENTS) {
    it(`${component.id} : le snippet par défaut produit ${component.confluence}`, () => {
      const markdown = expandSnippet(component.body.join('\n'), VARIABLES)
      assert.doesNotMatch(markdown, /\$\{|\$\d/, 'placeholder non développé')
      const xml = publish(`${markdown}\n`)
      for (const re of EXPECTED[component.id]) assert.match(xml, re, `${component.id} :\n${markdown}\n→\n${xml}`)
    })

    if (component.selection) {
      it(`${component.id} : un seul placeholder \${0:…} remplaçable par la sélection`, () => {
        assert.strictEqual(component.body.join('\n').match(/\$\{0:/g)?.length, 1)
      })
    }
  }
})

describe('expandSnippet', () => {
  it('développe défauts, choix, miroirs, variables et échappements', () => {
    assert.strictEqual(expandSnippet('[${1:A}](x/$1) ${2|b,c|} ${3:${YEAR}-x} \\$ $0', {YEAR: '2024'}), '[A](x/A) b 2024-x $ ')
  })

  it('round-trip avec escapeSnippetText', () => {
    assert.strictEqual(expandSnippet(escapeSnippetText('prix: $5 {a} \\n')), 'prix: $5 {a} \\n')
  })
})

describe('describeCodeLanguage', () => {
  it('résout alias, langages natifs et inconnus', () => {
    assert.deepStrictEqual(describeCodeLanguage('ts'), {confluence: 'typescript', known: true})
    assert.deepStrictEqual(describeCodeLanguage('SQL'), {confluence: 'sql', known: true})
    assert.deepStrictEqual(describeCodeLanguage('rust'), {confluence: 'none', known: false})
  })
})
