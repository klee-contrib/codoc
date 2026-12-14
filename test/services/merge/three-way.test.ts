import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {describe, it} from 'node:test'

import {execa} from 'execa'

import {
  findIntellijLauncher,
  hostEditorCli,
  mergeCommandLine,
  mergeListCommandLine,
  mergeSideFiles,
  parseMergeTool,
  mergeToolChoices,
} from '../../../src/services/merge/merge-tool.js'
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

  it('ignore un exemple de conflit git dans un bloc de code, pas un conflit codoc', () => {
    const example = '```diff\n<<<<<<< HEAD\na\n=======\nb\n>>>>>>> feature\n```\n'
    assert.ok(!hasConflictMarkers(`Exemple :\n\n${example}\nfin\n`))
    assert.ok(
      !hasConflictMarkers('~~~~\n```\n<<<<<<< HEAD\n```\n~~~~\n'),
      'clôture plus courte ou d’un autre type : bloc toujours ouvert',
    )
    assert.ok(hasConflictMarkers(`${example}<<<<<<< HEAD\n`), 'hors bloc : compte')
    assert.ok(
      hasConflictMarkers('```ts\n<<<<<<< local\nx\n=======\ny\n>>>>>>> confluence\n```\n'),
      'conflit codoc dans du code',
    )
  })
})

describe('hostEditorCli', () => {
  it('reconnaît le terminal intégré de Kiro ou de VS Code', () => {
    assert.strictEqual(
      hostEditorCli({TERM_PROGRAM: 'vscode', VSCODE_GIT_ASKPASS_NODE: 'C:\\Programs\\Kiro\\Kiro.exe'}),
      'kiro',
    )
    assert.strictEqual(
      hostEditorCli({TERM_PROGRAM: 'vscode', VSCODE_GIT_ASKPASS_NODE: 'C:\\VS Code\\Code.exe'}),
      'code',
    )
    assert.strictEqual(hostEditorCli({TERMINAL_EMULATOR: 'JetBrains-JediTerm'}), 'idea')
    assert.strictEqual(hostEditorCli({}), undefined)
  })
})

describe('mergeToolChoices', () => {
  it("propose l'éditeur codoc et le natif pour VS Code / Kiro, codoc grisé sans l'extension", () => {
    const choices = mergeToolChoices(['code', 'kiro', 'idea'], new Set(['code']))
    assert.deepStrictEqual(
      choices.map((c) => [c.value, c.disabled]),
      [
        ['code-codoc', undefined],
        ['code-native', undefined],
        ['kiro-codoc', 'extension codoc absente de Kiro'],
        ['kiro-native', undefined],
        ['idea-codoc', undefined],
        ['idea-native', undefined],
        ['none', undefined],
      ],
    )
    for (const c of choices.filter((c) => c.value !== 'none')) assert.ok(parseMergeTool(c.value))
  })
})

describe('parseMergeTool', () => {
  it('reconnaît les outils connus', () => {
    assert.deepStrictEqual(parseMergeTool('VSCode'), {kind: 'vscode', cli: 'code'})
    assert.deepStrictEqual(parseMergeTool('Kiro'), {kind: 'vscode', cli: 'kiro'})
    assert.deepStrictEqual(parseMergeTool('intellij'), {kind: 'idea', cli: 'idea'})
    assert.deepStrictEqual(parseMergeTool('idea64'), {kind: 'idea', cli: 'idea64'})
    assert.deepStrictEqual(parseMergeTool('none'), {kind: 'none'})
    assert.deepStrictEqual(parseMergeTool('Kiro-Native'), {kind: 'vscode', cli: 'kiro', editor: 'native'})
    assert.deepStrictEqual(parseMergeTool('vscode-codoc'), {kind: 'vscode', cli: 'code', editor: 'codoc'})
    assert.deepStrictEqual(parseMergeTool('idea-codoc'), {kind: 'idea', cli: 'idea', editor: 'codoc'})
    assert.deepStrictEqual(parseMergeTool('IntelliJ-Native'), {kind: 'idea', cli: 'idea', editor: 'native'})
    assert.deepStrictEqual(parseMergeTool('idea64-codoc'), {kind: 'idea', cli: 'idea64', editor: 'codoc'})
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

describe('findIntellijLauncher', () => {
  it("retrouve l'installation IntelliJ la plus récente hors PATH (Windows)", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'codoc-idea-'))
    for (const v of ['2025.3', '2026.2.3']) {
      const bin = path.join(root, 'JetBrains', `IntelliJ IDEA ${v}`, 'bin')
      fs.mkdirSync(bin, {recursive: true})
      fs.writeFileSync(path.join(bin, 'idea64.exe'), '')
    }
    assert.strictEqual(
      findIntellijLauncher({ProgramFiles: root}, 'win32'),
      path.join(root, 'JetBrains', 'IntelliJ IDEA 2026.2.3', 'bin', 'idea64.exe'),
    )
    assert.strictEqual(findIntellijLauncher({ProgramFiles: path.join(root, 'absent')}, 'win32'), undefined)
  })

  it('un chemin de lanceur IntelliJ dans CODOC_MERGE_TOOL donne l’outil idea', () => {
    const cli = 'C:\\Program Files\\JetBrains\\IntelliJ IDEA 2026.2.3\\bin\\idea64.exe'
    assert.deepStrictEqual(parseMergeTool(cli), {kind: 'idea', cli})
    assert.deepStrictEqual(parseMergeTool(`${cli}-codoc`), {kind: 'idea', cli, editor: 'codoc'})
    assert.deepStrictEqual(parseMergeTool('/opt/bin/meld $LOCAL'), {kind: 'custom', command: '/opt/bin/meld $LOCAL'})
  })
})

describe('mergeCommandLine', () => {
  const dir = path.join(os.tmpdir(), 'codoc merge test')
  const f = {
    local: path.join(dir, '2eme page.local.md'),
    remote: path.join(dir, '2eme page.confluence.md'),
    base: path.join(dir, '2eme page.base.md'),
    merged: path.join(dir, '2eme page.merge.md'),
  }

  it('quote chaque chemin, pas le nom du CLI', () => {
    assert.strictEqual(
      mergeCommandLine({kind: 'vscode', cli: 'kiro'}, f),
      `kiro --wait --merge "${f.local}" "${f.remote}" "${f.base}" "${f.merged}"`,
    )
    assert.strictEqual(mergeCommandLine({kind: 'none'}, f), undefined)
  })

  it("ouvre l'éditeur codoc sur le seul résultat", () => {
    assert.strictEqual(mergeCommandLine({kind: 'vscode', cli: 'code', editor: 'codoc'}, f), `code --wait "${f.merged}"`)
  })

  it('ouvre la liste des docs en conflit et attend sa fermeture', () => {
    const list = path.join(dir, 'conflits.json')
    assert.strictEqual(mergeListCommandLine('kiro', list), `kiro --wait "${list}"`)
    const idea = 'C:\\Program Files\\JetBrains\\IntelliJ IDEA 2026.2.3\\bin\\idea64.exe'
    assert.strictEqual(mergeListCommandLine(idea, list), `"${idea}" --wait "${list}"`)
  })

  it("ouvre l'éditeur codoc d'IntelliJ sur le seul résultat", () => {
    assert.strictEqual(mergeCommandLine({kind: 'idea', cli: 'idea', editor: 'codoc'}, f), `idea --wait "${f.merged}"`)
    assert.strictEqual(
      mergeCommandLine({kind: 'idea', cli: 'idea', editor: 'native'}, f),
      `idea merge "${f.local}" "${f.remote}" "${f.base}" "${f.merged}"`,
    )
  })

  it('quote un lanceur IntelliJ dont le chemin contient des espaces', () => {
    const cli = 'C:\\Program Files\\JetBrains\\IntelliJ IDEA 2026.2.3\\bin\\idea64.exe'
    assert.strictEqual(
      mergeCommandLine({kind: 'idea', cli}, f),
      `"${cli}" merge "${f.local}" "${f.remote}" "${f.base}" "${f.merged}"`,
    )
  })

  it('transmet les chemins avec espaces intacts au programme lancé', async () => {
    fs.mkdirSync(dir, {recursive: true})
    const script = path.join(dir, 'argv.cjs')
    fs.writeFileSync(script, 'process.stdout.write(JSON.stringify(process.argv.slice(2)))')
    const cmd = mergeCommandLine({kind: 'custom', command: `node "${script}" $LOCAL $REMOTE $BASE $MERGED`}, f)!
    const {stdout} = await execa(cmd, {shell: true})
    assert.deepStrictEqual(JSON.parse(stdout), [f.local, f.remote, f.base, f.merged])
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
