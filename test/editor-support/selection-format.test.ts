import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {renderConfluencePage} from '../../src/services/conversion/markdownToConfluence/index.js'
import {
  clearFormatting,
  colorize,
  markdownLink,
  markersAround,
  pageLink,
  setHeading,
  statusBadge,
  toConfluenceDate,
  toggleInline,
  toggleList,
} from '../../src/editor-support/selection-format.js'

describe('toggleInline', () => {
  it('ajoute et retire chaque style', () => {
    assert.equal(toggleInline('mot', 'bold'), '**mot**')
    assert.equal(toggleInline('**mot**', 'bold'), 'mot')
    assert.equal(toggleInline('mot', 'italic'), '_mot_')
    assert.equal(toggleInline('*mot*', 'italic'), 'mot')
    assert.equal(toggleInline('mot', 'underline'), '<u>mot</u>')
    assert.equal(toggleInline('<u>mot</u>', 'underline'), 'mot')
    assert.equal(toggleInline('mot', 'strike'), '~~mot~~')
    assert.equal(toggleInline('mot', 'code'), '`mot`')
    assert.equal(toggleInline('`mot`', 'code'), 'mot')
  })

  it("ne prend pas le gras pour de l'italique", () => {
    assert.equal(toggleInline('**mot**', 'italic'), '_**mot**_')
    assert.equal(toggleInline('***mot***', 'italic'), '**mot**')
  })

  it('laisse espaces de bord et préfixes de bloc hors des marqueurs', () => {
    assert.equal(toggleInline(' mot ', 'bold'), ' **mot** ')
    assert.equal(toggleInline('- un\n- deux\n\n> trois', 'bold'), '- **un**\n- **deux**\n\n> **trois**')
    assert.equal(toggleInline('- [ ] x', 'bold'), '- [ ] **x**')
    assert.equal(toggleInline('## Titre', 'italic'), '## _Titre_')
  })

  it('complète un style partiel avant de le retirer', () => {
    assert.equal(toggleInline('**a**\nb', 'bold'), '**a**\n**b**')
    assert.equal(toggleInline('**a**\r\n**b**', 'bold'), 'a\r\nb')
  })

  it('choisit une clôture de code plus longue que les backticks du texte', () => {
    assert.equal(toggleInline('a`b', 'code'), '`` a`b ``')
    assert.equal(toggleInline('`` a`b ``', 'code'), 'a`b')
  })
})

describe('markersAround', () => {
  it('détecte les marqueurs autour de la sélection', () => {
    assert.deepEqual(markersAround('du **', '** texte', 'bold'), [2, 2])
    assert.deepEqual(markersAround('<u>', '</u>', 'underline'), [3, 4])
    assert.equal(markersAround('**', '**', 'italic'), undefined)
    assert.deepEqual(markersAround('_', '_', 'italic'), [1, 1])
  })
})

describe('couleur, statut, effacement', () => {
  it('colore, remplace et retire la couleur', () => {
    assert.equal(colorize('alerte', '#de350b'), '<span style="color: #de350b">alerte</span>')
    assert.equal(colorize('<span style="color: #de350b">alerte</span>', '#36b37e'), '<span style="color: #36b37e">alerte</span>')
    assert.equal(colorize('<span style="color: #de350b">alerte</span>'), 'alerte')
  })

  it('crée une pastille de statut', () => {
    assert.equal(statusBadge('En cours', 'Yellow'), '<span data-confluence-status="Yellow">En cours</span>')
    assert.equal(statusBadge('', 'Green'), '<span data-confluence-status="Green">STATUT</span>')
    assert.equal(statusBadge('<span data-confluence-status="Red">KO</span>', 'Green'), '<span data-confluence-status="Green">KO</span>')
  })

  it('efface toute la mise en forme en ligne', () => {
    assert.equal(clearFormatting('**a** _b_ <u>c</u> ~~d~~ `e` *f*'), 'a b c d e f')
    assert.equal(clearFormatting('- <span style="color: #de350b">**x**</span>'), '- x')
    assert.equal(clearFormatting('snake_case_name'), 'snake_case_name')
  })
})

describe('liens et date', () => {
  it('construit liens, autoliens et liens de page', () => {
    assert.equal(markdownLink('doc', 'https://a.b/c'), '[doc](https://a.b/c)')
    assert.equal(markdownLink('doc', 'https://a.b/c d'), '[doc](<https://a.b/c d>)')
    assert.equal(markdownLink('', 'https://a.b'), '<https://a.b>')
    assert.equal(pageLink('la spec', 'Spécification', 'EP'), '[la spec](<confluence-page://EP/Spécification>)')
    assert.equal(pageLink('', 'Accueil'), '[Accueil](<confluence-page:Accueil>)')
  })

  it('reconnaît les formats de date courants', () => {
    assert.equal(toConfluenceDate('15/12/2026'), '📅 2026-12-15')
    assert.equal(toConfluenceDate('2026-1-5'), '📅 2026-01-05')
    assert.equal(toConfluenceDate('5.3.26'), '📅 2026-03-05')
    assert.equal(toConfluenceDate('15 décembre 2026'), '📅 2026-12-15')
    assert.equal(toConfluenceDate('1er Août 2026'), '📅 2026-08-01')
    assert.equal(toConfluenceDate('31/02/2026'), undefined)
    assert.equal(toConfluenceDate('demain'), undefined)
  })
})

describe('titres et listes', () => {
  it('applique et retire un titre', () => {
    assert.deepEqual(setHeading(['- item', '', '# Ancien'], 2), ['## item', '', '## Ancien'])
    assert.deepEqual(setHeading(['### Titre'], 0), ['Titre'])
  })

  it('bascule les listes en conservant l’indentation', () => {
    assert.deepEqual(toggleList(['a', '  b', '  c', 'd'], 'ordered-list'), ['1. a', '  1. b', '  2. c', '2. d'])
    assert.deepEqual(toggleList(['- a', '- b'], 'bullet-list'), ['a', 'b'])
    assert.deepEqual(toggleList(['- a', '- b'], 'task-list'), ['- [ ] a', '- [ ] b'])
    assert.deepEqual(toggleList(['- [x] a'], 'bullet-list'), ['- a'])
    assert.deepEqual(toggleList(['1. a', 'b'], 'ordered-list'), ['1. a', '2. b'])
  })
})

describe('rendu Confluence des syntaxes produites', () => {
  it('publie chaque mise en forme', () => {
    const md = [
      toggleInline('gras', 'bold'),
      toggleInline('souligné', 'underline'),
      toggleInline('barré', 'strike'),
      colorize('rouge', '#de350b'),
      statusBadge('OK', 'Green'),
      toConfluenceDate('15/12/2026'),
    ].join(' ')
    const {xml} = renderConfluencePage(md, {diagramBaseName: 'p', drawio: {macroName: 'drawio'}, sourceFile: 'doc/p.md', imgRelPath: 'img', jira: {serverId: 'srv'}})
    for (const fragment of ['<strong>gras</strong>', '<u>souligné</u>', '<del>barré</del>', 'color: #de350b', 'ac:name="status"', '<time datetime="2026-12-15"'])
      assert.ok(xml.includes(fragment), `${fragment} absent de :\n${xml}`)
  })
})
