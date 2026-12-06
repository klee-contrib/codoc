import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {renderConfluencePage} from '../../../../src/services/conversion/markdownToConfluence/index.js'
import {
  DEFAULT_PAGE_WIDTH,
  pageWidth,
  pageWidthMarker,
  stripPageWidth,
  withPageWidth,
} from '../../../../src/services/conversion/shared/page-width.js'

describe('page-width', () => {
  it('pleine largeur par défaut, sans marqueur', () => {
    assert.equal(DEFAULT_PAGE_WIDTH, 'full-width')
    assert.equal(pageWidth('# T\n\ntexte'), 'full-width')
    assert.equal(pageWidthMarker(undefined), undefined)
    assert.equal(pageWidthMarker('full-width'), undefined)
  })

  it('lit le marqueur', () => {
    assert.equal(pageWidth('# T\n\n<!-- page-width: fixed -->\n\nx'), 'fixed-width')
    assert.equal(pageWidth('<!-- page-width: full -->\r\nx'), 'full-width')
    assert.equal(pageWidth('<!-- page-width: max -->'), 'max')
  })

  it('écrit le marqueur sous le H1 au pull', () => {
    assert.equal(withPageWidth('# T\n\nx\n', 'fixed-width'), '# T\n\n<!-- page-width: fixed -->\n\nx\n')
    assert.equal(withPageWidth('# T\n', 'default'), '# T\n\n<!-- page-width: fixed -->\n')
    assert.equal(withPageWidth('x', 'fixed-width'), '<!-- page-width: fixed -->\n\nx')
    assert.equal(withPageWidth('# T\n\nx', 'full-width'), '# T\n\nx')
  })

  it('aller-retour pull → publish conserve la largeur', () => {
    for (const appearance of ['fixed-width', 'max', 'full-width']) {
      assert.equal(pageWidth(withPageWidth('# T\n\nx', appearance)), appearance)
    }
  })

  it('retire le marqueur', () => {
    assert.equal(stripPageWidth('<!-- page-width: fixed -->\n\nx'), 'x')
    assert.equal(stripPageWidth('x\n\n<!-- page-width: fixed -->\ny'), 'x\n\ny')
  })

  it("n'est pas publié dans le contenu", () => {
    const {xml} = renderConfluencePage('<!-- page-width: fixed -->\n\nBonjour', {
      diagramBaseName: 'p',
      drawio: {macroName: 'drawio'},
      sourceFile: 'doc/p.md',
      imgRelPath: 'img',
    })
    assert.doesNotMatch(xml, /page-width/)
    assert.match(xml, /Bonjour/)
  })
})
