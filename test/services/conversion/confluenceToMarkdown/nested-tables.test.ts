import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {confluenceStorageToMarkdown} from '../../../../src/services/conversion/confluenceToMarkdown/index.js'
import {convertMarkdownToConfluence} from '../../../../src/services/conversion/markdownToConfluence/index.js'

const BASE = 'https://example.atlassian.net/wiki'
const TABLE = '<table><tbody><tr><th><p>Clé</p></th><th><p>Valeur</p></th></tr><tr><td><p>timeout</p></td><td><p>30 s</p></td></tr></tbody></table>'
const macro = (name: string, body: string, params = '') =>
  `<ac:structured-macro ac:name="${name}" ac:schema-version="1">${params}<ac:rich-text-body>${body}</ac:rich-text-body></ac:structured-macro>`
const pull = (xml: string) => confluenceStorageToMarkdown(xml, 'img', BASE)
// Aller-retour pull → publish → pull : le .md doit être stable.
const stable = (xml: string) => {
  const md = pull(xml)
  assert.equal(pull(convertMarkdownToConfluence(md)), md)
  return md
}

describe('tableau imbriqué (pull)', () => {
  it('dans un panneau : chaque ligne du tableau garde le `> `', () => {
    const md = stable(macro('info', `<p>Avant</p>${TABLE}`) + '<p>Après</p>')
    const lines = md.slice(md.indexOf('<table>'), md.indexOf('</table>') + 8).split('\n')
    assert.ok(lines.length > 3)
    for (const line of lines.slice(1)) assert.match(line, /^> /)
    assert.match(md, /<\/table>\n\nAprès$/)
  })

  it('dans un bloc dépliable : le tableau reste dans le bloc au republish', () => {
    const md = stable(macro('expand', TABLE, '<ac:parameter ac:name="title">Détail</ac:parameter>') + '<p>Après</p>')
    const xml = convertMarkdownToConfluence(md)
    const expand = xml.slice(xml.indexOf('ac:name="expand"'), xml.indexOf('</ac:structured-macro>'))
    assert.match(expand, /<table/)
    assert.match(expand, /timeout/)
  })

  it('dans un panneau lui-même dans un bloc dépliable : préfixe `> > `', () => {
    const md = stable(macro('expand', macro('note', TABLE), '<ac:parameter ac:name="title">X</ac:parameter>'))
    assert.match(md, /^> > <tr><td>timeout<\/td><td>30 s<\/td><\/tr>$/m)
  })

  it('dans un élément de liste : lignes alignées sur le contenu de la puce', () => {
    const md = stable(`<ul><li><p>Item</p>${TABLE}</li></ul>`)
    for (const line of md.slice(md.indexOf('<table>')).split('\n').slice(1)) assert.match(line, /^ {4}</)
  })

  it('panneau dans une cellule d’un tableau cité : panneau et tableau conservés', () => {
    const cell = '<table><tbody><tr><td><ac:structured-macro ac:name="tip" ac:schema-version="1"><ac:rich-text-body><p>ok</p><p>suite</p></ac:rich-text-body></ac:structured-macro></td></tr></tbody></table>'
    const md = stable(macro('info', cell))
    assert.doesNotMatch(md, /^[^>]/m)
    assert.match(convertMarkdownToConfluence(md), /ac:name="info"[\s\S]*<table[\s\S]*ac:name="tip"[\s\S]*suite/)
  })

  it('hors citation : inchangé', () => {
    assert.match(stable(TABLE), /^<table>\n<tr><th>Clé<\/th><th>Valeur<\/th><\/tr>\n<tr><td>timeout<\/td><td>30 s<\/td><\/tr>\n<\/table>$/)
  })
})
