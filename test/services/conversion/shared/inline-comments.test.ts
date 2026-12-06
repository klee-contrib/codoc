import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {restoreInlineCommentMarkers} from '../../../../src/services/conversion/shared/inline-comments.js'

const mk = (ref: string, text: string) => `<ac:inline-comment-marker ac:ref="${ref}">${text}</ac:inline-comment-marker>`

describe('restoreInlineCommentMarkers', () => {
  it('remet le marqueur autour du même texte', () => {
    const r = restoreInlineCommentMarkers('<p>Un texte ici</p>', `<p>Un ${mk('r1', 'texte')} ici</p>`)
    assert.equal(r.xml, `<p>Un ${mk('r1', 'texte')} ici</p>`)
    assert.deepEqual(r.restored, ['r1'])
    assert.deepEqual(r.lost, [])
  })

  it('compare le texte décodé (entités ≠ caractères)', () => {
    const r = restoreInlineCommentMarkers('<p>Une d&eacute;cision</p>', `<p>Une ${mk('r1', 'décision')}</p>`)
    assert.equal(r.xml, `<p>Une ${mk('r1', 'd&eacute;cision')}</p>`)
  })

  it('départage un texte répété par son contexte', () => {
    const r = restoreInlineCommentMarkers(
      '<p>avant oui</p><p>après oui</p>',
      `<p>avant oui</p><p>après ${mk('r1', 'oui')}</p>`,
    )
    assert.equal(r.xml, `<p>avant oui</p><p>après ${mk('r1', 'oui')}</p>`)
  })

  it('texte disparu → commentaire perdu', () => {
    const r = restoreInlineCommentMarkers('<p>Autre chose</p>', `<p>${mk('r1', 'texte')}</p>`)
    assert.equal(r.xml, '<p>Autre chose</p>')
    assert.deepEqual(r.lost, ['r1'])
  })

  it('retrouve un texte en gras (marqueur posé dans le gras)', () => {
    const r = restoreInlineCommentMarkers('<p>a <strong>gras</strong> b</p>', `<p>a ${mk('r1', '<strong>gras</strong>')} b</p>`)
    assert.equal(r.xml, `<p>a <strong>${mk('r1', 'gras')}</strong> b</p>`)
  })

  it('englobe plusieurs balises quand la plage est équilibrée', () => {
    const r = restoreInlineCommentMarkers('<p>un <strong>deux</strong> trois</p>', `<p>${mk('r1', 'un <strong>deux</strong> trois')}</p>`)
    assert.equal(r.xml, `<p>${mk('r1', 'un <strong>deux</strong> trois')}</p>`)
  })

  it('ignore une plage non équilibrée', () => {
    const r = restoreInlineCommentMarkers('<p>un <strong>deux</strong> trois</p>', `<p>${mk('r1', 'un deux')} trois</p>`)
    assert.deepEqual(r.lost, ['r1'])
  })

  it('élargit aux balises en ligne qui entourent le texte (libellé de lien riche)', () => {
    const body = '<strong>A-1</strong> - <em>titre</em>'
    const link = (b: string) => `<ac:link><ri:page ri:content-title="P" /><ac:link-body>${b}</ac:link-body></ac:link>`
    const r = restoreInlineCommentMarkers(`<p>Voir ${link(body)} ici</p>`, `<p>Voir ${mk('r1', link(body))} ici</p>`)
    assert.equal(r.xml, `<p>Voir ${link(mk('r1', body))} ici</p>`)
  })

  it("n'élargit jamais au-delà d'un bloc", () => {
    const r = restoreInlineCommentMarkers('<p><strong>a</strong></p><p>b</p>', `<p>${mk('r1', 'a b')}</p>`)
    assert.deepEqual(r.lost, ['r1'])
  })

  it("n'ancre jamais dans du CDATA ni un paramètre de macro", () => {
    const r = restoreInlineCommentMarkers(
      '<ac:structured-macro ac:name="code"><ac:parameter ac:name="title">cible</ac:parameter><ac:plain-text-body><![CDATA[cible]]></ac:plain-text-body></ac:structured-macro>',
      `<p>${mk('r1', 'cible')}</p>`,
    )
    assert.deepEqual(r.lost, ['r1'])
  })

  it('ne duplique pas une ref déjà présente', () => {
    const xml = `<p>${mk('r1', 'texte')}</p>`
    const r = restoreInlineCommentMarkers(xml, xml)
    assert.equal(r.xml, xml)
    assert.deepEqual(r.restored, [])
  })

  it('plusieurs marqueurs dans le même paragraphe', () => {
    const r = restoreInlineCommentMarkers('<p>un deux trois</p>', `<p>${mk('a', 'un')} deux ${mk('b', 'trois')}</p>`)
    assert.equal(r.xml, `<p>${mk('a', 'un')} deux ${mk('b', 'trois')}</p>`)
  })

  it("à nombre d'occurrences égal, garde le rang même si le contexte voisin a changé", () => {
    // Contexte du 2ᵉ « OGPC » réécrit côté publish (cellules) : le contexte seul choisirait le 1er.
    const r = restoreInlineCommentMarkers(
      '<table><tr><th>OGPC</th><th>Code</th></tr><tr><td>Vers OGPC</td></tr></table>',
      `<table><tr><th>OGPC Code</th></tr><tr><td>Vers ${mk('r1', 'OGPC')}</td></tr></table>`,
    )
    assert.match(r.xml, new RegExp(`<td>Vers ${mk('r1', 'OGPC')}</td>`))
  })
})
