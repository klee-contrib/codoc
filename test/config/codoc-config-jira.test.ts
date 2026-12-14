import assert from 'node:assert/strict'
import {describe, it} from 'node:test'

import {
  DEFAULT_MAX_ATTACHMENT_BYTES,
  hasJiraIssues,
  parseJiraConfig,
  parseSize,
  resolveJiraBaseUrl,
  resolveJiraCredentials,
} from '../../src/config/codoc-config-jira.js'
import type {RawCodocConfig} from '../../src/config/codoc-config-raw.js'

const ISSUES = [{codocId: 'f3a9', jql: 'project = DEP', path: 'jira'}]

describe('parseSize', () => {
  it('accepte octets et unités KB/MB/GB, casse et espace indifférents', () => {
    assert.equal(parseSize(2048), 2048)
    assert.equal(parseSize('2048'), 2048)
    assert.equal(parseSize('5MB'), 5 * 1024 * 1024)
    assert.equal(parseSize('1.5 kb'), 1536)
    assert.equal(parseSize('1GB'), 1024 ** 3)
  })

  it('refuse une unité inconnue', () => {
    assert.throws(() => parseSize('5 Mo'), /Taille invalide/)
    assert.throws(() => parseSize('-1'), /Taille invalide/)
  })
})

describe('resolveJiraBaseUrl', () => {
  it('prend jira.baseUrl sans / final', () => {
    assert.equal(resolveJiraBaseUrl({jira: {baseUrl: 'https://x.atlassian.net/'}}), 'https://x.atlassian.net')
  })

  it("se replie sur l'unique environnement Atlassian", () => {
    const raw: RawCodocConfig = {atlassian: {environments: {prod: {baseUrl: 'https://y.atlassian.net'}}}}
    assert.equal(resolveJiraBaseUrl(raw), 'https://y.atlassian.net')
  })

  it("n'en déduit rien avec plusieurs environnements", () => {
    const raw: RawCodocConfig = {
      atlassian: {environments: {a: {baseUrl: 'https://a.atlassian.net'}, b: {baseUrl: 'https://b.atlassian.net'}}},
    }
    assert.equal(resolveJiraBaseUrl(raw), undefined)
  })
})

describe('resolveJiraCredentials', () => {
  const raw: RawCodocConfig = {
    atlassian: {
      environments: {
        autre: {baseUrl: 'https://autre.atlassian.net'},
        'mon-env': {baseUrl: 'https://x.atlassian.net/wiki'},
      },
    },
  }

  it('préfère JIRA_USERNAME / JIRA_API_TOKEN', () => {
    const env = {JIRA_USERNAME: 'j', JIRA_API_TOKEN: 't', CONFLUENCE_MON_ENV_USERNAME: 'c', CONFLUENCE_MON_ENV_API_TOKEN: 'ct'}
    assert.deepEqual(resolveJiraCredentials(raw, 'https://x.atlassian.net', env), {username: 'j', apiToken: 't'})
  })

  it("reprend les identifiants Confluence de l'environnement du même domaine", () => {
    const env = {
      CONFLUENCE_AUTRE_USERNAME: 'a',
      CONFLUENCE_AUTRE_API_TOKEN: 'at',
      CONFLUENCE_MON_ENV_USERNAME: 'c',
      CONFLUENCE_MON_ENV_API_TOKEN: 'ct',
    }
    assert.deepEqual(resolveJiraCredentials(raw, 'https://x.atlassian.net', env), {username: 'c', apiToken: 'ct'})
  })

  it('ne mélange jamais deux sources : JIRA_USERNAME seul ne complète pas un jeton Confluence', () => {
    const env = {JIRA_USERNAME: 'j', CONFLUENCE_MON_ENV_USERNAME: 'c', CONFLUENCE_MON_ENV_API_TOKEN: 'ct'}
    assert.deepEqual(resolveJiraCredentials(raw, 'https://x.atlassian.net', env), {username: 'j', apiToken: undefined})
  })
})

describe('parseJiraConfig', () => {
  const env = {JIRA_USERNAME: 'j', JIRA_API_TOKEN: 't'}

  it('applique les défauts (pièces jointes, taille max) et normalise les champs', () => {
    const conf = parseJiraConfig(
      {jira: {baseUrl: 'https://x.atlassian.net', issues: ISSUES, fields: {storyPoints: 'customfield_10016', vide: ''}}},
      env,
    )
    assert.deepEqual(conf, {
      baseUrl: 'https://x.atlassian.net',
      username: 'j',
      apiToken: 't',
      issues: [
        {
          codocId: 'f3a9',
          jql: 'project = DEP',
          path: 'jira',
          attachments: true,
          maxAttachmentBytes: DEFAULT_MAX_ATTACHMENT_BYTES,
          images: {maxWidth: 1920, quality: 80},
        },
      ],
      fields: {storyPoints: 'customfield_10016'},
    })
  })

  it('lit attachments et maxAttachmentSize', () => {
    const conf = parseJiraConfig(
      {jira: {baseUrl: 'https://x.atlassian.net', issues: [{...ISSUES[0], attachments: false, maxAttachmentSize: '1MB'}]}},
      env,
    )
    assert.equal(conf.issues[0].attachments, false)
    assert.equal(conf.issues[0].maxAttachmentBytes, 1024 * 1024)
  })

  it('lit compressImages, imageMaxWidth et imageQuality', () => {
    const parse = (extra: object) =>
      parseJiraConfig({jira: {baseUrl: 'https://x.atlassian.net', issues: [{...ISSUES[0], ...extra}]}}, env).issues[0]
    assert.deepEqual(parse({imageMaxWidth: 1280, imageQuality: '70'}).images, {maxWidth: 1280, quality: 70})
    assert.equal(parse({compressImages: false, imageQuality: 70}).images, undefined)
    assert.throws(() => parse({imageQuality: 0}), /jira\.issues\[0\]\.imageQuality invalide/)
    assert.throws(() => parse({imageMaxWidth: 12.5}), /imageMaxWidth invalide/)
  })

  it('liste toutes les valeurs manquantes en une seule erreur', () => {
    assert.throws(
      () => parseJiraConfig({jira: {issues: [{path: 'jira'}]}}, {}),
      (e: Error) =>
        e.message.includes('jira.baseUrl') && e.message.includes('jira.issues[0].jql') && !e.message.includes('.path'),
    )
    assert.throws(
      () => parseJiraConfig({jira: {baseUrl: 'https://x.atlassian.net'}}, {}),
      (e: Error) =>
        e.message.includes('JIRA_USERNAME') && e.message.includes('JIRA_API_TOKEN') && e.message.includes('jira.issues'),
    )
  })
})

describe('hasJiraIssues', () => {
  it('vrai seulement avec au moins un lot', () => {
    assert.equal(hasJiraIssues({}), false)
    assert.equal(hasJiraIssues({jira: {serverId: 'x'}}), false)
    assert.equal(hasJiraIssues({jira: {issues: ISSUES}}), true)
  })
})
