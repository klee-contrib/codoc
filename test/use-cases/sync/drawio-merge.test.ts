import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {afterEach, beforeEach, describe, it} from 'node:test'

import {hashContent} from '../../../src/services/lock/lock-file.js'
import {planDrawioMerge, remoteDrawioChanged, takeTheirsDrawio} from '../../../src/use-cases/sync/drawio-merge.js'

describe('drawio-merge', () => {
  let root: string
  let local: string
  let theirs: string
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'codoc-drawio-merge-'))
    ;[local, theirs] = ['local', 'theirs'].map((d) => {
      fs.mkdirSync(path.join(root, d))
      return path.join(root, d)
    })
  })
  afterEach(() => fs.rmSync(root, {recursive: true, force: true}))

  const put = (dir: string, name: string, content: string) => fs.writeFileSync(path.join(dir, name), content)

  it('répartit chaque diagramme selon le côté qui a changé depuis l’empreinte du lock', () => {
    const base = {
      'same.drawio': hashContent('a\n'),
      'remote.drawio': hashContent('v1'),
      'mine.drawio': hashContent('v1'),
      'both.drawio': hashContent('v1'),
    }
    // Identique des deux côtés (CRLF local ignoré) → rien.
    put(theirs, 'same.drawio', 'a\n')
    put(local, 'same.drawio', 'a\r\n')
    // Modifié côté Confluence seulement → take.
    put(theirs, 'remote.drawio', 'v2')
    put(local, 'remote.drawio', 'v1')
    // Nouveau côté Confluence, absent en local → take.
    put(theirs, 'new.drawio', 'n')
    // Modifié en local seulement → keep.
    put(theirs, 'mine.drawio', 'v1')
    put(local, 'mine.drawio', 'v2')
    // Modifié des deux côtés → conflit.
    put(theirs, 'both.drawio', 'v2')
    put(local, 'both.drawio', 'v3')
    // Les fichiers non .drawio sont ignorés.
    put(theirs, 'img.png', 'png')

    assert.deepEqual(planDrawioMerge(local, theirs, base), {
      take: ['new.drawio', 'remote.drawio'],
      keep: ['mine.drawio'],
      conflicts: ['both.drawio'],
    })
  })

  it('sans empreinte de base (lock antérieur) : différence locale = conflit', () => {
    put(theirs, 'x.drawio', 'v2')
    put(local, 'x.drawio', 'v1')
    assert.deepEqual(planDrawioMerge(local, theirs, undefined).conflicts, ['x.drawio'])
    assert.deepEqual(planDrawioMerge(local, theirs, {'autre.drawio': hashContent('v1')}).conflicts, ['x.drawio'])
  })

  it('dossier Confluence absent → plan vide', () => {
    assert.deepEqual(planDrawioMerge(local, path.join(root, 'absent'), undefined), {take: [], keep: [], conflicts: []})
  })

  it('takeTheirsDrawio recopie le .drawio et son PNG', () => {
    put(theirs, 'd.drawio', 'remote')
    put(theirs, 'd.png', 'remote-png')
    put(local, 'd.drawio', 'old')
    takeTheirsDrawio('d.drawio', theirs, local)
    assert.equal(fs.readFileSync(path.join(local, 'd.drawio'), 'utf8'), 'remote')
    assert.equal(fs.readFileSync(path.join(local, 'd.png'), 'utf8'), 'remote-png')
  })
})

describe('remoteDrawioChanged', () => {
  const macro = (name: string) =>
    `<ac:structured-macro ac:name="drawio"><ac:parameter ac:name="attachment">${name}</ac:parameter></ac:structured-macro>`
  const xml = `${macro('Archi')}<p>texte</p>${macro('Flux.drawio')}${macro('Archi')}`
  const remote: Record<string, string> = {Archi: '<mxfile>v1</mxfile>', 'Flux.drawio': '<mxfile>f1</mxfile>'}
  const fetched: string[] = []
  const fetchAttachment = async (name: string) => {
    fetched.push(name)
    return remote[name]
  }
  const base = {'Archi.drawio': hashContent('<mxfile>v1</mxfile>'), 'Flux.drawio': hashContent('<mxfile>f1</mxfile>')}

  it('pièces jointes identiques aux empreintes du lock → false (chaque diagramme téléchargé une fois)', async () => {
    fetched.length = 0
    assert.equal(await remoteDrawioChanged(xml, base, fetchAttachment), false)
    assert.deepEqual(fetched, ['Archi', 'Flux.drawio'])
  })

  it('un .drawio modifié sur Confluence → true', async () => {
    assert.equal(
      await remoteDrawioChanged(xml, {...base, 'Flux.drawio': hashContent('<mxfile>f0</mxfile>')}, fetchAttachment),
      true,
    )
  })

  it('sans empreinte (lock antérieur, diagramme inconnu) ou pièce jointe introuvable → false, sans téléchargement inutile', async () => {
    fetched.length = 0
    assert.equal(await remoteDrawioChanged(xml, undefined, fetchAttachment), false)
    assert.equal(await remoteDrawioChanged(xml, {'Autre.drawio': 'x'}, fetchAttachment), false)
    assert.deepEqual(fetched, [])
    assert.equal(await remoteDrawioChanged(macro('Absent'), {'Absent.drawio': 'x'}, fetchAttachment), false)
  })
})
