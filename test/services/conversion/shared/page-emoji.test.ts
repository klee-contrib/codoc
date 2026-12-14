import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {renderConfluencePage} from '../../../../src/services/conversion/markdownToConfluence/index.js'
import {
  pageEmoji,
  pageEmojiMarker,
  stripPageEmoji,
  withPageEmoji,
} from '../../../../src/services/conversion/shared/page-emoji.js'
import {pageWidth, withPageWidth} from '../../../../src/services/conversion/shared/page-width.js'

describe('page-emoji', () => {
  it('sans emoji : ni marqueur ni valeur', () => {
    assert.equal(pageEmojiMarker(undefined), undefined)
    assert.equal(pageEmojiMarker(''), undefined)
    assert.equal(pageEmoji('# T\n\nx'), undefined)
    assert.equal(withPageEmoji('# T\n\nx', undefined), '# T\n\nx')
  })

  it('identifiant hexadécimal ↔ caractère', () => {
    assert.equal(pageEmojiMarker('1f7e2'), '<!-- page-emoji: 🟢 -->')
    assert.equal(pageEmojiMarker('1f44d-1f3fb'), '<!-- page-emoji: 👍🏻 -->')
    assert.equal(pageEmoji('# T\n\n<!-- page-emoji: 🟢 -->\n\nx'), '1f7e2')
    assert.equal(pageEmoji('<!-- page-emoji: 👍🏻 -->'), '1f44d-1f3fb')
  })

  it('emoji personnalisé gardé tel quel', () => {
    assert.equal(pageEmojiMarker('atlassian-check_mark'), '<!-- page-emoji: atlassian-check_mark -->')
    assert.equal(pageEmoji('<!-- page-emoji: atlassian-check_mark -->'), 'atlassian-check_mark')
  })

  it('écrit le marqueur sous le H1, avant celui de largeur', () => {
    const md = withPageEmoji(withPageWidth('# T\n\nx\n', 'fixed-width'), '1f7e2')
    assert.equal(md, '# T\n\n<!-- page-emoji: 🟢 -->\n\n<!-- page-width: fixed -->\n\nx\n')
    assert.equal(pageEmoji(md), '1f7e2')
    assert.equal(pageWidth(md), 'fixed-width')
    assert.equal(withPageEmoji('x', '1f7e2'), '<!-- page-emoji: 🟢 -->\n\nx')
  })

  it('retire le marqueur', () => {
    assert.equal(stripPageEmoji('<!-- page-emoji: 🟢 -->\n\nx'), 'x')
    assert.equal(stripPageEmoji('x\n\n<!-- page-emoji: 🟢 -->\ny'), 'x\n\ny')
  })

  it("n'est pas publié dans le contenu", () => {
    const {xml} = renderConfluencePage('<!-- page-emoji: 🟢 -->\n\n<!-- page-width: fixed -->\n\nBonjour', {
      diagramBaseName: 'p',
      sourceFile: 'doc/p.md',
      imgRelPath: 'img',
    })
    assert.doesNotMatch(xml, /page-emoji|page-width|🟢/)
    assert.match(xml, /Bonjour/)
  })
})
