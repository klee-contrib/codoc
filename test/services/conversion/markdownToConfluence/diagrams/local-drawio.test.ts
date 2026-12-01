import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {renderConfluencePage} from '../../../../../src/services/conversion/markdownToConfluence/index.js'
import {DrawioConfig} from '../../../../../src/types/codoc-types.js'

const drawio: DrawioConfig = {macroName: 'drawio'}
const LOCAL: Record<string, string> = {'Archi.png': '<mxfile>archi</mxfile>'}

function publish(markdown: string) {
  return renderConfluencePage(markdown, {
    diagramBaseName: 'p',
    drawio,
    sourceFile: 'doc/p.md',
    generatedAt: 'test',
    generateSummary: false,
    imgRelPath: 'img',
    readLocalDrawio: (png) => LOCAL[png],
  })
}

describe('restoreLocalDrawioDiagrams (via renderConfluencePage)', () => {
  it('image PNG avec .drawio local → macro draw.io (hors paragraphe) + pièce jointe .drawio, sans image', () => {
    const {xml, attachments} = publish('Avant\n\n![Archi.png](img/Archi.png)\n\nAprès\n')
    assert.match(xml, /<p>Avant<\/p>\s*<ac:structured-macro ac:name="drawio"/)
    assert.match(xml, /<ac:parameter ac:name="diagramName">Archi\.drawio<\/ac:parameter>/)
    assert.match(xml, /<ac:parameter ac:name="attachment">Archi\.drawio<\/ac:parameter>/)
    assert.doesNotMatch(xml, /<ac:image/)
    assert.deepEqual(attachments, [{filename: 'Archi.drawio', content: '<mxfile>archi</mxfile>'}])
  })

  it('image sans .drawio local → image inchangée', () => {
    const {xml, attachments} = publish('![photo.png](img/photo.png)\n')
    assert.match(xml, /<ac:image\b[^>]*><ri:attachment ri:filename="photo\.png" \/><\/ac:image>/)
    assert.deepEqual(attachments, [])
  })

  it('diagramme dans un tableau HTML ou au fil du texte → macro en place, pièce jointe une seule fois', () => {
    const md = '<table><tr><td><img src="img/Archi.png" alt="Archi.png"></td></tr></table>\n\nVoir ![Archi.png](img/Archi.png) ici\n'
    const {xml, attachments} = publish(md)
    assert.match(xml, /<td><ac:structured-macro ac:name="drawio"/)
    assert.match(xml, /<p>Voir <ac:structured-macro ac:name="drawio"[\s\S]*?<\/ac:structured-macro> ici<\/p>/)
    assert.equal(attachments.length, 1)
  })
})
