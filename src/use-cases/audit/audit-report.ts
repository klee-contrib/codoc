// Restitution de l'audit de conversion : ligne terminal par page, synthèse, rapport markdown détaillé.

import {changeExcerpt, FeatureDelta} from '../../services/conversion/fidelity/fidelity.js'
import {ansi} from '../../services/log/logger.js'
import {AuditConversionResult, AuditedPage, AuditFailure} from './audit-conversion.js'

export interface AuditSummary {
  total: number
  identical: number
  format: number
  content: number
  /** Pages dont le .md re-tiré après publish diffère du premier pull. */
  unstable: number
  /** Pages où le publish ajoute / retire un sommaire (hors score). */
  tocAdded: number
  tocRemoved: number
  failures: number
  /** Fonctionnalités perdues, par nombre de pages touchées. */
  lost: Array<{feature: string; pages: number; occurrences: number}>
}

const pct = (score: number) => `${Math.floor(score * 100)} %`

const lostFeatures = (features: FeatureDelta[]) => features.filter((f) => f.before > f.after)
const addedFeatures = (features: FeatureDelta[]) => features.filter((f) => f.after > f.before)

export function summarizeAudit(result: AuditConversionResult): AuditSummary {
  const count = (v: string) => result.pages.filter((p) => p.audit.verdict === v).length
  const lost = new Map<string, {pages: number; occurrences: number}>()
  for (const p of result.pages) {
    for (const f of lostFeatures(p.audit.features)) {
      const cur = lost.get(f.feature) ?? {pages: 0, occurrences: 0}
      lost.set(f.feature, {pages: cur.pages + 1, occurrences: cur.occurrences + f.before - f.after})
    }
  }
  return {
    total: result.pages.length,
    identical: count('identical'),
    format: count('format'),
    content: count('content'),
    unstable: result.pages.filter((p) => !p.audit.markdownStable).length,
    tocAdded: result.pages.filter((p) => p.audit.toc.after > p.audit.toc.before).length,
    tocRemoved: result.pages.filter((p) => p.audit.toc.after < p.audit.toc.before).length,
    failures: result.failures.length,
    lost: [...lost]
      .map(([feature, v]) => ({feature, ...v}))
      .sort((a, b) => b.pages - a.pages || b.occurrences - a.occurrences || a.feature.localeCompare(b.feature)),
  }
}

// ─────────────────────────────── Terminal ───────────────────────────────

const blockStats = (p: AuditedPage) => {
  const {modified, removed, added} = p.audit.blocks
  return [
    modified && `${modified} modifié(s)`,
    removed && `${removed} supprimé(s)`,
    added && `${added} ajouté(s)`,
  ].filter(Boolean)
}

/** Ex. `⚠️   87 %  [prod] Ma page  - 2 modifié(s) ; perd : macro:jira, ac:image[ac:align]` */
export function auditPageLine(p: AuditedPage | AuditFailure): string {
  if ('error' in p) return `❌  échec  [${p.env}] ${p.title ?? p.pageId}  - ${p.error}`
  const {verdict, score, text, features} = p.audit
  const icon = verdict === 'identical' ? '✅' : verdict === 'format' ? '⚠️ ' : '❌'
  const details = [...blockStats(p)]
  if (text.lost || text.added) details.push(`texte -${text.lost}/+${text.added} mot(s)`)
  const lost = lostFeatures(features).map((f) => f.feature)
  if (lost.length) details.push(`perd : ${lost.slice(0, 4).join(', ')}${lost.length > 4 ? '…' : ''}`)
  if (!p.audit.markdownStable) details.push('markdown instable')
  const tail = details.length ? ansi.dim(`  - ${details.join(' ; ')}`) : ''
  return `${icon} ${pct(score).padStart(5)}  [${p.env}] ${ansi.link(p.title, p.url)}${tail}`
}

export function auditSummaryLines(s: AuditSummary): string[] {
  const lines = [
    `${s.total} page(s) auditée(s) : ${s.identical} identique(s), ${s.format} mise(s) en forme modifiée(s), ` +
      `${s.content} texte modifié${s.failures ? `, ${s.failures} échec(s)` : ''}.`,
  ]
  if (s.unstable) lines.push(`${s.unstable} page(s) au markdown instable (re-pull après publish ≠ pull).`)
  if (s.tocAdded) lines.push(`${s.tocAdded} page(s) recevraient un sommaire (generateSummary), non compté dans la fidélité.`)
  if (s.tocRemoved) lines.push(`${s.tocRemoved} page(s) perdraient leur sommaire (generateSummary: false).`)
  if (s.lost.length) {
    lines.push('Pertes les plus fréquentes :')
    for (const l of s.lost.slice(0, 8)) lines.push(`  ${l.feature}  (${l.pages} page(s), ${l.occurrences} occurrence(s))`)
  }
  return lines
}

// ─────────────────────────────── Rapport markdown ───────────────────────────────

const MAX_CHANGES = 30
const MAX_BLOCK = 400

/** Bloc de code dont la clôture ne peut pas apparaître dans le contenu. */
function fence(lang: string, body: string): string {
  const longest = Math.max(2, ...(body.match(/`+/g) ?? []).map((m) => m.length))
  const f = '`'.repeat(longest + 1)
  return `${f}${lang}\n${body}\n${f}`
}

const oneLine = (s: string) => s.replace(/\r?\n/g, '⏎')
const clip = (s: string) => (s.length > MAX_BLOCK ? `${s.slice(0, MAX_BLOCK)}…` : s)
const cell = (s: string) => s.replace(/\|/g, '\\|')

function anchor(p: AuditedPage): string {
  return `page-${p.env}-${p.pageId}`
}

function tocState({before, after}: AuditedPage['audit']['toc']): string | undefined {
  if (before === after) return before ? 'conservé' : undefined
  return after > before ? 'ajouté par le publish (`generateSummary`)' : 'perdu (`generateSummary: false`)'
}

function pageSection(p: AuditedPage): string {
  const {audit} = p
  const {blocks, text} = audit
  const drift = audit.markdownDrift
  const toc = tocState(audit.toc)
  const out = [
    `<a id="${anchor(p)}"></a>`,
    `## ${p.title} [${p.env}] - ${pct(audit.score)} (${audit.verdict})`,
    '',
    `- Page : ${p.url}`,
    `- Fichier local simulé : \`${p.sourceFile}\`${p.maintainedIn ? ` (maintainedIn: ${p.maintainedIn})` : ''}`,
    `- Blocs : ${blocks.before} → ${blocks.after} (${blocks.identical} identique(s), ${blocks.modified} modifié(s), ` +
      `${blocks.removed} supprimé(s), ${blocks.added} ajouté(s))`,
    `- Texte : ${text.words} mot(s), ${text.lost} perdu(s), ${text.added} ajouté(s)` +
      (text.lostSample.length ? ` - perdus : ${text.lostSample.join(', ')}` : '') +
      (text.addedSample.length ? ` - ajoutés : ${text.addedSample.join(', ')}` : ''),
    `- Markdown stable (re-pull après publish = pull) : ${drift ? `**non** (diffère dès la ligne ${drift.line})` : 'oui'}`,
    `- Bandeau « Généré le » ajouté au publish : ${audit.bannerAdded ? 'oui' : 'non (déjà présent)'}`,
  ]
  if (toc) out.push(`- Sommaire (toc, hors score) : ${toc}`)
  if (drift) out.push('', fence('diff', `- ${clip(drift.pulled)}\n+ ${clip(drift.repulled)}`))

  if (audit.features.length) {
    out.push('', '### Fonctionnalités modifiées', '', '| Fonctionnalité | Avant | Après |', '|---|---:|---:|')
    for (const f of [...lostFeatures(audit.features), ...addedFeatures(audit.features)]) {
      out.push(`| \`${cell(f.feature)}\` | ${f.before} | ${f.after} |`)
    }
  }

  if (audit.changes.length) {
    out.push('', `### Différences (${audit.changes.length} bloc(s))`, '')
    for (const [i, c] of audit.changes.slice(0, MAX_CHANGES).entries()) {
      const label = c.kind === 'modified' ? 'modifié' : c.kind === 'removed' ? 'supprimé' : 'ajouté'
      let body: string
      if (c.kind === 'modified') {
        const {before, after} = changeExcerpt(c.before!, c.after!)
        body = `- ${oneLine(before)}\n+ ${oneLine(after)}`
      } else {
        body = c.kind === 'removed' ? `- ${clip(oneLine(c.before!))}` : `+ ${clip(oneLine(c.after!))}`
      }
      out.push(`${i + 1}. Bloc ${label}`, '', fence('diff', body), '')
    }
    if (audit.changes.length > MAX_CHANGES) out.push(`… ${audit.changes.length - MAX_CHANGES} autre(s) bloc(s).`, '')
  }
  return out.join('\n').trimEnd()
}

/** Rapport markdown complet (synthèse + détail par page, diffs `[-avant-]` / `{+après+}` du Storage Format). */
export function formatAuditReport(
  result: AuditConversionResult,
  generatedAt = new Date().toLocaleString('fr-FR'),
): string {
  const s = summarizeAudit(result)
  const out = [
    '# Audit de conversion codoc',
    '',
    `> Simulation pull (Confluence → .md) puis publish (.md → Confluence) de chaque page, sans rien modifier. ` +
      `Généré le ${generatedAt}.`,
    '>',
    '> Fidélité = part des blocs conservés à l’identique. `format` : même texte, mise en forme ou macros ' +
      'modifiées ; `content` : texte modifié. Dans les diffs, `[-…-]` est perdu et `{+…+}` ajouté par le publish.',
    '',
    '| | Pages |',
    '|---|---:|',
    `| Identiques (100 %) | ${s.identical} |`,
    `| Mise en forme modifiée | ${s.format} |`,
    `| Texte modifié | ${s.content} |`,
    `| Markdown instable | ${s.unstable} |`,
    `| Sommaire ajouté (hors score) | ${s.tocAdded} |`,
    `| Sommaire perdu (hors score) | ${s.tocRemoved} |`,
    `| Échecs | ${s.failures} |`,
  ]

  if (s.lost.length) {
    out.push('', '## Pertes les plus fréquentes', '', '| Fonctionnalité | Pages | Occurrences |', '|---|---:|---:|')
    for (const l of s.lost) out.push(`| \`${cell(l.feature)}\` | ${l.pages} | ${l.occurrences} |`)
  }

  const pages = [...result.pages].sort((a, b) => a.audit.score - b.audit.score || (a.title ?? '').localeCompare(b.title ?? '', 'fr'))
  if (pages.length) {
    out.push('', '## Pages', '', '| Page | Env | Fidélité | Verdict | Pertes |', '|---|---|---:|---|---|')
    for (const p of pages) {
      const lost = lostFeatures(p.audit.features).map((f) => `\`${cell(f.feature)}\``)
      out.push(
        `| [${cell(p.title)}](#${anchor(p)}) | ${p.env} | ${pct(p.audit.score)} | ${p.audit.verdict} | ` +
          `${lost.slice(0, 5).join(', ')}${lost.length > 5 ? '…' : ''} |`,
      )
    }
  }

  if (result.failures.length) {
    out.push('', '## Échecs', '')
    for (const f of result.failures) out.push(`- [${f.env}] ${f.title ?? f.pageId} : ${f.error}`)
  }

  for (const p of pages.filter((x) => x.audit.verdict !== 'identical' || x.audit.markdownDrift)) out.push('', pageSection(p))
  return `${out.join('\n')}\n`
}
