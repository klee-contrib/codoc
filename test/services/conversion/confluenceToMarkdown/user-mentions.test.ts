import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {
  confluenceStorageToMarkdown,
  renderMarkdown,
} from '../../../../src/services/conversion/confluenceToMarkdown/index.js'
import {convertMarkdownToConfluence} from '../../../../src/services/conversion/markdownToConfluence/index.js'
import {userAccountIds} from '../../../../src/services/conversion/shared/user-mentions.js'

const mention = (id: string) => `<ac:link><ri:user ri:account-id="${id}" ri:local-id="loc-${id}" /></ac:link>`
const noAttachment = async (): Promise<string> => {
  throw new Error('fetchAttachment ne doit pas être appelé')
}

describe('mentions utilisateur (pull)', () => {
  it('rend le nom résolu en lien user:<accountId>', () => {
    const md = confluenceStorageToMarkdown(`<p>Par ${mention('712020:a')}</p>`, undefined, undefined, new Map([['712020:a', 'Jean Dupont']]))
    assert.equal(md, 'Par [@Jean Dupont](user:712020:a)')
  })

  it('retombe sur « Utilisateur inconnu » pour un id absent de la table', () => {
    const md = confluenceStorageToMarkdown(`<p>Par ${mention('712020:z')}</p>`, undefined, undefined, new Map([['712020:a', 'Jean']]))
    assert.equal(md, 'Par [@Utilisateur inconnu](user:712020:z)')
  })

  it('échappe les noms contenant ], & ou <', () => {
    const md = confluenceStorageToMarkdown(`<p>${mention('id1')}</p>`, undefined, undefined, new Map([['id1', 'A] & <B>']]))
    assert.equal(md, '[@A\\] & <B>](user:id1)')
    // Le nom ne doit pas casser le lien : le publish retrouve bien la mention.
    assert.match(convertMarkdownToConfluence(md, {}), /<ri:user ri:account-id="id1" \/>/)
  })

  it('laisse intacte une mention dans une macro préservée (round-trip de la macro)', () => {
    const xml = `<ac:structured-macro ac:name="profile-picture"><ac:parameter ac:name="User">${mention('id1')}</ac:parameter></ac:structured-macro>`
    const md = confluenceStorageToMarkdown(xml)
    assert.doesNotMatch(md, /user:id1/)
    assert.match(md, /data-confluence-macro=/)
  })
})

describe('mentions utilisateur dans une table HTML brute (publish)', () => {
  it('reconvertit <a href="user:…"> en <ri:user>, quel que soit le libellé', () => {
    const xml = `<table><tbody><tr><td><p>Par ${mention('712020:a')}</p></td></tr></tbody></table>`
    const md = confluenceStorageToMarkdown(xml, undefined, undefined, new Map([['712020:a', 'Jean <Dupont>']]))
    assert.match(md, /<a href="user:712020:a">@Jean &lt;Dupont&gt;<\/a>/)
    const back = convertMarkdownToConfluence(md, {})
    assert.match(back, /Par <ac:link><ri:user ri:account-id="712020:a" \/><\/ac:link>/)
    assert.doesNotMatch(back, /href="user:/)
  })

  it('laisse intacts les liens ordinaires de la table', () => {
    const back = convertMarkdownToConfluence('<table><tbody><tr><td><a href="https://x.test/user:1">lien</a></td></tr></tbody></table>', {})
    assert.match(back, /<a href="https:\/\/x\.test\/user:1">lien<\/a>/)
  })
})

describe('userAccountIds', () => {
  it('renvoie les ids distincts dans l’ordre d’apparition', () => {
    assert.deepEqual(userAccountIds(`${mention('b')}${mention('a')}${mention('b')}`), ['b', 'a'])
  })
})

describe('renderMarkdown + fetchUserName', () => {
  it('appelle le fetcher une fois par id distinct et rend les noms', async () => {
    const calls: string[] = []
    const md = await renderMarkdown(`<p>${mention('a')} ${mention('b')} ${mention('a')}</p>`, {
      fetchAttachment: noAttachment,
      fetchUserName: async (id) => {
        calls.push(id)
        return id === 'a' ? 'Alice' : 'Bob'
      },
    })
    assert.deepEqual(calls.sort(), ['a', 'b'])
    assert.equal(md, '[@Alice](user:a) [@Bob](user:b) [@Alice](user:a)')
  })

  it('ne fait pas échouer le pull si une résolution échoue ou renvoie vide', async () => {
    const md = await renderMarkdown(`<p>${mention('ok')} ${mention('ko')} ${mention('vide')}</p>`, {
      fetchAttachment: noAttachment,
      fetchUserName: async (id) => {
        if (id === 'ko') throw new Error('HTTP 404')
        return id === 'ok' ? 'Alice' : undefined
      },
    })
    assert.equal(md, '[@Alice](user:ok) [@Utilisateur inconnu](user:ko) [@Utilisateur inconnu](user:vide)')
  })

  it('sans fetchUserName : toutes les mentions sont « Utilisateur inconnu »', async () => {
    const md = await renderMarkdown(`<p>${mention('a')}</p>`, {fetchAttachment: noAttachment})
    assert.equal(md, '[@Utilisateur inconnu](user:a)')
  })
})
