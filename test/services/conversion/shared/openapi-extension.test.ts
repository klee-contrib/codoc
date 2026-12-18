import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {confluenceStorageToMarkdown} from '../../../../src/services/conversion/confluenceToMarkdown/index.js'
import {renderConfluencePage} from '../../../../src/services/conversion/markdownToConfluence/index.js'
import {compareStorage} from '../../../../src/services/conversion/fidelity/fidelity.js'
import {
  DEFAULT_SWAGGER_EXTENSION_KEY,
  formatOpenapiOptions,
  hasFlattenedSwagger,
  isFlattenedOpenapi,
  parseOpenapiOptions,
  parseSwaggerExtension,
  swaggerExtensionXml,
} from '../../../../src/services/conversion/shared/openapi-extension.js'

const publish = (markdown: string) => renderConfluencePage(markdown, {diagramBaseName: 'p', sourceFile: 'doc/p.md'}).xml
const pull = (xml: string) => confluenceStorageToMarkdown(xml)

const YAML = [
  'openapi: 3.0.3',
  'info:',
  '  title: API - Rechercher les donn&eacute;es',
  '  version: 1.0.0',
  'paths:',
  "  '/v1/items':",
  '    get:',
  '      description: &gt;-',
  '        Renvoie les &lt;items&gt; &amp; leurs d&eacute;tails.',
].join('\n')

/** Extension telle que l'écrit l'éditeur Confluence (contexte embarqué compris). */
function storageSwagger(opts: {guest?: Record<string, string>; layout?: string; key?: string} = {}): string {
  const guest = {'doc-expansion': 'none', 'source-type': 'definition', password: '', ...opts.guest}
  const params = [
    '<ac:adf-parameter key="max-displayed-tags" />',
    '<ac:adf-parameter key="display-operation-id" type="boolean">false</ac:adf-parameter>',
    '<ac:adf-parameter key="validator-url">https://online.swagger.io/validator</ac:adf-parameter>',
    '<ac:adf-parameter key="default-model-expand-depth" type="integer">2</ac:adf-parameter>',
    ...Object.entries(guest).map(([k, v]) => (v ? `<ac:adf-parameter key="${k}">${v}</ac:adf-parameter>` : `<ac:adf-parameter key="${k}" />`)),
    `<ac:adf-parameter key="open-api-content">${YAML}</ac:adf-parameter>`,
  ].join('\n')
  const key = opts.key ?? DEFAULT_SWAGGER_EXTENSION_KEY
  const node = `<ac:adf-node type="extension">
<ac:adf-attribute key="extension-key">${key}</ac:adf-attribute>
<ac:adf-attribute key="extension-type">com.atlassian.ecosystem</ac:adf-attribute>
<ac:adf-attribute key="parameters">
<ac:adf-parameter key="layout">extension</ac:adf-parameter>
<ac:adf-parameter key="guest-params">
${params}
</ac:adf-parameter>
<ac:adf-parameter key="forge-environment">PRODUCTION</ac:adf-parameter>
<ac:adf-parameter key="embedded-macro-context">
<ac:adf-parameter key="cloud-id">5eed45cb</ac:adf-parameter>
<ac:adf-parameter key="context-ids"><ac:adf-parameter-value>ari:cloud:confluence:x</ac:adf-parameter-value></ac:adf-parameter>
</ac:adf-parameter>
<ac:adf-parameter key="local-id">09e10d93-5cba-42d3-a318-4f445b52f58e</ac:adf-parameter>
<ac:adf-parameter key="extension-id">ari:cloud:ecosystem::extension/${key}</ac:adf-parameter>
<ac:adf-parameter key="extension-title">Open API (Swagger) Integration for Confluence</ac:adf-parameter>
</ac:adf-attribute>
<ac:adf-attribute key="text">Open API (Swagger) Integration for Confluence</ac:adf-attribute>
<ac:adf-attribute key="layout">${opts.layout ?? 'default'}</ac:adf-attribute>
<ac:adf-attribute key="local-id">09e10d93-5cba-42d3-a318-4f445b52f58e</ac:adf-attribute>
</ac:adf-node>`
  return `<ac:adf-extension>\n${node}\n<ac:adf-fallback>\n${node}\n</ac:adf-fallback>\n</ac:adf-extension>`
}

const EXPECTED_YAML = [
  'openapi: 3.0.3',
  'info:',
  '  title: API - Rechercher les données',
  '  version: 1.0.0',
  'paths:',
  "  '/v1/items':",
  '    get:',
  '      description: >-',
  '        Renvoie les <items> & leurs détails.',
].join('\n')

describe('extension swagger (Open API Integration)', () => {
  it('pull : extension → bloc ```openapi avec la définition décodée', () => {
    const md = pull(`<p>Avant</p>${storageSwagger()}<p>Après</p>`)
    assert.equal(md.trim(), ['Avant', '', '```openapi', EXPECTED_YAML, '```', '', 'Après'].join('\n'))
  })

  it('pull : réglages non par défaut et largeur après le langage', () => {
    const md = pull(storageSwagger({guest: {'doc-expansion': 'list', 'supported-submit-methods': 'get, post'}, layout: 'wide'}))
    assert.match(md, /^```openapi doc-expansion=list supported-submit-methods="get, post" \{wide\}$/m)
  })

  it('pull : extension avec identifiants ou réglage inconnu → préservée telle quelle', () => {
    assert.match(pull(storageSwagger({guest: {password: 'secret'}})), /data-confluence-macro=/)
    assert.match(pull(storageSwagger({guest: {'new-setting': 'x'}})), /data-confluence-macro=/)
    assert.doesNotMatch(pull(storageSwagger({guest: {password: 'secret'}})), /```openapi/)
  })

  it('pull : extension préservée avec retours à la ligne et indentation, republiée à l’identique', () => {
    const xml = storageSwagger({guest: {password: 'secret'}})
    const b64 = /data-confluence-macro="([^"]+)"/.exec(pull(xml))![1]
    const preserved = Buffer.from(b64, 'base64').toString('utf8')
    assert.ok(preserved.includes('info:\n  title:'), 'YAML porté avec ses retours à la ligne')
    assert.equal(hasFlattenedSwagger(preserved), false)
    const content = (s: string) => /key="open-api-content">([^<]*)</.exec(s)![1]
    assert.equal(content(publish(pull(xml))), content(xml))
  })

  it('définition aplatie par un ancien pull : détectée (JSON sur une ligne et YAML multiligne exclus)', () => {
    assert.equal(isFlattenedOpenapi('openapi: 3.0.3 info: title: Mon API version: 1.0.0 paths: {}'), true)
    assert.equal(isFlattenedOpenapi('swagger: "2.0" info: title: A'), true)
    assert.equal(isFlattenedOpenapi('openapi: 3.0.3\ninfo:\n  title: A'), false)
    assert.equal(isFlattenedOpenapi('{"openapi": "3.0.3", "info": {"title": "A"}}'), false)
    assert.equal(isFlattenedOpenapi(''), false)
    assert.equal(hasFlattenedSwagger(storageSwagger().replace(/\n/g, ' ')), true)
    assert.equal(hasFlattenedSwagger(storageSwagger()), false)
  })

  it('publish : bloc ```openapi → extension (nœud + repli), réglages typés', () => {
    const xml = publish(['```openapi display-operation-id=true {full-width}', EXPECTED_YAML, '```'].join('\n'))
    assert.match(xml, /^<ac:adf-extension>\n<ac:adf-node type="extension">/m)
    assert.equal(xml.match(/<ac:adf-node type="extension">/g)?.length, 2)
    assert.match(xml, /<ac:adf-parameter key="display-operation-id" type="boolean">true<\/ac:adf-parameter>/)
    assert.match(xml, /<ac:adf-parameter key="default-model-expand-depth" type="integer">2<\/ac:adf-parameter>/)
    assert.match(xml, /<ac:adf-attribute key="layout">full-width<\/ac:adf-attribute>/)
    assert.match(xml, /description: &gt;-\n {8}Renvoie les &lt;items&gt; &amp; leurs détails\./)
    assert.doesNotMatch(xml, /ac:name="code"/)
  })

  it('publish : `swagger` accepté en alias', () => {
    assert.match(publish('```swagger\nopenapi: 3.0.3\n```'), /swagger-integration/)
  })

  it('publish : blancs de fin de ligne et lignes vides du YAML conservés', () => {
    const yaml = 'a: |\n  ligne  \n\n\n  fin'
    const block = parseSwaggerExtension(publish(`\`\`\`openapi\n${yaml}\n\`\`\``))
    assert.equal(block?.content, yaml)
  })

  it('aller-retour : .md stable et page identique pour l’audit de fidélité', () => {
    const original = storageSwagger({guest: {'doc-expansion': 'full'}, layout: 'wide'})
    const md = pull(original)
    const republished = publish(md)
    assert.equal(pull(republished), md)
    assert.equal(compareStorage(original, republished).verdict, 'identical')
  })

  it('aller-retour dans une cellule de tableau (HTML gardé)', () => {
    const original = `<table><tbody><tr><td>${storageSwagger({guest: {'doc-expansion': 'list'}})}</td></tr></tbody></table>`
    const md = pull(original)
    assert.match(md, /<pre data-openapi="doc-expansion=list"><code class="language-openapi">/)
    const republished = publish(md)
    assert.equal(parseSwaggerExtension(republished.slice(republished.indexOf('<ac:adf-extension>')))?.options['doc-expansion'], 'list')
    assert.equal(pull(republished), md)
  })

  it('clé d’app non standard conservée en réglage', () => {
    const key = 'aaaa-bbbb/cccc-dddd/static/swagger-integration'
    const md = pull(storageSwagger({key}))
    assert.match(md, new RegExp(`^\`\`\`openapi extension-key=${key}$`, 'm'))
    assert.match(publish(md), new RegExp(`<ac:adf-attribute key="extension-key">${key}</ac:adf-attribute>`))
  })

  it('réglages : écriture / relecture', () => {
    const options = {'doc-expansion': 'list', url: 'https://x/a b', filter: ''}
    assert.equal(formatOpenapiOptions(options), 'doc-expansion=list url="https://x/a b" filter=""')
    assert.deepEqual(parseOpenapiOptions(formatOpenapiOptions(options)), options)
  })

  it('identifiant ADF stable d’une publication à l’autre', () => {
    const block = {content: 'openapi: 3.0.3', options: {}}
    assert.equal(swaggerExtensionXml(block), swaggerExtensionXml(block))
  })
})
