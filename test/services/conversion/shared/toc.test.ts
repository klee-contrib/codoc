import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {renderConfluencePage} from '../../../../src/services/conversion/markdownToConfluence/index.js'
import {confluenceStorageToMarkdown} from '../../../../src/services/conversion/confluenceToMarkdown/index.js'
import {
  findTocBlocks,
  headingSlug,
  parseTocParams,
  refreshToc,
  tocMarker,
} from '../../../../src/services/conversion/shared/toc.js'

const publish = (markdown: string) =>
  renderConfluencePage(markdown, {diagramBaseName: 'p', drawio: {macroName: 'drawio'}, sourceFile: 'doc/p.md'}).xml

describe('sommaire : marqueurs', () => {
  it('paramètres lus et réécrits (guillemets si espaces)', () => {
    const params = parseTocParams(' maxLevel=3 exclude="Annexe A"')
    assert.deepEqual(params, [['maxLevel', '3'], ['exclude', 'Annexe A']])
    assert.equal(tocMarker(params), '<!-- toc maxLevel=3 exclude="Annexe A" -->')
    assert.equal(tocMarker(), '<!-- toc -->')
  })

  it('blocs trouvés hors code, marqueur fermant facultatif', () => {
    const md = ['```', '<!-- toc -->', '```', '<!-- toc -->', 'x', '<!-- /toc -->', '<!-- toc minLevel=2 -->'].join('\n')
    assert.deepEqual(
      findTocBlocks(md).map((b) => [b.start, b.end, b.params]),
      [
        [3, 5, []],
        [6, 6, [['minLevel', '2']]],
      ],
    )
  })

  it('ancres façon GitHub', () => {
    assert.equal(headingSlug('Écran : Liste (v2)'), 'écran--liste-v2')
  })
})

describe('sommaire : refreshToc', () => {
  it('liste imbriquée des titres, H1 de tête exclu, niveaux et doublons', () => {
    const md = [
      '# Titre de la page',
      '',
      '<!-- toc maxLevel=3 -->',
      '- [ancien](#ancien)',
      '<!-- /toc -->',
      '',
      '## Contexte',
      '### Détail **gras**',
      '#### Trop profond',
      '```',
      '## Pas un titre',
      '```',
      '## Contexte',
    ].join('\n')
    assert.equal(
      refreshToc(md),
      [
        '# Titre de la page',
        '',
        '<!-- toc maxLevel=3 -->',
        '',
        '- [Contexte](#contexte)',
        '  - [Détail gras](#détail-gras)',
        '- [Contexte](#contexte-1)',
        '',
        '<!-- /toc -->',
        '',
        '## Contexte',
        '### Détail **gras**',
        '#### Trop profond',
        '```',
        '## Pas un titre',
        '```',
        '## Contexte',
      ].join('\n'),
    )
  })

  it('idempotent, et marqueur fermant ajouté', () => {
    const once = refreshToc('# T\n\n<!-- toc -->\n\n## A')
    assert.equal(once, '# T\n\n<!-- toc -->\n\n- [A](#a)\n\n<!-- /toc -->\n\n## A')
    assert.equal(refreshToc(once), once)
  })

  it('markdown sans sommaire inchangé', () => {
    assert.equal(refreshToc('# T\n\n## A'), '# T\n\n## A')
  })
})

describe('sommaire : pull et publish', () => {
  it('pull : macro toc → marqueur, paramètres par défaut omis', () => {
    const xml =
      '<ac:structured-macro ac:name="toc" ac:schema-version="1"><ac:parameter ac:name="printable">true</ac:parameter>' +
      '<ac:parameter ac:name="maxLevel">2</ac:parameter><ac:parameter ac:name="outline">false</ac:parameter></ac:structured-macro><h2>A</h2>'
    assert.equal(confluenceStorageToMarkdown(xml), '<!-- toc maxLevel=2 -->\n<!-- /toc -->\n\n## A')
  })

  it('publish : macro toc posée, liste locale ignorée, plus de bandeau ni de sommaire automatique', () => {
    const xml = publish('<!-- toc maxLevel=2 style=none -->\n\n- [A](#a)\n\n<!-- /toc -->\n\n## A')
    assert.match(
      xml,
      /<ac:structured-macro ac:name="toc"[^>]*>\s*<ac:parameter ac:name="maxLevel">2<\/ac:parameter>\s*<ac:parameter ac:name="style">none<\/ac:parameter>/,
    )
    assert.doesNotMatch(xml, /href="#a"|<li>/)
    assert.equal(publish('## A').match(/ac:name="toc"/g), null)
    assert.doesNotMatch(publish('## A'), /Généré le/)
  })
})
