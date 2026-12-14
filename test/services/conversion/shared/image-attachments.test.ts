import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {
  attachmentNameForImage,
  crossPageAttachments,
  embeddedAttachmentFilenames,
  localAttachmentFilename,
  localAttachmentNames,
  sanitizeAttachmentFilename,
} from '../../../../src/services/conversion/shared/image-attachments.js'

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

describe('sanitizeAttachmentFilename (limite de chemin git)', () => {
  const blob =
    '1b8185e9-c512-4b13-868c-b2c8d35ce3c9#media-blob-url=true&id=97b0c0e9-0793-4b68-b2fb-7d137648889e&contextId=656848&collection=contentId-123.png'

  it('tronque à 80 caractères avec un hash stable, extension conservée', () => {
    const name = sanitizeAttachmentFilename(blob)
    assert.equal(name.length, 80)
    assert.match(name, /^1b8185e9-c512-4b13-868c-b2c8d35ce3c9#media-blob-url=true&id=.*-[0-9a-f]{8}\.png$/)
    assert.equal(sanitizeAttachmentFilename(blob), name)
    assert.notEqual(sanitizeAttachmentFilename(blob.replace('123', '124')), name)
  })

  it('laisse intacts les noms courts', () => {
    assert.equal(sanitizeAttachmentFilename('schema.png'), 'schema.png')
  })

  it('media card : nom local court `media-<hash>.png`, stable', () => {
    const cdn = 'cdn?allowAnimated=true&client=927e15d2-d889-465e-9791-d8f136206554&collection=contentId-4135682052&height=125&max-age=2592000'
    const local = localAttachmentFilename(cdn, true)
    assert.match(local, /^media-[0-9a-f]{8}\.png$/)
    assert.equal(localAttachmentFilename(cdn, true), local)
    assert.notEqual(localAttachmentFilename(cdn.replace('125', '126'), true), local)
    assert.equal(attachmentNameForImage(local, cdn), cdn)
  })

  it('media card : reconnaît encore le nom tronqué à 80 caractères (`cdn_…-<hash>.png`)', () => {
    const cdn = 'cdn?allowAnimated=true&client=927e15d2-d889-465e-9791-d8f136206554&collection=contentId-4135682052&height=125&max-age=2592000'
    const old = localAttachmentNames(cdn).find((n) => n.startsWith('cdn_') && n.length <= 84)
    assert.ok(old)
    assert.equal(attachmentNameForImage(old, cdn), cdn)
  })

  it("reconnaît encore les noms tirés avec l'ancienne limite de 120 caractères", () => {
    const cdn = `cdn?${'x'.repeat(150)}`
    const legacy = localAttachmentNames(cdn).find((n) => n.length > 120)
    assert.ok(legacy)
    assert.equal(attachmentNameForImage(legacy, cdn), cdn)
  })
})
