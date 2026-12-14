import '../../services/lock/temp-project-root.js'

import assert from 'node:assert/strict'
import fs from 'node:fs'
import {afterEach, describe, it} from 'node:test'

import {confluenceEnvVarNames} from '../../../src/config/codoc-config-atlassian.js'
import {getCodocConfigWithoutEnvs, resetCodocConfigCache} from '../../../src/config/codoc-config.js'
import {resetConfigCache} from '../../../src/config/codoc-config-raw.js'
import {CONFIG_PATH} from '../../../src/config/codoc-paths.js'
import {InputsContext} from '../../../src/services/resolve-inputs.js'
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

/** Contexte de saisie simulé : `answers` répond aux questions dans l'ordre ; `interactive` si des réponses sont fournies. */
function fakeContext(
  env: Record<string, string | undefined>,
  answers: Array<boolean | string>,
  remembered: string[] = [],
  asked: string[] = [],
): InputsContext {
  return {
    interactive: answers.length > 0,
    env,
    config: {},
    ask: async (spec) => {
      asked.push(spec.label)
      return answers.shift()
    },
    remember: async (spec, value) => {
      remembered.push(`${spec.env?.[0]}=${value}`)
    },
  }
}

describe('identifiants des commandes ponctuelles (interactif)', () => {
  const options = {requireSpaceKey: false, knownSpaceKey: 'SP'}
  const defaults = {CONFLUENCE_USERNAME: 'defaut@example.test', CONFLUENCE_API_KEY: 'cle-defaut'}

  it('identifiants par défaut définis + oui : utilisés sans autre saisie', async () => {
    const asked: string[] = []
    const {env} = await resolveUnknownEnv('ponctuel.atlassian.net', options, fakeContext({...defaults}, [true], [], asked))
    assert.deepEqual([env.username, env.apiToken], ['defaut@example.test', 'cle-defaut'])
    assert.equal(asked.length, 1)
  })

  it('identifiants par défaut définis + non : saisie, rien sauvegardé', async () => {
    const remembered: string[] = []
    const context = fakeContext({...defaults}, [false, 'autre@example.test', 'autre-cle'], remembered)
    const {env} = await resolveUnknownEnv('ponctuel.atlassian.net', options, context)
    assert.deepEqual([env.username, env.apiToken], ['autre@example.test', 'autre-cle'])
    assert.deepEqual(remembered, [])
  })

  it('aucun identifiant : saisie, sauvegarde proposée sous les noms par défaut', async () => {
    const remembered: string[] = []
    const context = fakeContext({}, ['moi@example.test', 'ma-cle'], remembered)
    const {env} = await resolveUnknownEnv('ponctuel.atlassian.net', options, context)
    assert.deepEqual([env.username, env.apiToken], ['moi@example.test', 'ma-cle'])
    assert.deepEqual(remembered, ['CONFLUENCE_USERNAME=moi@example.test', 'CONFLUENCE_API_KEY=ma-cle'])
  })

  it('identifiants propres au domaine prioritaires, sans question', async () => {
    const {userVar, tokenVar} = confluenceEnvVarNames('ponctuel')
    const asked: string[] = []
    const context = fakeContext({...defaults, [userVar]: 'dom@example.test', [tokenVar]: 'cle-dom'}, [true], [], asked)
    const {env} = await resolveUnknownEnv('ponctuel.atlassian.net', options, context)
    assert.deepEqual([env.username, env.apiToken], ['dom@example.test', 'cle-dom'])
    assert.deepEqual(asked, [])
  })
})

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

  it('sans identifiants propres au domaine : CONFLUENCE_USERNAME / CONFLUENCE_API_KEY', async () => {
    const env = {CONFLUENCE_USERNAME: 'defaut@example.test', CONFLUENCE_API_KEY: 'cle-defaut'}
    const result = await resolveUnknownEnv('sans-id.atlassian.net', {requireSpaceKey: false}, fakeContext(env, []))
    assert.equal(result.env.username, 'defaut@example.test')
    assert.equal(result.env.apiToken, 'cle-defaut')
  })

  it('sans aucun identifiant : erreur listant les noms par défaut', async () => {
    await assert.rejects(
      resolveUnknownEnv('sans-id.atlassian.net', {requireSpaceKey: false}, fakeContext({}, [])),
      /CONFLUENCE_USERNAME[\s\S]*CONFLUENCE_API_KEY/,
    )
  })

  it("avec codoc.yaml : l'ajout n'est pas fait hors TTY, codoc.yaml reste inchangé", async () => {
    setConfig(YAML)
    withCredentials('autre')
    const {adHoc} = await resolveUnknownEnv('autre.atlassian.net', {requireSpaceKey: false})
    assert.equal(adHoc, true)
    assert.equal(fs.readFileSync(CONFIG_PATH, 'utf8'), YAML)
  })
})
