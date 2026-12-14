import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {
  attachmentStamp,
  isCompressibleImage,
  isSensitiveAttachment,
  loadImageCompressor,
  webpName,
} from '../../../src/services/jira/attachment-media.js'

describe('pièces jointes Jira : médias', () => {
  it('repère les fichiers sensibles', () => {
    for (const f of ['release.keystore', 'Store.JKS', 'cert.p12', 'key.pem', 'server.key', '.env', '.env.prod', 'id_rsa']) {
      assert.ok(isSensitiveAttachment(f), f)
    }
    for (const f of ['capture.png', 'environment.md', 'keys.txt', 'notes.env.md']) assert.ok(!isSensitiveAttachment(f), f)
  })

  it('images convertibles, marque et nom WebP', () => {
    assert.ok(isCompressibleImage('Capture.PNG'))
    assert.ok(isCompressibleImage('photo.jpeg'))
    assert.ok(!isCompressibleImage('anim.gif'))
    assert.ok(!isCompressibleImage('schema.svg'))
    assert.equal(attachmentStamp('10002'), '10002')
    assert.equal(attachmentStamp('10002', {maxWidth: 1920, quality: 80}), '10002@webp-w1920-q80')
    assert.equal(webpName('capture.v2.png'), 'capture.v2.webp')
  })

  it("sharp : réduit une capture en WebP de largeur bornée, garde ce qui ne s'allège pas", async (t) => {
    const compress = await loadImageCompressor()
    if (!compress) return t.skip('sharp indisponible')
    const sharp = (await import('sharp')).default
    const svg = '<svg width="800" height="200"><text x="10" y="100" font-size="60">Bonjour</text></svg>'
    const png = await sharp({create: {width: 3000, height: 1000, channels: 3, background: '#f4f5f7'}})
      .composite([{input: Buffer.from(svg), top: 100, left: 100}])
      .png()
      .toBuffer()

    const out = await compress(new Uint8Array(png), {maxWidth: 1920, quality: 80})

    assert.ok(out && out.length < png.length)
    const meta = await sharp(out).metadata()
    assert.equal(meta.format, 'webp')
    assert.equal(meta.width, 1920)
    assert.equal(await compress(new TextEncoder().encode('pas une image'), {maxWidth: 1920, quality: 80}), undefined)
  })
})
