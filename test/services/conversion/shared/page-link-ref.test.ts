import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {retargetPageLinks} from '../../../../src/services/conversion/shared/page-link-ref.js'

describe('retargetPageLinks', () => {
  const titles = new Map([['CEB-002 - Création d’un CEB & co', '[DEPO] CEB-002 - Création d’un CEB & co']])

  it('redirige les liens (sans espace ou du même espace) vers le titre publié', () => {
    const xml =
      '<ac:link ac:card-appearance="inline"><ri:page ri:content-title="CEB-002 - Création d’un CEB &amp; co" /></ac:link>' +
      '<ac:link><ri:page ri:space-key="EP" ri:content-title="CEB-002 - Création d’un CEB &amp; co" /><ac:link-body>x</ac:link-body></ac:link>'
    assert.strictEqual(
      retargetPageLinks(xml, titles, 'EP'),
      '<ac:link ac:card-appearance="inline"><ri:page ri:content-title="[DEPO] CEB-002 - Création d’un CEB &amp; co" /></ac:link>' +
        '<ac:link><ri:page ri:space-key="EP" ri:content-title="[DEPO] CEB-002 - Création d’un CEB &amp; co" /><ac:link-body>x</ac:link-body></ac:link>',
    )
  })

  it("laisse les liens d'un autre espace, les titres inconnus et les images d'autres pages", () => {
    const xml =
      '<ac:link><ri:page ri:space-key="AUTRE" ri:content-title="CEB-002 - Création d’un CEB &amp; co" /></ac:link>' +
      '<ac:link><ri:page ri:content-title="Autre page" /></ac:link>' +
      '<ac:image><ri:attachment ri:filename="a.png"><ri:page ri:content-title="CEB-002 - Création d’un CEB &amp; co" /></ri:attachment></ac:image>'
    assert.strictEqual(retargetPageLinks(xml, titles, 'EP'), xml)
  })
})
