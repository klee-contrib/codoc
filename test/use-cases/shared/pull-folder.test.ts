import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import {describe, it} from 'node:test'
import {ConfluenceClient} from '../../../src/clients/confluence/confluence-client.js'
import {fetchFolderDescendants, folderLocalPaths, pullFolderToLocal} from '../../../src/use-cases/shared/pull-folder.js'
import {dirName, slugify} from '../../../src/services/slugify.js'

// Petit graphe fixe id → {pages enfants, dossiers enfants} pour simuler n'importe quelle combinaison
// page/dossier à n'importe quel niveau, sans dépendre de la distinction v1/v2 réelle de l'API.
function fakeClient(tree: Record<string, {pages?: Array<{id: string; title: string}>; folders?: Array<{id: string; title: string}>}>): ConfluenceClient {
  return {
    pages: {
      fetchChildren: async (id: string) => tree[id]?.pages ?? [],
    },
    folders: {
      // Simule l'API v2 `direct-children` : renvoie pages ET sous-dossiers mélangés (comportement réel attendu).
      children: async (id: string) => [
        ...(tree[id]?.pages ?? []).map((p) => ({...p, type: 'page'})),
        ...(tree[id]?.folders ?? []).map((f) => ({...f, type: 'folder'})),
      ],
      childrenFolders: async (id: string) => tree[id]?.folders ?? [],
    },
  } as unknown as ConfluenceClient
}

describe('fetchFolderDescendants', () => {
  it('page racine → sous-pages uniquement', async () => {
    const client = fakeClient({
      root: {pages: [{id: 'p1', title: 'Page 1'}]},
    })
    const result = await fetchFolderDescendants(client, 'root', 'page')
    assert.deepEqual(
      result.map((d) => ({id: d.id, type: d.type})),
      [{id: 'p1', type: 'page'}],
    )
  })

  it('page racine → sous-dossier uniquement (le point qui manquait : v1 fetchChildren ne le voit pas seul)', async () => {
    const client = fakeClient({
      root: {folders: [{id: 'f1', title: 'Dossier 1'}]},
    })
    const result = await fetchFolderDescendants(client, 'root', 'page')
    assert.deepEqual(
      result.map((d) => ({id: d.id, type: d.type})),
      [{id: 'f1', type: 'folder'}],
    )
  })

  it('page racine → sous-page ET sous-dossier (les deux remontent)', async () => {
    const client = fakeClient({
      root: {pages: [{id: 'p1', title: 'Page 1'}], folders: [{id: 'f1', title: 'Dossier 1'}]},
    })
    const result = await fetchFolderDescendants(client, 'root', 'page')
    assert.deepEqual(
      new Set(result.map((d) => d.id)),
      new Set(['p1', 'f1']),
    )
  })

  it('dossier racine → sous-page et sous-dossier (déjà géré par direct-children v2)', async () => {
    const client = fakeClient({
      root: {pages: [{id: 'p1', title: 'Page 1'}], folders: [{id: 'f1', title: 'Dossier 1'}]},
    })
    const result = await fetchFolderDescendants(client, 'root', 'folder')
    assert.deepEqual(
      new Set(result.map((d) => d.id)),
      new Set(['p1', 'f1']),
    )
  })

  it('récursion à plusieurs niveaux avec combinaisons mixtes (dossier→page→dossier→page)', async () => {
    const client = fakeClient({
      root: {folders: [{id: 'f1', title: 'Dossier 1'}]},
      f1: {pages: [{id: 'p1', title: 'Page 1'}]},
      p1: {folders: [{id: 'f2', title: 'Dossier 2'}]},
      f2: {pages: [{id: 'p2', title: 'Page 2'}]},
    })
    const result = await fetchFolderDescendants(client, 'root', 'folder')
    assert.deepEqual(
      new Set(result.map((d) => d.id)),
      new Set(['f1', 'p1', 'f2', 'p2']),
    )
    const byId = new Map(result.map((d) => [d.id, d]))
    assert.equal(byId.get('p1')?.parentId, 'f1')
    assert.equal(byId.get('f2')?.parentId, 'p1')
    assert.equal(byId.get('p2')?.parentId, 'f2')
  })
})

describe('folderLocalPaths (avec des descendants mixtes page/dossier)', () => {
  it('place chaque sous-dossier en index.md, indépendamment de son type de parent', () => {
    const descendants = [
      {id: 'f1', title: 'Dossier 1', parentId: 'root', type: 'folder'},
      {id: 'p1', title: 'Page 1', parentId: 'f1', type: 'page'},
      {id: 'f2', title: 'Dossier 2', parentId: 'p1', type: 'folder'},
      {id: 'p2', title: 'Page 2', parentId: 'f2', type: 'page'},
    ]
    const paths = folderLocalPaths(descendants, 'root', 'doc/')
    assert.equal(paths.get('f1'), 'doc/Dossier 1/index.md')
    // p1 a un enfant (f2) → devient aussi un répertoire malgré son type "page"
    assert.equal(paths.get('p1'), 'doc/Dossier 1/Page 1/index.md')
    assert.equal(paths.get('f2'), 'doc/Dossier 1/Page 1/Dossier 2/index.md')
    assert.equal(paths.get('p2'), 'doc/Dossier 1/Page 1/Dossier 2/page-2.md')
  })
})

describe('dirName', () => {
  it('garde casse, accents et espaces ; remplace les caractères interdits', () => {
    assert.equal(dirName('[DEPO] Écrans Back-office'), '[DEPO] Écrans Back-office')
    assert.equal(dirName('Front / Back : CU?'), 'Front - Back - CU')
    assert.equal(dirName('  Notes...  '), 'Notes')
    assert.equal(dirName('///'), 'dossier')
  })
})

describe('pullFolderToLocal (migration des dossiers en slug)', () => {
  const descendantsTree = {
    root: {folders: [{id: 'f1', title: 'Front End'}]},
    f1: {pages: [{id: 'p1', title: 'Écran Liste'}, {id: 'p2', title: 'Écran Détail'}]},
  }
  function client(): ConfluenceClient {
    const base = fakeClient(descendantsTree) as any
    base.pages.fetchPage = async (id: string) => ({id, title: id, storageXml: `<p>${id}</p>`, hasImages: false, version: 3})
    base.pages.findByTitle = async () => undefined
    base.configuration = {baseUrl: 'https://x.atlassian.net', spaceKey: 'S'}
    return base
  }

  it('ancien chemin slug → nom Confluence exact, ancien fichier et dossier vide supprimés ; chemin personnalisé gardé', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'codoc-pf-'))
    const root = `${tmp.split(path.sep).join('/')}/doc/`
    const legacy = folderLocalPaths(
      [
        {id: 'f1', title: 'Front End', parentId: 'root', type: 'folder'},
        {id: 'p1', title: 'Écran Liste', parentId: 'f1', type: 'page'},
      ],
      'root',
      root,
      slugify,
    ).get('p1')!
    assert.equal(legacy, `${root}front-end/ecran-liste.md`)
    fs.mkdirSync(path.dirname(legacy), {recursive: true})
    fs.writeFileSync(legacy, 'ancien')
    const custom = `${root}perso/detail.md`

    const pages = await pullFolderToLocal({
      confluenceClient: client(),
      rootId: 'root',
      localDir: root,
      prevChildren: [
        {title: 'Écran Liste', confluencePageId: 'p1', sourceFile: legacy, confluenceUrl: ''},
        {title: 'Écran Détail', confluencePageId: 'p2', sourceFile: custom, confluenceUrl: ''},
      ],
    })

    const byId = new Map(pages.map((p) => [p.id, p.localPath]))
    assert.equal(byId.get('p1'), `${root}Front End/ecran-liste.md`)
    assert.equal(byId.get('p2'), custom)
    assert.ok(fs.existsSync(`${root}Front End/ecran-liste.md`))
    assert.ok(!fs.existsSync(`${root}front-end`))
    fs.rmSync(tmp, {recursive: true, force: true})
  })

  it('page renommée depuis (nom de fichier différent) dans un ancien dossier slug : dossier migré, nom de fichier gardé', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'codoc-pf-'))
    const root = `${tmp.split(path.sep).join('/')}/doc/`
    const old = `${root}front-end/ancien-nom.md`
    fs.mkdirSync(path.dirname(old), {recursive: true})
    fs.writeFileSync(old, 'ancien')

    const pages = await pullFolderToLocal({
      confluenceClient: client(),
      rootId: 'root',
      localDir: root,
      prevChildren: [{title: 'Ancien nom', confluencePageId: 'p1', sourceFile: old, confluenceUrl: ''}],
    })

    assert.equal(pages.find((p) => p.id === 'p1')?.localPath, `${root}Front End/ancien-nom.md`)
    assert.ok(!fs.existsSync(`${root}front-end`))
    fs.rmSync(tmp, {recursive: true, force: true})
  })
})
