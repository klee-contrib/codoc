import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import type {AdfNode} from '../../../../src/clients/jira/jira-types.js'
import {adfToMarkdown, escapeText} from '../../../../src/services/conversion/adfToMarkdown/index.js'

const doc = (...content: AdfNode[]): AdfNode => ({type: 'doc', content})
const p = (...content: AdfNode[]): AdfNode => ({type: 'paragraph', content})
const t = (text: string, ...marks: NonNullable<AdfNode['marks']>[]): AdfNode => ({type: 'text', text, marks: marks.flat()})
const mark = (type: string, attrs?: Record<string, unknown>) => [{type, attrs}]
const li = (...content: AdfNode[]): AdfNode => ({type: 'listItem', content})
const bullets = (...items: AdfNode[]): AdfNode => ({type: 'bulletList', content: items})

describe('adfToMarkdown : texte et marques', () => {
  it('rend les marques et fusionne les nœuds voisins de mêmes marques', () => {
    const md = adfToMarkdown(
      doc(p(t('a ', mark('strong')), t('b', mark('strong')), t(' '), t('c', mark('em')), t(' '), t('d', mark('code')), t(' '), t('e', mark('strike')))),
    )
    assert.equal(md, '**a b** *c* `d` ~~e~~')
  })

  it('rend un lien, et un lien vers un ticket via issueHref', () => {
    const link = (href: string) => mark('link', {href})
    const md = adfToMarkdown(
      doc(p(t('site', link('https://ex.com')), t(' '), t('DEP-1', link('https://x.atlassian.net/browse/DEP-1')))),
      {jiraBaseUrl: 'https://x.atlassian.net', issueHref: (k) => `${k}.md`},
    )
    assert.equal(md, '[site](https://ex.com) [DEP-1](DEP-1.md)')
  })

  it("n'échappe pas les identifiants snake_case mais protège les débuts de ligne", () => {
    assert.equal(adfToMarkdown(doc(p(t('ma_variable_x')))), 'ma_variable_x')
    assert.equal(adfToMarkdown(doc(p(t('# pas un titre')))), '\\# pas un titre')
    assert.equal(adfToMarkdown(doc(p(t('1. pas une liste')))), '1\\. pas une liste')
    assert.equal(escapeText('a*b [c]'), 'a\\*b \\[c\\]')
  })

  it('rend les retours à la ligne forcés', () => {
    assert.equal(adfToMarkdown(doc(p(t('a'), {type: 'hardBreak'}, t('b')))), 'a\\\nb')
  })

  it('rend mention, date, statut et emoji', () => {
    const md = adfToMarkdown(
      doc(
        p(
          {type: 'mention', attrs: {id: 'abc', text: '@Jean Dupont'}},
          t(' '),
          {type: 'date', attrs: {timestamp: String(Date.UTC(2026, 2, 5))}},
          t(' '),
          {type: 'emoji', attrs: {shortName: ':smile:', text: '😄'}},
        ),
      ),
    )
    assert.equal(md, '[@Jean Dupont](user:abc) 2026-03-05 😄')
    const mention = doc(p({type: 'mention', attrs: {id: 'abc', text: '@Jean Dupont'}}))
    assert.equal(adfToMarkdown(mention, {plainMentions: true}), '@Jean Dupont')
    const status = adfToMarkdown(doc(p({type: 'status', attrs: {text: 'en cours', color: 'blue'}})))
    assert.match(status, /^<span data-confluence-status="Blue"[^>]*>EN COURS<\/span>$/)
  })
})

describe('adfToMarkdown : blocs', () => {
  it('rend titres, citation, règle et bloc de code', () => {
    const md = adfToMarkdown(
      doc(
        {type: 'heading', attrs: {level: 2}, content: [t('Titre')]},
        {type: 'blockquote', content: [p(t('cité'))]},
        {type: 'rule'},
        {type: 'codeBlock', attrs: {language: 'ts'}, content: [t('const a = `x`\n```')]},
      ),
    )
    assert.equal(md, '## Titre\n\n> cité\n\n---\n\n````ts\nconst a = `x`\n```\n````')
  })

  it('décale les titres de headingOffset, plafonné à 6', () => {
    const heading = (level: number) => ({type: 'heading', attrs: {level}, content: [t(`h${level}`)]})
    assert.equal(adfToMarkdown(doc(heading(1), heading(5)), {headingOffset: 2}), '### h1\n\n###### h5')
  })

  it('rend listes imbriquées et numérotées', () => {
    const md = adfToMarkdown(
      doc(
        bullets(li(p(t('a')), bullets(li(p(t('a1'))))), li(p(t('b')))),
        {type: 'orderedList', attrs: {order: 3}, content: [li(p(t('x'))), li(p(t('y')))]},
      ),
    )
    assert.equal(md, '- a\n  - a1\n- b\n\n3. x\n4. y')
  })

  it('rend les listes de tâches', () => {
    const task = (state: string, text: string): AdfNode => ({type: 'taskItem', attrs: {state}, content: [t(text)]})
    const md = adfToMarkdown(doc({type: 'taskList', content: [task('DONE', 'fait'), task('TODO', 'à faire')]}))
    assert.equal(md, '- [x] fait\n- [ ] à faire')
  })

  it('rend panneaux et blocs dépliables', () => {
    const md = adfToMarkdown(
      doc(
        {type: 'panel', attrs: {panelType: 'warning'}, content: [p(t('attention'))]},
        {type: 'expand', attrs: {title: 'Plus'}, content: [p(t('caché'))]},
      ),
    )
    assert.match(md, /^> \[warning\]\n> attention\n\n> \[expand Plus\]\n> caché$/)
  })

  it('rend un tableau simple en GFM, un tableau complexe en HTML', () => {
    const cell = (type: string, ...content: AdfNode[]): AdfNode => ({type, content})
    const row = (...cells: AdfNode[]): AdfNode => ({type: 'tableRow', content: cells})
    const simple = adfToMarkdown(
      doc({
        type: 'table',
        content: [row(cell('tableHeader', p(t('A'))), cell('tableHeader', p(t('B')))), row(cell('tableCell', p(t('1|2'))), cell('tableCell', p(t('3'))))],
      }),
    )
    assert.equal(simple, '| A | B |\n| --- | --- |\n| 1\\|2 | 3 |')

    const complex = adfToMarkdown(
      doc({type: 'table', content: [row(cell('tableCell', bullets(li(p(t('x')))), p(t('y'))))]}),
    )
    assert.match(complex, /^<table>/)
    assert.match(complex, /- x/)
  })

  it('rend média avec et sans lien, et carte de ticket', () => {
    const media = (alt: string): AdfNode => ({
      type: 'mediaSingle',
      content: [{type: 'media', attrs: {id: 'uuid', type: 'file', alt}}],
    })
    const href = (a: {alt?: string}) => (a.alt === 'capture.png' ? `attachments/${a.alt}` : undefined)
    const md = adfToMarkdown(
      doc(media('capture.png'), media('absent.pdf'), p({type: 'inlineCard', attrs: {url: 'https://x.atlassian.net/browse/DEP-2'}})),
      {jiraBaseUrl: 'https://x.atlassian.net', mediaHref: href, issueHref: (k) => `../DEP/${k}.md`},
    )
    assert.equal(md, '![capture.png](attachments/capture.png)\n\n📎 absent.pdf\n\n[DEP-2](../DEP/DEP-2.md)')
  })

  it('renvoie une chaîne vide pour un document absent', () => {
    assert.equal(adfToMarkdown(undefined), '')
    assert.equal(adfToMarkdown(doc()), '')
  })
})
