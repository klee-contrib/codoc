import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {confluenceStorageToMarkdown} from '../../../../src/services/conversion/confluenceToMarkdown/index.js'
import {convertMarkdownToConfluence} from '../../../../src/services/conversion/markdownToConfluence/index.js'
import {compactTables, expandTables, markTableFragments} from '../../../../src/services/conversion/shared/table-compact.js'

const BASE = 'https://example.atlassian.net/wiki'
const TABLE_ID = '960103af-fb2e-4262-95bc-d72e5f9f9e6f'
const mark = (attrs: string) => `<ac:adf-fragment-mark><ac:adf-fragment-mark-detail ${attrs} /></ac:adf-fragment-mark>`
const table = (attrs: string) =>
  `<table data-layout="align-start" ac:local-id="t1">${mark(attrs)}<colgroup><col style="width: 100.0px;" /><col style="width: 80.0px;" /></colgroup>`
  + '<tbody><tr><th><p>Mois</p></th><th><p>Total</p></th></tr><tr><td><p>Janv.</p></td><td><p>12</p></td></tr></tbody></table>'
// Graphique Confluence (extension ADF) alimenté par le tableau `TABLE_ID`.
const chartNode = (withMark: boolean) =>
  '<ac:adf-node type="extension"><ac:adf-attribute key="extension-type">com.atlassian.chart</ac:adf-attribute>'
  + '<ac:adf-attribute key="extension-key">chart:default</ac:adf-attribute>'
  + '<ac:adf-attribute key="parameters"><ac:adf-parameter key="chart-type">LINE</ac:adf-parameter>'
  + '<ac:adf-parameter key="show-points" type="boolean">true</ac:adf-parameter></ac:adf-attribute>'
  + '<ac:adf-attribute key="local-id">c1</ac:adf-attribute>'
  + `<ac:adf-mark key="data-consumer"><ac:adf-data-consumer-source>${TABLE_ID}</ac:adf-data-consumer-source></ac:adf-mark>`
  + (withMark ? mark('name="Chart 1" local-id="81c3eb97-265b-4ed2-b8b2-31d3cf639f44"') : '')
  + '</ac:adf-node>'
const CHART = `<ac:adf-extension>${chartNode(true)}<ac:adf-fallback>${chartNode(false)}</ac:adf-fallback></ac:adf-extension>`
const pull = (xml: string) => confluenceStorageToMarkdown(xml, 'img', BASE)

describe('graphique Confluence alimenté par un tableau', () => {
  it('pull → publish : graphique intact, marque de fragment du tableau restaurée', () => {
    const md = pull(table(`name="Table 2" local-id="${TABLE_ID}"`) + CHART)
    assert.match(md, new RegExp(`<table data-layout="align-start" data-fragment="${TABLE_ID}" data-fragment-name="Table 2" data-widths="100 80">`))
    const xml = convertMarkdownToConfluence(md)
    assert.ok(xml.includes(CHART), 'extension du graphique republiée à l’identique')
    assert.ok(xml.includes(`<table data-layout="align-start">${mark(`name="Table 2" local-id="${TABLE_ID}"`)}\n<colgroup>`))
    assert.equal(pull(xml), md)
  })

  it('marque sans nom', () => {
    const md = pull(table(`local-id="${TABLE_ID}"`))
    assert.match(md, new RegExp(`data-fragment="${TABLE_ID}"`))
    assert.doesNotMatch(md, /data-fragment-name/)
    assert.ok(convertMarkdownToConfluence(md).includes(mark(`local-id="${TABLE_ID}"`)))
  })

  it('markTableFragments / expandTables : aller-retour', () => {
    const html = `<table>${mark(`name="T" local-id="${TABLE_ID}"`)}<tbody><tr><td>x</td></tr></tbody></table>`
    const compact = compactTables(markTableFragments(html))
    assert.equal(compact, `<table data-fragment="${TABLE_ID}" data-fragment-name="T"><tr><td>x</td></tr></table>`)
    assert.equal(expandTables(compact).replaceAll('\n', ''), html)
  })
})
