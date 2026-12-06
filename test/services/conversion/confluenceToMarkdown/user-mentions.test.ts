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

describe('fidélité du pull (audit OG3P)', () => {
  const roundTrip = (xml: string) => convertMarkdownToConfluence(confluenceStorageToMarkdown(xml), {})

  it('échappe un texte en forme de balise et le republie en texte', () => {
    const md = confluenceStorageToMarkdown('<p>&lt;typefichier&gt; = 0B</p>')
    assert.equal(md, '\\<typefichier> = 0B')
    assert.match(convertMarkdownToConfluence(md, {}), /&lt;typefichier&gt; = 0B/)
  })

  it('garde le lien du corps d\'une tâche', () => {
    const xml = '<ac:task-list><ac:task><ac:task-id>1</ac:task-id><ac:task-status>incomplete</ac:task-status>' +
      '<ac:task-body><span class="placeholder-inline-tasks"><a href="https://gitlab.exemple.fr/x">ticket</a></span></ac:task-body></ac:task></ac:task-list>'
    assert.equal(confluenceStorageToMarkdown(xml), '- [ ] [ticket](https://gitlab.exemple.fr/x)')
    assert.match(roundTrip(xml), /<ac:task-body><span class="placeholder-inline-tasks"><a href="https:\/\/gitlab.exemple.fr\/x">ticket<\/a>/)
  })

  it('garde la légende d\'une image et sa mise en forme (titre markdown)', () => {
    const xml = '<ac:image ac:align="center" ac:layout="center"><ri:attachment ri:filename="a.png" />' +
      '<ac:caption ac:local-id="c1"><p>Vue <u>du "lot"</u> <b>&lt;1&gt;</b> <code>x</code></p></ac:caption></ac:image>'
    assert.equal(confluenceStorageToMarkdown(xml, 'img'), '![a.png](img/a.png "Vue <u>du \\"lot\\"</u> <strong><1></strong> <code>x</code>")')
    assert.match(roundTrip(xml), /<ac:caption><p>Vue <u>du "lot"<\/u> <strong>&lt;1&gt;<\/strong> <code>x<\/code><\/p><\/ac:caption><\/ac:image>/)
  })

  it('garde distinctes deux listes côte à côte (puce alternée)', () => {
    const xml = '<ul><li>a</li></ul><ul><li>b</li></ul><ul><li>c</li></ul><ol><li>x</li></ol><ol start="2"><li>y</li></ol>'
    assert.equal(confluenceStorageToMarkdown(xml), '-   a\n\n*   b\n\n-   c\n\n1.  x\n\n2)  y')
    assert.equal((roundTrip(xml).match(/<ul>/g) ?? []).length, 3)
    assert.equal((roundTrip(xml).match(/<ol\b/g) ?? []).length, 2)
  })

  it('garde une tâche vide', () => {
    const task = (id: string, body: string, status = 'incomplete') =>
      `<ac:task><ac:task-id>${id}</ac:task-id><ac:task-status>${status}</ac:task-status><ac:task-body>${body}</ac:task-body></ac:task>`
    const empty = '<ac:task><ac:task-id>2</ac:task-id><ac:task-status>complete</ac:task-status></ac:task>'
    const xml = `<ac:task-list>${task('1', 'a')}${empty}${task('3', 'c')}</ac:task-list>`
    assert.equal(confluenceStorageToMarkdown(xml), '- [ ] a\n- [x]\n- [ ] c')
    const back = roundTrip(xml)
    assert.equal((back.match(/<ac:task>/g) ?? []).length, 3)
    assert.match(back, /<ac:task-status>complete<\/ac:task-status>\s*<\/ac:task>/)
  })
})

describe('largeur des blocs (suffixe `{mode px}`)', () => {
  const roundTrip = (xml: string) => convertMarkdownToConfluence(confluenceStorageToMarkdown(xml), {})
  const param = (name: string, value: string) => `<ac:parameter ac:name="${name}">${value}</ac:parameter>`

  it('bloc de code', () => {
    const xml = `<ac:structured-macro ac:name="code">${param('language', 'bash')}${param('breakoutMode', 'wide')}${param('breakoutWidth', '760')}` +
      '<ac:plain-text-body><![CDATA[ls]]></ac:plain-text-body></ac:structured-macro>'
    assert.equal(confluenceStorageToMarkdown(xml), '```bash {wide 760}\nls\n```')
    assert.match(roundTrip(xml), /"language">bash<\/ac:parameter>\s*<ac:parameter ac:name="breakoutMode">wide<\/ac:parameter>\s*<ac:parameter ac:name="breakoutWidth">760</)
  })

  it('panneau et bloc dépliable', () => {
    const info = `<ac:structured-macro ac:name="info">${param('title', 'T')}${param('breakoutMode', 'full-width')}<ac:rich-text-body><p>a</p></ac:rich-text-body></ac:structured-macro>`
    assert.match(confluenceStorageToMarkdown(info), /^> \[info T\] \{full-width\}\n/)
    assert.match(roundTrip(info), /"title">T<\/ac:parameter>\s*<ac:parameter ac:name="breakoutMode">full-width</)
    const expand = `<ac:structured-macro ac:name="expand" data-layout="wide">${param('title', 'E')}${param('breakoutWidth', '1800')}<ac:rich-text-body><p>b</p></ac:rich-text-body></ac:structured-macro>`
    assert.match(confluenceStorageToMarkdown(expand), /^> \[expand E\] \{wide 1800\}\n/)
    assert.match(roundTrip(expand), /<ac:structured-macro ac:name="expand" data-layout="wide">\s*<ac:parameter ac:name="title">E<\/ac:parameter>\s*<ac:parameter ac:name="breakoutWidth">1800</)
  })

  it('séparateur', () => {
    const xml = '<hr local-id="h" data-layout="wide" data-width="760" /><p>c</p><hr/>'
    assert.equal(confluenceStorageToMarkdown(xml), '--- {wide 760}\n\nc\n\n---')
    assert.match(roundTrip(xml), /^<hr data-layout="wide" data-width="760" \/>\s*<p>c<\/p>\s*<hr\/>$/)
  })
})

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
    assert.equal(md, '[@A\\] & \\<B>](user:id1)')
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
