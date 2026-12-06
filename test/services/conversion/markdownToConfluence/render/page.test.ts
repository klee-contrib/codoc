import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {buildConfluencePage} from '../../../../../src/services/conversion/markdownToConfluence/render/page.js'

describe('buildConfluencePage', () => {
  it('ni bandeau « Généré le » ni sommaire ajoutés', () => {
    assert.equal(buildConfluencePage('<p>corps</p>'), '<p>corps</p>')
  })
})
