import assert from 'node:assert/strict'
import {describe, it, snapshot} from 'node:test'

import {changeExcerpt, compareStorage, diffBlocks} from '../../../../src/services/conversion/fidelity/fidelity.js'
import {auditStorageRoundTrip} from '../../../../src/services/conversion/fidelity/round-trip.js'
import {
  normalizeStyle,
  normalizeTree,
  parseStorage,
  serializeNode,
} from '../../../../src/services/conversion/fidelity/storage-tree.js'
import {AuditConversionResult} from '../../../../src/use-cases/audit/audit-conversion.js'
import {formatAuditReport, summarizeAudit} from '../../../../src/use-cases/audit/audit-report.js'
import {XML_CASES} from '../corpus.js'

snapshot.setDefaultSnapshotSerializers([
  (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value, null, 2)),
])

const canon = (xml: string) => normalizeTree(parseStorage(xml)).map(serializeNode).join('')

const BANNER =
  '<ac:structured-macro ac:name="info"><ac:rich-text-body><p>Généré le 01/01/2026 depuis doc/x.md</p>' +
  '</ac:rich-text-body></ac:structured-macro>'

describe('storage-tree', () => {
  it('décode les entités, ferme les balises vides et tolère une fermeture orpheline', () => {
    assert.equal(canon('<p>a &amp; b&nbsp;c<br>d</p>'), '<p>a &amp; b c<br/>d</p>')
    assert.equal(canon('<div><p>x</p></span></div>'), '<div><p>x</p></div>')
  })

  it('ignore les identifiants volatils et trie les paramètres de macro', () => {
    assert.equal(
      canon(
        '<ac:structured-macro ac:name="code" ac:macro-id="x1"><ac:plain-text-body><![CDATA[a<b\r\nc  ]]>' +
          '</ac:plain-text-body><ac:parameter ac:name="z">1</ac:parameter><ac:parameter ac:name="a">2</ac:parameter>' +
          '</ac:structured-macro>',
      ),
      '<ac:structured-macro ac:name="code"><ac:parameter ac:name="a">2</ac:parameter>' +
        '<ac:parameter ac:name="z">1</ac:parameter><ac:plain-text-body>a&lt;b\nc</ac:plain-text-body></ac:structured-macro>',
    )
    assert.equal(canon('<p local-id="abc">x</p>'), '<p>x</p>')
  })

  it('normalise les styles (ordre, casse, couleurs)', () => {
    assert.equal(
      normalizeStyle('COLOR: rgb(255, 0, 0); font-weight:bold; background:#abc'),
      'background:#aabbcc;color:#ff0000;font-weight:bold',
    )
  })

  it('neutralise les espaces de mise en page, paragraphes vides et <p> unique de cellule', () => {
    assert.equal(
      canon('<table>\n  <tbody>\n <tr><td><p>cell</p></td><td><p>a</p><p>b</p></td></tr></tbody></table><p> </p><p><br/></p>'),
      '<table><tbody><tr><td>cell</td><td><p>a</p><p>b</p></td></tr></tbody></table>',
    )
    assert.equal(canon('<ul><li><p>item  one</p></li></ul>'), '<ul><li>item one</li></ul>')
  })

  it('neutralise valeurs par défaut, ids de tâche, <br> final et espaces de bord de mise en forme', () => {
    assert.equal(canon('<ol start="1"><li>a</li></ol>'), '<ol><li>a</li></ol>')
    assert.equal(canon('<table data-table-display-mode="default"><tbody/></table>'), '<table><tbody/></table>')
    assert.equal(canon('<p class="media-group">x</p>'), '<p>x</p>')
    assert.equal(canon('<p>a<br/></p><p style="text-align:center"/>'), '<p>a</p>')
    assert.equal(canon('<p><strong>a </strong>b<em> </em></p>'), '<p><strong>a</strong> b</p>')
    assert.equal(
      canon('<ac:task-list ac:task-list-id="l1"><ac:task><ac:task-id>7</ac:task-id><ac:task-uuid>u</ac:task-uuid>' +
        '<ac:task-status>incomplete</ac:task-status><ac:task-body><span class="placeholder-inline-tasks">x</span></ac:task-body></ac:task></ac:task-list>'),
      '<ac:task-list><ac:task><ac:task-status>incomplete</ac:task-status><ac:task-body>x</ac:task-body></ac:task></ac:task-list>',
    )
    assert.equal(
      canon('<ac:structured-macro ac:name="code"><ac:parameter ac:name="language">none</ac:parameter><ac:plain-text-body><![CDATA[x]]></ac:plain-text-body></ac:structured-macro>'),
      canon('<ac:structured-macro ac:name="code"><ac:plain-text-body><![CDATA[x]]></ac:plain-text-body></ac:structured-macro>'),
    )
  })
})

describe('fidelity', () => {
  it('diffBlocks apparie les blocs de même balise et isole ajouts / suppressions', () => {
    assert.deepEqual(diffBlocks(['<p>a</p>', '<p>b</p>'], ['<p>a</p>', '<p>B</p>', '<hr/>']), [
      {kind: 'modified', before: '<p>b</p>', after: '<p>B</p>'},
      {kind: 'added', after: '<hr/>'},
    ])
    assert.deepEqual(diffBlocks(['<h1>t</h1>', '<p>x</p>'], ['<p>x</p>']), [{kind: 'removed', before: '<h1>t</h1>'}])
  })

  it('changeExcerpt isole la partie divergente', () => {
    assert.deepEqual(changeExcerpt('<p>Bonjour Alice</p>', '<p>Bonjour Bob</p>'), {
      before: '<p>Bonjour [-Alice-]</p>',
      after: '<p>Bonjour {+Bob+}</p>',
    })
  })

  it('compareStorage : identique malgré identifiants et bandeau codoc', () => {
    const r = compareStorage('<p ac:local-id="1">Texte</p>', `${BANNER}<p>Texte</p>`)
    assert.equal(r.verdict, 'identical')
    assert.equal(r.score, 1)
  })

  it('compareStorage : perte de mise en forme sans perte de texte', () => {
    const r = compareStorage('<p>a</p><p><ac:image ac:align="center"><ri:attachment ri:filename="x.png"/></ac:image></p>', '<p>a</p><p><ac:image><ri:attachment ri:filename="x.png"/></ac:image></p>')
    assert.equal(r.verdict, 'format')
    assert.equal(r.score, 0.5)
    assert.deepEqual(r.features, [{feature: 'ac:image[ac:align]', before: 1, after: 0}])
    assert.deepEqual(r.blocks, {before: 2, after: 2, identical: 1, modified: 1, removed: 0, added: 0})
  })

  it('compareStorage : texte perdu (les paramètres de macro non visibles sont ignorés)', () => {
    const r = compareStorage(
      '<p>Livraison le <time datetime="2026-06-15">15 juin</time></p><ac:structured-macro ac:name="x"><ac:parameter ac:name="id">42</ac:parameter></ac:structured-macro>',
      '<p>Livraison le <time datetime="2026-06-15"/></p><ac:structured-macro ac:name="x"><ac:parameter ac:name="id">43</ac:parameter></ac:structured-macro>',
    )
    assert.equal(r.verdict, 'content')
    assert.deepEqual([r.text.lost, r.text.lostSample], [2, ['15', 'juin']])
  })
})

describe('aller-retour pull → publish sur le corpus', () => {
  for (const c of XML_CASES) {
    it(c.name, (t) => {
      const r = auditStorageRoundTrip(c.xml, {
        sourceFile: 'doc/golden.md',
        imgRelPath: c.imgRelPath,
        baseUrl: c.baseUrl,
        drawio: {macroName: 'drawio'},
      })
      t.assert.snapshot({
        verdict: r.verdict,
        score: Math.round(r.score * 100) / 100,
        markdownStable: r.markdownStable,
        ...(r.markdownDrift && {markdownDrift: r.markdownDrift}),
        ...((r.toc.before || r.toc.after) && {toc: r.toc}),
        features: r.features,
        text: {lost: r.text.lostSample, added: r.text.addedSample},
        changes: r.changes.map((ch) =>
          ch.kind === 'modified' ? {kind: ch.kind, ...changeExcerpt(ch.before!, ch.after!, 30)} : ch,
        ),
      })
    })
  }

  it('draw.io classique converti en PNG quand un dossier d’images est défini', () => {
    const c = XML_CASES.find((x) => x.name === 'drawio-classic')!
    const kept = auditStorageRoundTrip(c.xml, {sourceFile: 'doc/p.md', drawio: {macroName: 'drawio'}})
    const png = auditStorageRoundTrip(c.xml, {
      sourceFile: 'doc/p.md',
      imgRelPath: 'img',
      drawio: {macroName: 'drawio'},
    })
    assert.equal(kept.verdict, 'identical')
    // Le .drawio écrit à côté du PNG est republié : la macro revient (paramètres réduits), le diagramme n'est pas perdu.
    assert.match(png.republished, /<ac:structured-macro ac:name="drawio"/)
    assert.doesNotMatch(png.republished, /<ac:image/)
    assert.ok(png.markdownStable)
  })

  it('aucun sommaire ajouté à une page qui n’en a pas', () => {
    const r = auditStorageRoundTrip('<p>Texte</p>', {sourceFile: 'doc/p.md', drawio: {macroName: 'drawio'}})
    assert.deepEqual(r.toc, {before: 0, after: 0})
    assert.equal(r.verdict, 'identical')
    assert.doesNotMatch(r.republished, /Généré le/)
  })

  it('sommaire d’origine conservé (bloc `<!-- toc -->`), paramètres compris', () => {
    const toc = '<ac:layout><ac:layout-section><ac:layout-cell><ac:structured-macro ac:name="toc"><ac:parameter ac:name="maxLevel">2</ac:parameter></ac:structured-macro></ac:layout-cell></ac:layout-section></ac:layout>'
    const r = auditStorageRoundTrip(`${toc}<h2>Partie</h2><p>Texte</p>`, {sourceFile: 'doc/p.md', drawio: {macroName: 'drawio'}})
    assert.match(r.markdown, /^<!-- toc maxLevel=2 -->\n<!-- \/toc -->/)
    assert.ok(r.markdownStable)
    assert.match(r.republished, /<ac:structured-macro ac:name="toc"[^>]*>\s*<ac:parameter ac:name="maxLevel">2<\/ac:parameter>/)
    assert.deepEqual(r.toc, {before: 1, after: 1})
    assert.ok(!r.features.some((f) => f.feature.startsWith('macro:toc')))
  })

  it('bandeau codoc stocké en entités : retiré au pull, markdown stable', () => {
    const banner = '<ac:structured-macro ac:name="info"><ac:rich-text-body><p><strong>G&eacute;n&eacute;r&eacute; le :</strong> 2026-11-27</p></ac:rich-text-body></ac:structured-macro>'
    const r = auditStorageRoundTrip(`${banner}<h1>Titre</h1>`, {sourceFile: 'doc/p.md', drawio: {macroName: 'drawio'}})
    assert.equal(r.markdown, '# Titre')
    assert.ok(r.markdownStable)
  })
})

describe('rapport d’audit', () => {
  const page = (title: string, before: string, after: string) => ({
    env: 'prod',
    pageId: title,
    title,
    url: `https://x.atlassian.net/wiki/spaces/D/pages/${title}`,
    sourceFile: `doc/${title}.md`,
    maintainedIn: 'both' as const,
    audit: {...compareStorage(before, after), markdown: '', republished: after, markdownStable: true},
  })
  const unstable = (p: ReturnType<typeof page>) => ({
    ...p,
    audit: {...p.audit, markdownStable: false, markdownDrift: {line: 4, pulled: '```', repulled: '```none'}},
  })
  const result: AuditConversionResult = {
    pages: [
      page('ok', '<p>a</p>', '<p>a</p>'),
      page('img', '<p><ac:image ac:align="center"><ri:attachment ri:filename="x.png"/></ac:image></p>', '<p><ac:image><ri:attachment ri:filename="x.png"/></ac:image></p>'),
      unstable(page('mention', '<p>À <ri:user ri:account-id="1"/> et <ac:image ac:align="left"><ri:url ri:value="u"/></ac:image></p>', '<ac:structured-macro ac:name="toc"/><p>À et <ac:image><ri:url ri:value="u"/></ac:image></p>')),
    ],
    failures: [{env: 'prod', pageId: '9', title: 'ko', error: '404'}],
  }

  it('synthèse : verdicts et pertes les plus fréquentes', () => {
    const s = summarizeAudit(result)
    assert.deepEqual([s.total, s.identical, s.format, s.content, s.unstable, s.tocAdded, s.failures], [3, 1, 2, 0, 1, 1, 1])
    assert.deepEqual(s.lost[0], {feature: 'ac:image[ac:align]', pages: 2, occurrences: 2})
  })

  it('rapport markdown', (t) => {
    t.assert.snapshot(formatAuditReport(result))
  })
})
