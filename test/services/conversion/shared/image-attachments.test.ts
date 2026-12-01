import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {crossPageAttachments, embeddedAttachmentFilenames} from '../../../../src/services/conversion/shared/image-attachments.js'

describe('embeddedAttachmentFilenames', () => {
  it('inclut les pièces jointes liées par <ac:link> (libellé texte, riche ou absent), décodées et dédupliquées', () => {
    const xml = [
      '<ac:image><ri:attachment ri:filename="photo.png" /></ac:image>',
      '<ac:link><ri:attachment ri:filename="Spec &amp; v2.pdf" /><ac:plain-text-link-body><![CDATA[la spec]]></ac:plain-text-link-body></ac:link>',
      '<ac:link><ri:attachment ri:filename="b.docx" /><ac:link-body><strong>B</strong></ac:link-body></ac:link>',
      '<ac:link><ri:attachment ri:filename="photo.png" /></ac:link>',
    ].join('')
    assert.deepEqual(embeddedAttachmentFilenames(xml), ['photo.png', 'Spec & v2.pdf', 'b.docx'])
  })

  it('ignore les liens vers une pièce jointe d’une autre page (non téléchargeable ici)', () => {
    const xml =
      '<ac:link><ri:attachment ri:filename="x.pdf"><ri:page ri:content-title="Autre" /></ri:attachment></ac:link>'
    assert.deepEqual(embeddedAttachmentFilenames(xml), [])
  })
})

describe('crossPageAttachments', () => {
  it("extrait les images jointes à une autre page (titre et espace décodés), sans les images de la page", () => {
    const xml = [
      '<ac:image ac:align="center"><ri:attachment ri:filename="a &amp; b.png" ri:version-at-save="1"><ri:page ri:content-title="S&eacute;lection d&rsquo;un forfait" ri:version-at-save="8" /></ri:attachment></ac:image>',
      '<ac:image><ri:attachment ri:filename="photo.png" /></ac:image>',
      '<ac:image><ri:attachment ri:filename="c.png"><ri:page ri:space-key="EP" ri:content-title="Autre" /></ri:attachment></ac:image>',
    ].join('')
    assert.deepEqual(crossPageAttachments(xml), [
      {filename: 'a & b.png', page: {title: 'Sélection d’un forfait'}},
      {filename: 'c.png', page: {title: 'Autre', spaceKey: 'EP'}},
    ])
    assert.deepEqual(embeddedAttachmentFilenames(xml), ['photo.png'])
  })
})
