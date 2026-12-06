import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {
  displayUrl,
  pageLinksToUrls,
  parsePageUrl,
  relocatePageUrls,
  urlsToPageLinks,
} from '../../../../src/services/conversion/shared/page-link-url.js'
import {renderMarkdown} from '../../../../src/services/conversion/confluenceToMarkdown/index.js'

const BASE = 'https://x.atlassian.net'
const urlFor = async ({title, spaceKey}: {title: string; spaceKey: string}) =>
  title === 'Absente' ? displayUrl(BASE, spaceKey, title) : `${BASE}/wiki/spaces/${spaceKey}/pages/42`

describe('pageLinksToUrls (pull)', () => {
  it('lien de page → URL, ancre, libellé ; espace par défaut celui de la page', async () => {
    const xml =
      '<p><ac:link ac:anchor="Mon (titre)"><ri:page ri:content-title="Spec" /><ac:link-body>la <strong>spec</strong></ac:link-body></ac:link></p>'
    assert.equal(
      await pageLinksToUrls(xml, 'EP', urlFor),
      `<p><a href="${BASE}/wiki/spaces/EP/pages/42#Mon%20%28titre%29">la <strong>spec</strong></a></p>`,
    )
  })

  it('carte → autolien ; sans libellé → titre ; introuvable → URL /display', async () => {
    const xml =
      '<ac:link ac:card-appearance="inline"><ri:page ri:space-key="AUTRE" ri:content-title="Spec" /></ac:link>' +
      '<ac:link><ri:page ri:content-title="Absente" /></ac:link>'
    const out = await pageLinksToUrls(xml, 'EP', urlFor)
    assert.equal(
      out,
      `<a href="${BASE}/wiki/spaces/AUTRE/pages/42" data-card-appearance="inline">${BASE}/wiki/spaces/AUTRE/pages/42</a>` +
        `<a href="${BASE}/wiki/display/EP/Absente">Absente</a>`,
    )
    const md = await renderMarkdown(out, {fetchAttachment: async () => undefined} as any)
    assert.match(md, new RegExp(`<${BASE}/wiki/spaces/AUTRE/pages/42>`))
    assert.match(md, /\[Absente\]\(https:\/\/x\.atlassian\.net\/wiki\/display\/EP\/Absente\)/)
  })
})

describe('parsePageUrl', () => {
  it('reconnaît les URL de page du site uniquement', () => {
    assert.deepEqual(parsePageUrl(`${BASE}/wiki/spaces/EP/pages/123/Mon+titre#A%20b`, BASE), {pageId: '123', anchor: 'A b'})
    assert.deepEqual(parsePageUrl(`${BASE}/wiki/pages/viewpage.action?spaceKey=EP&pageId=7`, BASE), {pageId: '7'})
    assert.deepEqual(parsePageUrl(`${BASE}/wiki/display/EP/Mon+titre%20%28x%29`, BASE), {spaceKey: 'EP', title: 'Mon titre (x)'})
    assert.equal(parsePageUrl('https://autre.atlassian.net/wiki/spaces/EP/pages/1', BASE), undefined)
    assert.equal(parsePageUrl(`${BASE}/wiki/spaces/EP/overview`, BASE), undefined)
    assert.equal(parsePageUrl(`${BASE}/wiki/download/attachments/1/a.png`, BASE), undefined)
  })
})

describe('urlsToPageLinks (publish)', () => {
  const resolve = async (t: any) => (t.pageId === '404' ? undefined : {title: 'Spec', spaceKey: 'EP'})

  it('page accessible → ac:link (carte pour un autolien) ; inaccessible → lien gardé', async () => {
    const url = `${BASE}/wiki/spaces/EP/pages/1#Contexte`
    const xml =
      `<p><a href="${url}">la spec</a> <a href="${url}" data-card-appearance="inline">${url}</a> ` +
      `<a href="${BASE}/wiki/spaces/X/pages/404">privée</a> <a href="https://ailleurs.io/wiki/spaces/EP/pages/1">ext</a></p>`
    assert.equal(
      await urlsToPageLinks(xml, BASE, resolve),
      '<p><ac:link ac:anchor="Contexte"><ri:page ri:space-key="EP" ri:content-title="Spec" /><ac:link-body>la spec</ac:link-body></ac:link> ' +
        '<ac:link ac:card-appearance="inline" ac:anchor="Contexte"><ri:page ri:space-key="EP" ri:content-title="Spec" /></ac:link> ' +
        `<a href="${BASE}/wiki/spaces/X/pages/404">privée</a> <a href="https://ailleurs.io/wiki/spaces/EP/pages/1">ext</a></p>`,
    )
  })

  it('ignore les sections CDATA et les cartes bloc', async () => {
    const a = `<a href="${BASE}/wiki/spaces/EP/pages/1">x</a>`
    const xml = `<ac:plain-text-body><![CDATA[${a}]]></ac:plain-text-body><a href="${BASE}/wiki/spaces/EP/pages/1" data-card-appearance="block"></a>`
    assert.equal(await urlsToPageLinks(xml, BASE, resolve), xml)
  })

  it('aller-retour : ancre encodée au pull, rendue telle quelle au publish', async () => {
    const pulled = await pageLinksToUrls('<ac:link ac:anchor="A (b)"><ri:page ri:content-title="Spec" /></ac:link>', 'EP', urlFor)
    assert.equal(
      await urlsToPageLinks(pulled, BASE, resolve),
      '<ac:link ac:anchor="A (b)"><ri:page ri:space-key="EP" ri:content-title="Spec" /><ac:link-body>Spec</ac:link-body></ac:link>',
    )
  })
})

describe('relocatePageUrls', () => {
  const A = 'https://a.atlassian.net/wiki/spaces/DA/pages/1'
  const relocate = (href: string) =>
    href.startsWith(A) ? {ref: {title: '[X] Page', spaceKey: 'IDFM', ...(href.includes('#') ? {anchor: 'Sec'} : {})}} : undefined

  it('lien avec libellé → lien de page cible, libellé gardé', () => {
    assert.equal(
      relocatePageUrls(`<a href="${A}">la page</a>`, relocate),
      '<ac:link><ri:page ri:space-key="IDFM" ri:content-title="[X] Page" /><ac:link-body>la page</ac:link-body></ac:link>',
    )
  })

  it('carte (texte = URL) → carte de page cible, ancre gardée', () => {
    assert.equal(
      relocatePageUrls(`<a href="${A}#Sec" data-card-appearance="inline">${A}#Sec</a>`, relocate),
      '<ac:link ac:card-appearance="inline" ac:anchor="Sec"><ri:page ri:space-key="IDFM" ri:content-title="[X] Page" /></ac:link>',
    )
  })

  it('nouvelle URL → href remplacé ; URL hors lot et CDATA inchangées', () => {
    const xml = `<a href="${A}">${A}</a><a href="https://a.atlassian.net/browse/DEP-1">DEP-1</a><![CDATA[<a href="${A}">x</a>]]>`
    assert.equal(
      relocatePageUrls(xml, (h) => (h === A ? {url: 'https://b.net/wiki/spaces/I/pages/9'} : undefined)),
      `<a href="https://b.net/wiki/spaces/I/pages/9" data-card-appearance="inline">https://b.net/wiki/spaces/I/pages/9</a><a href="https://a.atlassian.net/browse/DEP-1">DEP-1</a><![CDATA[<a href="${A}">x</a>]]>`,
    )
  })
})
