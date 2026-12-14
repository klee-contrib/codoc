import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {describe, it} from 'node:test'

import {linkMover} from '../../../src/services/merge/merge-links.js'
import {conflictDirOf, resolveConflicts} from '../../../src/services/merge/merge-tool.js'

describe('linkMover', () => {
  const from = path.resolve('/p/docs/guide')
  const to = path.resolve('/p/.codoc/merge-conflicts/docs/guide/page')
  const {move, restore} = linkMover(from, to)

  it('réécrit les liens relatifs (markdown, référence, html) vers les mêmes fichiers', () => {
    const text = '![a](img/a.png)\n[b](../autre.md#titre)\n[r]: img/r.png\n<img src="img/c d.png">'
    const moved = move(text)
    assert.match(moved, /!\[a\]\(\.\.\/\.\.\/\.\.\/\.\.\/\.\.\/docs\/guide\/img\/a\.png\)/)
    assert.match(moved, /\[b\]\(\.\.\/\.\.\/\.\.\/\.\.\/\.\.\/docs\/autre\.md#titre\)/)
    assert.match(moved, /\[r\]: \.\.\/\.\.\/\.\.\/\.\.\/\.\.\/docs\/guide\/img\/r\.png/)
    assert.match(moved, /src="\.\.\/\.\.\/\.\.\/\.\.\/\.\.\/docs\/guide\/img\/c d\.png"/)
    assert.equal(restore(moved), text)
  })

  it('laisse URLs, ancres et chemins absolus', () => {
    const text = '[u](https://x.y/a) [h](#t) [s](/abs.md) [m](mailto:a@b.c)'
    assert.equal(move(text), text)
  })

  it('garde l\'encodage et ramène un lien ajouté dans le dossier de travail', () => {
    const moved = move('![e](img/mon%20image.png)')
    assert.match(moved, /docs\/guide\/img\/mon%20image\.png/)
    assert.equal(restore(moved), '![e](img/mon%20image.png)')
    assert.equal(restore('![n](../../../../../docs/guide/img/neuf.png)'), '![n](img/neuf.png)')
  })
})

describe('linkMover : caractères spéciaux des noms de fichiers', () => {
  const from = path.resolve('/p/docs')
  const to = path.resolve('/p/.codoc/merge-conflicts/docs/page')
  const {move, restore} = linkMover(from, to)
  const up = '../../../../docs/'

  const cases: Array<[string, string, string]> = [
    ['espace hors <…> : pas un lien, laissé tel quel', '[a](img/foo (v2).png)', '[a](img/foo (v2).png)'],
    ['parenthèses sans espace', '[a](img/foo(v2).png)', `[a](${up}img/foo(v2).png)`],
    ['parenthèse échappée', '[a](img/foo\\).png)', `[a](${up}img/foo\\).png)`],
    ['espaces entre <…>', '[a](<img/mon image (1).png>)', `[a](<${up}img/mon image (1).png>)`],
    ['titre après la cible', '[a](img/x.png "Titre (x)")', `[a](${up}img/x.png "Titre (x)")`],
    ['# encodé, ancre gardée', '[a](C%23.md#intro)', `[a](${up}C%23.md#intro)`],
    ['accents, &, +, =, @, !, ~, virgule, %20', "[a](é/l'été%20&co+1=2@!~,.md)", `[a](${up}é/l'été%20&co+1=2@!~,.md)`],
    ['crochets', '[a](img/[brouillon].png)', `[a](${up}img/[brouillon].png)`],
    ['apostrophe dans "…"', '<img src="img/l\'été.png">', `<img src="${up}img/l'été.png">`],
    ['guillemet dans \'…\'', '<img src=\'img/a"b.png\'>', `<img src='${up}img/a"b.png'>`],
    ['référence entre <…>', '[r]: <img/a b.png> "t"', `[r]: <${up}img/a b.png> "t"`],
  ]
  for (const [name, text, expected] of cases) {
    it(name, () => {
      assert.equal(move(text), expected)
      assert.equal(restore(move(text)), text)
    })
  }

  it('dossier réel à caractères spéciaux : segments ajoutés encodés', () => {
    const m = linkMover(path.resolve('/p/Mes docs (v2)/#1'), path.resolve('/p/.codoc/merge-conflicts/x'))
    const moved = m.move('![i](img/a.png)')
    assert.equal(moved, '![i](../../../Mes%20docs%20%28v2%29/%231/img/a.png)')
    assert.equal(m.restore(moved), '![i](img/a.png)')
    assert.equal(m.restore('![n](../../../Mes%20docs%20%28v2%29/%231/img/b.png)'), '![n](img/b.png)')
  })
})

describe('conflictDirOf', () => {
  it('un dossier par doc, chemin de la doc sans .md', () => {
    assert.equal(conflictDirOf('/r', 'docs/guide/a.md'), path.join('/r', 'docs', 'guide', 'a'))
    assert.equal(conflictDirOf('/r', 'docs\\b.md'), path.join('/r', 'docs', 'b'))
    assert.equal(conflictDirOf('/r', '../hors.md'), path.join('/r', 'hors'))
  })
})

describe('resolveConflicts (lot)', () => {
  it('résout toutes les docs en une fois dans root/<doc>/ puis retire les fichiers de travail', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'codoc-batch-'))
    try {
      const root = path.join(tmp, '.codoc', 'merge-conflicts')
      const seen = path.join(tmp, 'seen.txt')
      // Outil « perso » : prend la version Confluence comme résultat et note le dossier de travail.
      const script = path.join(tmp, 'take-remote.mjs')
      fs.writeFileSync(
        script,
        `import fs from 'node:fs'; fs.copyFileSync(process.argv[2], process.argv[3]); fs.appendFileSync(${JSON.stringify(seen)}, process.argv[3] + '\\n')`,
      )
      const doc = (rel: string, remote: string) => ({
        absDoc: path.join(tmp, rel),
        relPath: rel,
        markedText: '<<<<<<< local\nx\n=======\ny\n>>>>>>> confluence\n',
        localText: 'x\n',
        baseText: 'b\n',
        remoteText: remote,
        conflicts: 1,
      })
      const resolved = await resolveConflicts({
        tool: {kind: 'custom', command: `node "${script}" $REMOTE $MERGED`},
        root,
        docs: [doc('docs/a.md', '![i](img/i.png)\n'), doc('docs/sous/b.md', 'B\n')],
      })
      assert.deepEqual(
        Object.fromEntries(resolved!),
        {'docs/a.md': '![i](img/i.png)\n', 'docs/sous/b.md': 'B\n'},
      )
      const merged = fs.readFileSync(seen, 'utf8').trim().split('\n')
      assert.deepEqual(merged, [path.join(root, 'docs', 'a', 'a.merge.md'), path.join(root, 'docs', 'sous', 'b', 'b.merge.md')])
      assert.equal(fs.existsSync(path.join(tmp, '.codoc')), false)
    } finally {
      fs.rmSync(tmp, {recursive: true, force: true})
    }
  })
})
