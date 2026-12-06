import './temp-project-root.js'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {describe, it} from 'node:test'

import {STATE_FILE} from '../../../src/config/codoc-paths.js'
import {
  findLockedRef,
  findSourceByPageId,
  findLockedUrls,
  loadPublishState,
  makePageState,
  savePublishState,
  toSourceFile,
} from '../../../src/services/lock/lock-file.js'
import type {PublishState} from '../../../src/services/lock/lock-file.js'

describe('makePageState', () => {
  it('construit un PageState complet à partir des champs requis', () => {
    const state = makePageState({
      pageId: '123',
      environment: 'default',
      title: 'Titre',
      url: 'https://x/wiki/spaces/DA/pages/123',
      sourceFile: 'doc/x.md',
      maintainedIn: 'code',
      publishedAt: '2026-01-01T00:00:00.000Z',
    })
    assert.deepEqual(state, {
      confluencePageId: '123',
      environment: 'default',
      title: 'Titre',
      confluenceUrl: 'https://x/wiki/spaces/DA/pages/123',
      sourceFile: 'doc/x.md',
      publishedAt: '2026-01-01T00:00:00.000Z',
      maintainedIn: 'code',
    })
  })

  it("n'ajoute la clé isFolder que si true (jamais isFolder: false en dur)", () => {
    const withoutFolder = makePageState({
      pageId: '1',
      environment: 'default',
      title: 'T',
      sourceFile: 'doc/x.md',
      maintainedIn: 'code',
      publishedAt: '2026-01-01T00:00:00.000Z',
    })
    assert.strictEqual('isFolder' in withoutFolder, false)

    const withFolder = makePageState({
      pageId: '1',
      environment: 'default',
      title: 'T',
      sourceFile: 'doc/x.md',
      maintainedIn: 'code',
      publishedAt: '2026-01-01T00:00:00.000Z',
      isFolder: true,
    })
    assert.strictEqual(withFolder.isFolder, true)
  })

  it('omet confluenceUrl si url absente (jamais confluenceUrl: undefined explicite)', () => {
    const state = makePageState({
      pageId: '1',
      environment: 'default',
      title: 'T',
      sourceFile: 'doc/x.md',
      maintainedIn: 'confluence',
      publishedAt: '2026-01-01T00:00:00.000Z',
    })
    assert.strictEqual(state.confluenceUrl, undefined)
  })
})

const lock: PublishState = {
  lastPublished: '2026-01-01T00:00:00.000Z',
  pages: {
    a1: {
      confluencePageId: '111',
      environment: 'default',
      title: 'Page A',
      confluenceUrl: 'https://x/a',
      sourceFile: 'doc/a.md',
      publishedAt: '2026-01-01T00:00:00.000Z',
      maintainedIn: 'code',
    },
    a2: {
      confluencePageId: '111',
      environment: 'preprod',
      title: 'Page A (preprod)',
      sourceFile: 'doc/a.md',
      publishedAt: '2026-01-01T00:00:00.000Z',
      maintainedIn: 'code',
    },
    folder1: {
      confluencePageId: '222',
      environment: 'default',
      title: 'Dossier',
      sourceFile: 'doc/folder',
      publishedAt: '2026-01-01T00:00:00.000Z',
      maintainedIn: 'code',
      isFolder: true,
      children: [{title: 'Enfant', confluencePageId: '333', sourceFile: 'doc/folder/child.md'}],
    },
  },
}

describe('findLockedRef', () => {
  it('trouve une entrée racine par (env, sourceFile)', () => {
    const ref = findLockedRef(lock, 'default', 'doc/a.md')
    assert.deepEqual(ref, {confluencePageId: '111', confluenceUrl: 'https://x/a', title: 'Page A'})
  })

  it("distingue le même sourceFile selon l'environnement (deux entrées possibles pour un seul chemin)", () => {
    const ref = findLockedRef(lock, 'preprod', 'doc/a.md')
    assert.strictEqual(ref?.title, 'Page A (preprod)')
  })

  it('trouve un enfant de dossier par sourceFile, sans confondre avec la racine du dossier', () => {
    const ref = findLockedRef(lock, 'default', 'doc/folder/child.md')
    assert.deepEqual(ref, {confluencePageId: '333', confluenceUrl: undefined, title: 'Enfant'})
  })

  it("retourne undefined si l'environnement ne correspond à rien", () => {
    assert.strictEqual(findLockedRef(lock, 'inexistant', 'doc/a.md'), undefined)
  })

  it('retourne undefined si le sourceFile ne correspond à rien (ni racine ni enfant)', () => {
    assert.strictEqual(findLockedRef(lock, 'default', 'doc/inconnu.md'), undefined)
  })
})

describe('findLockedUrls', () => {
  const withChildUrl: PublishState = {
    ...lock,
    pages: {
      ...lock.pages,
      folder1: {
        ...lock.pages.folder1,
        children: [
          {title: 'Enfant', confluencePageId: '333', sourceFile: 'doc/folder/child.md', confluenceUrl: 'https://x/c'},
        ],
      },
    },
  }

  it("renvoie l'URL de chaque environnement où la doc est publiée, en ignorant ceux sans URL", () => {
    assert.deepEqual(findLockedUrls(lock, 'doc/a.md'), [
      {environment: 'default', title: 'Page A', confluenceUrl: 'https://x/a'},
    ])
  })

  it('trouve un enfant de dossier et filtre par environnement', () => {
    assert.deepEqual(findLockedUrls(withChildUrl, 'doc/folder/child.md', 'default'), [
      {environment: 'default', title: 'Enfant', confluenceUrl: 'https://x/c'},
    ])
    assert.deepEqual(findLockedUrls(withChildUrl, 'doc/folder/child.md', 'preprod'), [])
  })

  it('renvoie une liste vide pour une doc jamais publiée', () => {
    assert.deepEqual(findLockedUrls(lock, 'doc/inconnu.md'), [])
  })
})

describe('toSourceFile', () => {
  const root = path.resolve('/projet')

  it('ramène un chemin relatif ou absolu à la convention du lock (posix, relatif au projet)', () => {
    assert.strictEqual(toSourceFile(path.join('doc', 'bl', 'bl-v4.md'), root), 'doc/bl/bl-v4.md')
    assert.strictEqual(toSourceFile('./doc/a.md', root), 'doc/a.md')
    assert.strictEqual(toSourceFile(path.join(root, 'doc', 'a.md'), root), 'doc/a.md')
  })

  it('retire le suffixe glob ou dossier', () => {
    assert.strictEqual(toSourceFile('doc/bl/**', root), 'doc/bl')
    assert.strictEqual(toSourceFile('doc/bl/', root), 'doc/bl')
  })
})

describe('loadPublishState / savePublishState (round-trip réel sur STATE_FILE)', () => {
  it("un état sauvegardé est relu à l'identique (cache) et persiste bien tel quel sur disque", () => {
    try {
      const state: PublishState = {
        lastPublished: '2026-01-01T00:00:00.000Z',
        pages: {
          test1: {
            confluencePageId: '999',
            environment: 'default',
            title: 'Test lock-file',
            sourceFile: 'doc/test-lock-file.md',
            publishedAt: '2026-01-01T00:00:00.000Z',
            maintainedIn: 'code',
          },
        },
      }
      savePublishState(state)

      assert.deepEqual(loadPublishState(), state)

      const onDisk = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as PublishState
      assert.deepEqual(onDisk, state)
    } finally {
      fs.rmSync(STATE_FILE, {force: true})
    }
  })
})

describe('findSourceByPageId', () => {
  const lock = {
    lastPublished: '',
    pages: {
      a: {confluencePageId: '10', environment: 'da', title: 'A', sourceFile: 'doc/a.md', publishedAt: '', maintainedIn: 'code' as const},
      f: {
        confluencePageId: '20', environment: 'da', title: 'F', sourceFile: 'doc/f', publishedAt: '', maintainedIn: 'code' as const,
        children: [{title: 'B', confluencePageId: '21', sourceFile: 'doc/f/b.md'}],
      },
    },
  }
  it("page ou enfant de dossier de l'environnement ; autre environnement → undefined", () => {
    assert.equal(findSourceByPageId(lock, 'da', '10'), 'doc/a.md')
    assert.equal(findSourceByPageId(lock, 'da', '21'), 'doc/f/b.md')
    assert.equal(findSourceByPageId(lock, 'idfm', '21'), undefined)
  })
})
