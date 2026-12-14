import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {
  canonicalHighlight,
  compactHighlight,
  compactTables,
  expandHighlight,
  expandTables,
} from '../../../../src/services/conversion/shared/table-compact.js'

const FULL =
  '<table data-layout="default"><colgroup><col style="width: 226.0px;" /><col style="width: 50.5px;" /></colgroup>'
  + '<tbody><tr><td data-highlight-colour="var(--ds-surface, #FFFFFF)">a</td><td data-highlight-colour="#fffae6">b</td></tr></tbody></table>'

describe('compactTables / expandTables', () => {
  it('compacte colgroup, couleurs et tbody seul', () => {
    assert.equal(
      compactTables(FULL),
      '<table data-layout="default" data-widths="226 50.5"><tr><td data-bg="surface #FFFFFF">a</td><td data-bg="#fffae6">b</td></tr></table>',
    )
  })

  it('aller-retour sans perte', () => {
    assert.equal(expandTables(compactTables(FULL)).replaceAll('\n', ''), FULL)
  })

  it('largeur en px entier gardée telle quelle', () => {
    const html = '<table><colgroup><col style="width: 120px;" /></colgroup><tbody><tr><td>x</td></tr></tbody></table>'
    assert.match(compactTables(html), /data-widths="120px"/)
    assert.match(expandTables(compactTables(html)), /<col style="width: 120px;" \/>/)
  })

  it('colgroup non compactable (unité autre que px) conservé', () => {
    const html = '<table><colgroup><col style="width: 20%;" /></colgroup><tbody><tr><td>x</td></tr></tbody></table>'
    assert.equal(compactTables(html), '<table><colgroup><col style="width: 20%;" /></colgroup><tr><td>x</td></tr></table>')
  })

  it('tbody conservé si thead présent ou attribut', () => {
    const withHead = '<table><thead><tr><th>h</th></tr></thead><tbody><tr><td>x</td></tr></tbody></table>'
    assert.equal(compactTables(withHead), withHead)
    const withAttr = '<table><tbody class="x"><tr><td>x</td></tr></tbody></table>'
    assert.equal(compactTables(withAttr), withAttr)
  })

  it('tableaux imbriqués : chacun traité', () => {
    const html = '<table><tbody><tr><td><table><tbody><tr><td>in</td></tr></tbody></table></td></tr></tbody></table>'
    const compact = compactTables(html)
    assert.equal(compact, '<table><tr><td><table><tr><td>in</td></tr></table></td></tr></table>')
    assert.equal(expandTables(compact).replaceAll('\n', ''), html)
  })

  it('CDATA intacte', () => {
    const html = '<table><tbody><tr><td><ac:plain-text-body><![CDATA[<table><tbody><tr>1</tr></tbody></table>]]></ac:plain-text-body></td></tr></tbody></table>'
    const compact = compactTables(html)
    assert.ok(compact.includes('<![CDATA[<table><tbody><tr>1</tr></tbody></table>]]>'))
    assert.equal(expandTables(compact).replaceAll(/\n(?=<|$)/g, ''), html)
  })

  it('ancienne forme (colgroup, tbody) acceptée au publish', () => {
    assert.equal(expandTables(FULL), FULL)
  })
})

describe('couleurs de fond', () => {
  it('compactHighlight', () => {
    assert.equal(compactHighlight('#fffae6'), '#fffae6')
    assert.equal(compactHighlight('var(--ds-surface, #FFFFFF)'), 'surface #FFFFFF')
    assert.equal(compactHighlight('var(--ds-x,var(--ds-x,#f1f2f4))'), 'x #f1f2f4')
    assert.equal(compactHighlight('var(--ds-x, var(--ds-y, #fff))'), undefined)
    assert.equal(compactHighlight('red'), undefined)
  })

  it('expandHighlight', () => {
    assert.equal(expandHighlight('surface #FFFFFF'), 'var(--ds-surface, #FFFFFF)')
    assert.equal(expandHighlight('#fffae6'), '#fffae6')
  })

  it('valeur non compactable laissée en data-highlight-colour', () => {
    const html = '<table><tbody><tr><td data-highlight-colour="red">x</td></tr></tbody></table>'
    assert.match(compactTables(html), /data-highlight-colour="red"/)
  })

  it('canonicalHighlight rapproche les écritures équivalentes', () => {
    assert.equal(canonicalHighlight('var(--ds-x,var(--ds-x,#F1F2F4))'), canonicalHighlight('var(--ds-x, #f1f2f4)'))
  })
})
