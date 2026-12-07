import '../../services/lock/temp-project-root.js'

import assert from 'node:assert/strict'
import fs from 'node:fs'
import {afterEach, describe, it} from 'node:test'

import {confluenceEnvVarNames} from '../../../src/config/codoc-config-atlassian.js'
import {getCodocConfigWithoutEnvs, resetCodocConfigCache} from '../../../src/config/codoc-config.js'
import {resetConfigCache} from '../../../src/config/codoc-config-raw.js'
import {CONFIG_PATH} from '../../../src/config/codoc-paths.js'
import {isConfiguredDomain, resolveUnknownEnv} from '../../../src/use-cases/shared/ad-hoc-env.js'

const YAML = `atlassian:
  environments:
    prod:
      baseUrl: https://acme.atlassian.net
      spaceKey: DOC
docs:
  - path: docs/a.md
    confluence:
      title: A
`

function setConfig(content: string | undefined): void {
  if (content === undefined) fs.rmSync(CONFIG_PATH, {force: true})
  else fs.writeFileSync(CONFIG_PATH, content)
  resetConfigCache()
  resetCodocConfigCache()
}

function withCredentials(key: string): void {
  const {userVar, tokenVar} = confluenceEnvVarNames(key)
  process.env[userVar] = 'moi@example.test'
  process.env[tokenVar] = 'token-test'
}

afterEach(() => setConfig(undefined))

describe('isConfiguredDomain', () => {
  it('reconnaît le domaine d’un environnement de codoc.yaml', () => {
    setConfig(YAML)
    assert.equal(isConfiguredDomain('acme.atlassian.net'), true)
    assert.equal(isConfiguredDomain('autre.atlassian.net'), false)
  })

  it('renvoie false sans codoc.yaml', () => {
    assert.equal(isConfiguredDomain('acme.atlassian.net'), false)
  })
})

describe('getCodocConfigWithoutEnvs', () => {
  it("ignore les environnements (et n'exige donc pas leurs identifiants) mais garde les docs", () => {
    setConfig(YAML)
    const config = getCodocConfigWithoutEnvs()
    assert.deepEqual(config.atlassian.environments, [])
    assert.equal(config.docs.length, 1)
  })
})

describe('resolveUnknownEnv (non interactif)', () => {
  it('sans codoc.yaml : commande ponctuelle, aucun fichier créé', async () => {
    withCredentials('autre')
    const {env, adHoc} = await resolveUnknownEnv('autre.atlassian.net', {requireSpaceKey: true, knownSpaceKey: 'SP'})
    assert.equal(adHoc, true)
    assert.equal(env.baseUrl, 'https://autre.atlassian.net')
    assert.equal(env.spaceKey, 'SP')
    assert.equal(env.username, 'moi@example.test')
    assert.equal(fs.existsSync(CONFIG_PATH), false)
    assert.equal(fs.existsSync('.env-codoc'), false)
  })

  it("avec codoc.yaml : l'ajout n'est pas fait hors TTY, codoc.yaml reste inchangé", async () => {
    setConfig(YAML)
    withCredentials('autre')
    const {adHoc} = await resolveUnknownEnv('autre.atlassian.net', {requireSpaceKey: false})
    assert.equal(adHoc, true)
    assert.equal(fs.readFileSync(CONFIG_PATH, 'utf8'), YAML)
  })
})
