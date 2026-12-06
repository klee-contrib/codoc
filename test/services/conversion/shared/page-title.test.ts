import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {extractH1, stripH1, withH1} from '../../../../src/services/conversion/shared/page-title.js'

describe('page-title', () => {
  it('extractH1 : H1 en tête, lignes vides admises avant', () => {
    assert.equal(extractH1('# Titre du doc\n\ntexte'), 'Titre du doc')
    assert.equal(extractH1('\n\n#  Titre  \r\ntexte'), 'Titre')
  })

  it("extractH1 : pas de H1 ailleurs qu'en tête (ni dans un bloc de code)", () => {
    assert.equal(extractH1('intro\n\n# Plus bas'), undefined)
    assert.equal(extractH1('```bash\n# commentaire\n```'), undefined)
    assert.equal(extractH1('## Sous-titre\n'), undefined)
    assert.equal(extractH1('#\n\ntexte'), undefined)
  })

  it('stripH1 retire le H1 de tête et les lignes vides qui suivent', () => {
    assert.equal(stripH1('# T\n\n\ntexte\n\n# Autre'), 'texte\n\n# Autre')
    assert.equal(stripH1('# T'), '')
    assert.equal(stripH1('texte\n# T'), 'texte\n# T')
  })

  it('withH1 → stripH1 / extractH1 : aller-retour', () => {
    for (const body of ['', 'texte', '# Titre interne\n\ntexte']) {
      const md = withH1('[DRAFT] Mon titre', body)
      assert.equal(extractH1(md), '[DRAFT] Mon titre')
      assert.equal(stripH1(md), body)
    }
  })
})
