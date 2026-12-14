import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {convertMarkdownToConfluence} from '../../../../src/services/conversion/markdownToConfluence/index.js'
import {
  attachmentNameForImage,
  embeddedAttachments,
  renderAttachmentLink,
  renderAttachmentTag,
} from '../../../../src/services/conversion/shared/image-attachments.js'

const GITLAB = {baseUrl: 'https://gitlab.example.com/g/r', branch: 'main'}
const render = (md: string, imgRelPath: string) =>
  convertMarkdownToConfluence(md, {sourceFile: 'doc/a/b/page.md', imgRelPath, gitlab: GITLAB})

describe('liens vers une pièce jointe du dossier d’images', () => {
  it('media card sans extension dans un sous-dossier d’images (pull de dossier) → image pièce jointe, pas GitLab', () => {
    const xml = render('[cdn?x=1&y=2](<../../img/a/b/cdn_x=1&y=2>)', '../../img')
    assert.match(xml, /<ac:image><ri:attachment ri:filename="cdn\?x=1&amp;y=2" \/><\/ac:image>/)
    assert.doesNotMatch(xml, /gitlab/)
  })

  it('PDF dans un sous-dossier d’images → macro view-file', () => {
    const xml = render('[doc.pdf](<../../img/a/b/doc.pdf>)', '../../img')
    assert.match(xml, /ac:name="view-file"[\s\S]*ri:filename="doc.pdf"/)
  })

  it('fichier hors du dossier d’images → lien GitLab inchangé', () => {
    const xml = render('[doc.pdf](../../autre/doc.pdf)', '../../img')
    assert.match(xml, /href="https:\/\/gitlab\.example\.com\/g\/r\/-\/blob\/main\/doc\/autre\/doc\.pdf"/)
  })

  it('dossier d’images voisin du .md → sous-dossiers acceptés, remontée refusée', () => {
    assert.match(render('[doc.pdf](sub/doc.pdf)', ''), /ac:name="view-file"/)
    assert.doesNotMatch(render('[doc.pdf](../doc.pdf)', ''), /view-file/)
  })
})

describe('media card (pièce jointe image sans extension)', () => {
  it('pull : image locale suffixée .png, nom d’origine dans l’alt', () => {
    const html = renderAttachmentTag('cdn?x=1&amp;y=2', '../img', {}, true)
    assert.match(html, /^<img src="\.\.\/img\/media-[0-9a-f]{8}\.png" alt="cdn\?x=1&amp;y=2">$/)
    const [card] = embeddedAttachments('<ac:image><ri:attachment ri:filename="cdn?x=1" /></ac:image>')
    assert.equal(card.filename, 'cdn?x=1')
    assert.match(card.localFilename, /^media-[0-9a-f]{8}\.png$/)
  })

  it('publish : media card tirée sous son nom local actuel → pièce jointe sous le nom d’origine', () => {
    const local = renderAttachmentTag('cdn?x=1&amp;y=2', '../../img/a/b', {}, true).match(/src="[^"]*\/([^"/]+)"/)![1]
    const xml = render(`![cdn?x=1&y=2](<../../img/a/b/${local}>)`, '../../img')
    assert.match(xml, /<ri:attachment ri:filename="cdn\?x=1&amp;y=2" \/>/)
  })

  it('macro view-file sans extension : reste un lien, sans .png', () => {
    assert.equal(renderAttachmentTag('notes', 'img'), '<a href="img/notes">notes</a>')
  })

  it('publish : image markdown → pièce jointe sous le nom d’origine', () => {
    const xml = render('![cdn?x=1&y=2](<../../img/a/b/cdn_x=1&y=2.png>)', '../../img')
    assert.match(xml, /<ri:attachment ri:filename="cdn\?x=1&amp;y=2" \/>/)
    assert.equal(attachmentNameForImage('a.png', 'Schéma'), 'a.png')
  })
})

describe('pièces jointes : nom de fichier échappé dans le HTML produit', () => {
  it('vidéo, lien et image : `<`, `&`, `"` du nom ne cassent pas le HTML', () => {
    const name = 'a<b>&"c'
    for (const file of [`${name}.mp4`, `${name}.zip`, `${name}.png`]) {
      const html = renderAttachmentTag(file, 'img')
      assert.doesNotMatch(html, /<b>/, html)
      assert.doesNotMatch(html, /="[^"]*"c/, html)
    }
    assert.match(renderAttachmentTag(`${name}.mp4`, 'img'), />a&lt;b&gt;&amp;"c\.mp4<\/video>$/)
  })

  it('lien vers une pièce jointe : href et libellé par défaut échappés, libellé HTML conservé', () => {
    assert.equal(renderAttachmentLink('x<y>.pdf', undefined, 'img'), '<a href="img/x_y_.pdf">x&lt;y&gt;.pdf</a>')
    assert.equal(renderAttachmentLink('x.pdf', '<b>la spec</b>', 'img'), '<a href="img/x.pdf"><b>la spec</b></a>')
  })
})
