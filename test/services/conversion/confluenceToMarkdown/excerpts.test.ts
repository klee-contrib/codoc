import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {confluenceStorageToMarkdown} from '../../../../src/services/conversion/confluenceToMarkdown/index.js'
import {unknownMacroSpans} from '../../../../src/services/conversion/confluenceToMarkdown/preprocess/preprocess.js'
import {convertMarkdownToConfluence} from '../../../../src/services/conversion/markdownToConfluence/index.js'

const BASE = 'https://example.atlassian.net/wiki'
const excerpt = (params: string, body: string) =>
  `<ac:structured-macro ac:name="excerpt" ac:schema-version="1" data-layout="default">${params}<ac:rich-text-body>${body}</ac:rich-text-body></ac:structured-macro>`
const named = (name: string) => `<ac:parameter ac:name="name">${name}</ac:parameter>`

describe('extraits (pull)', () => {
  it('convertit l’extrait en marqueurs, contenu converti', () => {
    const md = confluenceStorageToMarkdown(excerpt(named('Lire/Charger un sch&eacute;ma'), '<p>Texte <strong>gras</strong></p>'), 'img', BASE)
    assert.match(md, /<!-- excerpt:Lire\/Charger un schéma -->\n\nTexte \*\*gras\*\*\n\n<!-- \/excerpt -->/)
    assert.doesNotMatch(md, /data-confluence-macro/)
  })

  it('extrait sans nom → marqueur sans nom', () => {
    const md = confluenceStorageToMarkdown(excerpt('', '<p>a</p>'), 'img', BASE)
    assert.match(md, /<!-- excerpt -->\n\na\n\n<!-- \/excerpt -->/)
  })

  it('aller-retour : republié en macro excerpt de même nom', () => {
    const md = confluenceStorageToMarkdown(excerpt(named('Sch&eacute;mas'), '<p>a</p>'), 'img', BASE)
    const xml = convertMarkdownToConfluence(md)
    assert.match(xml, /<ac:structured-macro ac:name="excerpt"[^>]*>\s*<ac:parameter ac:name="name">Schémas<\/ac:parameter>/)
    assert.match(xml, /<ac:rich-text-body>\s*<p>a<\/p>/)
    assert.equal(confluenceStorageToMarkdown(xml, 'img', BASE), md)
  })

  it('contenu (draw.io compris) parcouru, pas préservé en bloc', () => {
    assert.deepEqual(unknownMacroSpans(excerpt(named('Diagramme'), '<p>a</p>')), [])
  })

  it('autre paramètre (hidden) ou dans un tableau → préservé tel quel', () => {
    const hidden = excerpt(`${named('x')}<ac:parameter ac:name="hidden">true</ac:parameter>`, '<p>a</p>')
    assert.match(confluenceStorageToMarkdown(hidden, 'img', BASE), /data-confluence-macro=/)
    const inTable = `<table><tbody><tr><td>${excerpt(named('x'), '<p>a</p>')}</td></tr></tbody></table>`
    assert.equal(unknownMacroSpans(inTable).length, 1)
  })
})
