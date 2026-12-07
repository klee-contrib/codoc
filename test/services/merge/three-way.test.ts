import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {describe, it} from 'node:test'

import {hostEditorCli, mergeSideFiles, parseMergeTool} from '../../../src/services/merge/merge-tool.js'
import {hasConflictMarkers, threeWayMerge} from '../../../src/services/merge/three-way.js'

describe('threeWayMerge', () => {
  it('fusionne sans conflit des modifs sur des lignes distinctes', async () => {
    const res = await threeWayMerge('a\nb\nc\nD\ne\n', 'a\nb\nc\nd\ne\n', 'A\nb\nc\nd\ne\n')
    assert.deepStrictEqual(res, {text: 'A\nb\nc\nD\ne\n', conflicts: 0})
  })

  it('normalise les CRLF', async () => {
    const res = await threeWayMerge('A\r\nb\r\nc\r\nd\r\n', 'a\nb\nc\nd\n', 'a\r\nb\r\nc\r\nD\r\n')
    assert.deepStrictEqual(res, {text: 'A\nb\nc\nD\n', conflicts: 0})
  })

  it('signale un conflit avec marqueurs diff3', async () => {
    const res = await threeWayMerge('a\nX\nc\n', 'a\nb\nc\n', 'a\nY\nc\n')
    assert.strictEqual(res.conflicts, 1)
    assert.match(res.text, /^<{7} local$/m)
    assert.match(res.text, /^\|{7} base$/m)
    assert.match(res.text, /^>{7} confluence$/m)
    assert.ok(hasConflictMarkers(res.text))
  })
})

describe('hasConflictMarkers', () => {
  it('détecte les marqueurs', () => {
    assert.ok(hasConflictMarkers('<<<<<<< local\na\n=======\nb\n>>>>>>> confluence\n'))
  })

  it('ignore un souligné setext ou du texte ordinaire', () => {
    assert.ok(!hasConflictMarkers('Titre\n=======\ntexte <<<<<<<< x\n'))
  })

  it("ignore un exemple de conflit git dans un bloc de code, pas un conflit codoc", () => {
    const example = '```diff\n<<<<<<< HEAD\na\n=======\nb\n>>>>>>> feature\n```\n'
    assert.ok(!hasConflictMarkers(`Exemple :\n\n${example}\nfin\n`))
    assert.ok(!hasConflictMarkers('~~~~\n```\n<<<<<<< HEAD\n```\n~~~~\n'), 'clôture plus courte ou d’un autre type : bloc toujours ouvert')
    assert.ok(hasConflictMarkers(`${example}<<<<<<< HEAD\n`), 'hors bloc : compte')
    assert.ok(hasConflictMarkers('```ts\n<<<<<<< local\nx\n=======\ny\n>>>>>>> confluence\n```\n'), 'conflit codoc dans du code')
  })
})

describe('hostEditorCli', () => {
  it('reconnaît le terminal intégré de Kiro ou de VS Code', () => {
    assert.strictEqual(hostEditorCli({TERM_PROGRAM: 'vscode', VSCODE_GIT_ASKPASS_NODE: 'C:\\Programs\\Kiro\\Kiro.exe'}), 'kiro')
    assert.strictEqual(hostEditorCli({TERM_PROGRAM: 'vscode', VSCODE_GIT_ASKPASS_NODE: 'C:\\VS Code\\Code.exe'}), 'code')
    assert.strictEqual(hostEditorCli({TERMINAL_EMULATOR: 'JetBrains-JediTerm'}), 'idea')
    assert.strictEqual(hostEditorCli({}), undefined)
  })
})

describe('parseMergeTool', () => {
  it('reconnaît les outils connus', () => {
    assert.deepStrictEqual(parseMergeTool('VSCode'), {kind: 'vscode', cli: 'code'})
    assert.deepStrictEqual(parseMergeTool('Kiro'), {kind: 'vscode', cli: 'kiro'})
    assert.deepStrictEqual(parseMergeTool('intellij'), {kind: 'idea', cli: 'idea'})
    assert.deepStrictEqual(parseMergeTool('idea64'), {kind: 'idea', cli: 'idea64'})
    assert.deepStrictEqual(parseMergeTool('none'), {kind: 'none'})
  })

  it('vide → undefined (auto-détection)', () => {
    assert.strictEqual(parseMergeTool(undefined), undefined)
    assert.strictEqual(parseMergeTool('  '), undefined)
  })

  it('autre valeur → commande perso', () => {
    assert.deepStrictEqual(parseMergeTool('meld $LOCAL $BASE $REMOTE -o $MERGED'), {
      kind: 'custom',
      command: 'meld $LOCAL $BASE $REMOTE -o $MERGED',
    })
  })
})

describe('mergeSideFiles', () => {
  it("n'écrase pas une doc existante nommée comme une version de merge", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codoc-side-'))
    try {
      const md = path.join(dir, 'x.md')
      assert.strictEqual(mergeSideFiles(md).local, path.join(dir, 'x.local.md'))
      assert.strictEqual(mergeSideFiles(md).merged, path.join(dir, 'x.merge.md'))
      fs.writeFileSync(path.join(dir, 'x.confluence.md'), 'doc réelle')
      const files = mergeSideFiles(md)
      assert.deepStrictEqual(
        [files.local, files.base, files.remote].map((f) => path.basename(f)),
        ['x.2.local.md', 'x.2.base.md', 'x.2.confluence.md'],
      )
    } finally {
      fs.rmSync(dir, {recursive: true, force: true})
    }
  })
})
