// Comparaison de deux versions Storage Format d'une page (avant / après aller-retour de conversion) :
// diff par blocs, bilan des fonctionnalités Confluence perdues/ajoutées, fidélité du texte.

import {normalizeTree, parseStorage, serializeNode, textContent, XElement, XNode} from './storage-tree.js'
import {replaceSwaggerExtensions, swaggerExtensionXml} from '../shared/openapi-extension.js'

export type BlockChangeKind = 'modified' | 'removed' | 'added'

export interface BlockChange {
  kind: BlockChangeKind
  /** Bloc d'origine (forme canonique), absent pour un ajout. */
  before?: string
  /** Bloc après aller-retour (forme canonique), absent pour une suppression. */
  after?: string
}

export interface FeatureDelta {
  /** `macro:<nom>`, `macro:<nom>@<paramètre>`, `<balise>`, `<balise>[<attribut>]` ou `style:<propriété>`. */
  feature: string
  before: number
  after: number
}

/** identical : rien ne change ; format : même texte, mise en forme/structure différente ; content : texte modifié. */
export type FidelityVerdict = 'identical' | 'format' | 'content'

export interface FidelityReport {
  blocks: {before: number; after: number; identical: number; modified: number; removed: number; added: number}
  /** Part des blocs conservés à l'identique (0..1). */
  score: number
  verdict: FidelityVerdict
  changes: BlockChange[]
  /** Fonctionnalités dont le nombre d'occurrences change, pertes d'abord. */
  features: FeatureDelta[]
  text: {words: number; lost: number; added: number; lostSample: string[]; addedSample: string[]}
  /** Sommaires (macro toc) avant/après : comptés à part, ils n'entrent ni dans les blocs ni dans le verdict. */
  toc: {before: number; after: number}
}

// ──────────────── Bandeau « Généré le » des anciennes versions de codoc (ignoré) ────────────────

const isCodocBanner = (n: XNode): boolean =>
  n.type === 'el' &&
  n.name === 'ac:structured-macro' &&
  n.attrs['ac:name'] === 'info' &&
  /Généré le/.test(textContent(n))

// Sommaire : paramètres par défaut omis au pull → compté à part (présence avant/après), hors blocs et fonctionnalités.
const isToc = (n: XNode): boolean => n.type === 'el' && n.name === 'ac:structured-macro' && n.attrs['ac:name'] === 'toc'

/** Retire `drop` de l'arbre (à toute profondeur) ; renvoie l'arbre et le nombre de nœuds retirés. */
function prune(nodes: XNode[], drop: (n: XNode) => boolean): {nodes: XNode[]; removed: number} {
  let removed = 0
  const out: XNode[] = []
  for (const n of nodes) {
    if (drop(n)) {
      removed++
    } else if (n.type === 'el') {
      const sub = prune(n.children, drop)
      removed += sub.removed
      out.push({...n, children: sub.nodes})
    } else {
      out.push(n)
    }
  }
  return {nodes: out, removed}
}

// ─────────────────────────────── Blocs ───────────────────────────────

const LAYOUT = new Set(['ac:layout', 'ac:layout-section', 'ac:layout-cell'])

/** Blocs de premier niveau ; les mises en page (colonnes) sont traversées - leur perte est comptée dans les fonctionnalités. */
function topBlocks(nodes: XNode[]): XNode[] {
  return nodes.flatMap((n) => (n.type === 'el' && LAYOUT.has(n.name) ? topBlocks(n.children) : [n]))
}

function canonicalBlocks(storageXml: string): {tree: XNode[]; blocks: string[]; toc: number} {
  // Extension swagger comparée sur ce que codoc en garde (définition, réglages, largeur) : le contexte que l'éditeur
  // y ajoute (compte, page, identifiants) est recalculé par Confluence.
  const canonical = replaceSwaggerExtensions(storageXml, swaggerExtensionXml)
  const {nodes: tree, removed: toc} = prune(
    prune(normalizeTree(parseStorage(canonical)), isCodocBanner).nodes,
    isToc,
  )
  return {tree, blocks: topBlocks(tree).map(serializeNode), toc}
}

const rootName = (block: string) => block.match(/^<([^\s/>]+)/)?.[1] ?? '#text'

/** Sous-suite commune la plus longue → paires d'index (i dans a, j dans b) des blocs identiques. */
function lcsPairs(a: string[], b: string[]): Array<[number, number]> {
  const n = a.length
  const m = b.length
  const dp = new Uint32Array((n + 1) * (m + 1))
  const at = (i: number, j: number) => i * (m + 1) + j
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[at(i, j)] = a[i] === b[j] ? dp[at(i + 1, j + 1)] + 1 : Math.max(dp[at(i + 1, j)], dp[at(i, j + 1)])
    }
  }
  const pairs: Array<[number, number]> = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      pairs.push([i++, j++])
    } else if (dp[at(i + 1, j)] >= dp[at(i, j + 1)]) {
      i++
    } else {
      j++
    }
  }
  return pairs
}

/** Entre deux blocs identiques : appariement en ordre des blocs de même balise (modifiés), le reste supprimé/ajouté. */
function pairGap(removed: string[], added: string[]): BlockChange[] {
  const out: BlockChange[] = []
  let next = 0
  for (const before of removed) {
    const j = added.findIndex((b, k) => k >= next && rootName(b) === rootName(before))
    if (j < 0) {
      out.push({kind: 'removed', before})
      continue
    }
    for (const after of added.slice(next, j)) out.push({kind: 'added', after})
    out.push({kind: 'modified', before, after: added[j]})
    next = j + 1
  }
  for (const after of added.slice(next)) out.push({kind: 'added', after})
  return out
}

// Ex. `diffBlocks(["<p>a</p>","<p>b</p>"], ["<p>a</p>","<p>B</p>","<hr/>"])` → `[{kind:"modified",before:"<p>b</p>",after:"<p>B</p>"},{kind:"added",after:"<hr/>"}]`
export function diffBlocks(a: string[], b: string[]): BlockChange[] {
  const changes: BlockChange[] = []
  let i = 0
  let j = 0
  for (const [pi, pj] of [...lcsPairs(a, b), [a.length, b.length] as [number, number]]) {
    changes.push(...pairGap(a.slice(i, pi), b.slice(j, pj)))
    i = pi + 1
    j = pj + 1
  }
  return changes
}

// ─────────────────────────────── Fonctionnalités ───────────────────────────────

/** Inventaire des fonctionnalités Confluence présentes (macros, balises, attributs, styles). */
export function collectFeatures(nodes: XNode[], out = new Map<string, number>()): Map<string, number> {
  const inc = (k: string) => out.set(k, (out.get(k) ?? 0) + 1)
  for (const n of nodes) {
    if (n.type !== 'el') continue
    if (n.name === 'ac:structured-macro') {
      const macro = n.attrs['ac:name'] ?? '?'
      inc(`macro:${macro}`)
      for (const c of n.children) {
        if (c.type === 'el' && c.name === 'ac:parameter') inc(`macro:${macro}@${c.attrs['ac:name'] ?? '?'}`)
      }
      for (const k of Object.keys(n.attrs)) if (k !== 'ac:name') inc(`macro:${macro}[${k}]`)
    } else if (n.name !== 'ac:parameter') {
      if (n.name !== 'p') inc(n.name)
      for (const [k, v] of Object.entries(n.attrs)) {
        if (k !== 'style') {
          inc(`${n.name}[${k}]`)
          continue
        }
        for (const decl of v.split(';')) {
          const prop = decl.split(':')[0]
          if (prop) inc(`style:${prop}`)
        }
      }
    }
    collectFeatures(n.children, out)
  }
  return out
}

function featureDeltas(before: Map<string, number>, after: Map<string, number>): FeatureDelta[] {
  const keys = new Set([...before.keys(), ...after.keys()])
  return [...keys]
    .map((feature) => ({feature, before: before.get(feature) ?? 0, after: after.get(feature) ?? 0}))
    .filter((d) => d.before !== d.after)
    .sort((x, y) => y.before - y.after - (x.before - x.after) || x.feature.localeCompare(y.feature))
}

// ─────────────────────────────── Texte ───────────────────────────────

/** Paramètres de macro visibles à l'écran (les autres sont de la configuration). */
const VISIBLE_PARAMS = new Set(['title'])

function visibleText(nodes: XNode[]): string {
  return nodes
    .map((n) => {
      if (n.type === 'text') return n.text
      const el = n as XElement
      if (el.name === 'ac:parameter' && !VISIBLE_PARAMS.has(el.attrs['ac:name'] ?? '')) return ''
      return visibleText(el.children)
    })
    .join(' ')
}

function wordBag(nodes: XNode[]): Map<string, number> {
  const bag = new Map<string, number>()
  for (const w of visibleText(nodes).toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) bag.set(w, (bag.get(w) ?? 0) + 1)
  return bag
}

function bagMinus(a: Map<string, number>, b: Map<string, number>): {count: number; sample: string[]} {
  let count = 0
  const sample: string[] = []
  for (const [w, n] of a) {
    const d = n - (b.get(w) ?? 0)
    if (d <= 0) continue
    count += d
    if (sample.length < 15) sample.push(w)
  }
  return {count, sample}
}

// ─────────────────────────────── Rapport ───────────────────────────────

/** Compare la page d'origine et sa version après aller-retour (bandeau « Généré le » et sommaires ignorés des deux côtés). */
export function compareStorage(beforeXml: string, afterXml: string): FidelityReport {
  const before = canonicalBlocks(beforeXml)
  const after = canonicalBlocks(afterXml)
  const changes = diffBlocks(before.blocks, after.blocks)
  const count = (k: BlockChangeKind) => changes.filter((c) => c.kind === k).length
  const blocks = {
    before: before.blocks.length,
    after: after.blocks.length,
    identical: before.blocks.length - count('modified') - count('removed'),
    modified: count('modified'),
    removed: count('removed'),
    added: count('added'),
  }

  const features = featureDeltas(collectFeatures(before.tree), collectFeatures(after.tree))
  const wordsBefore = wordBag(before.tree)
  const wordsAfter = wordBag(after.tree)
  const lost = bagMinus(wordsBefore, wordsAfter)
  const added = bagMinus(wordsAfter, wordsBefore)
  const words = [...wordsBefore.values()].reduce((s, n) => s + n, 0)

  const verdict: FidelityVerdict =
    lost.count || added.count ? 'content' : changes.length || features.length ? 'format' : 'identical'
  const denom = Math.max(blocks.before, blocks.after)

  return {
    blocks,
    score: denom ? blocks.identical / denom : 1,
    verdict,
    changes,
    features,
    text: {words, lost: lost.count, added: added.count, lostSample: lost.sample, addedSample: added.sample},
    toc: {before: before.toc, after: after.toc},
  }
}

/**
 * Extrait lisible d'une modification : contexte commun + partie divergente entre `[-…-]` (avant) / `{+…+}` (après).
 * Ex. `changeExcerpt("<p>Bonjour Alice</p>", "<p>Bonjour Bob</p>")` → `{before: "<p>Bonjour [-Alice-]</p>", after: "<p>Bonjour {+Bob+}</p>"}`
 */
export function changeExcerpt(a: string, b: string, context = 60, maxMiddle = 300): {before: string; after: string} {
  let p = 0
  while (p < a.length && p < b.length && a[p] === b[p]) p++
  let s = 0
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++
  const cut = (x: string) => (x.length > maxMiddle ? `${x.slice(0, maxMiddle)}…` : x)
  const head = `${p > context ? '…' : ''}${a.slice(Math.max(0, p - context), p)}`
  const tail = (x: string) => `${x.slice(x.length - s, x.length - s + context)}${s > context ? '…' : ''}`
  const mark = (x: string, open: string, close: string) => (x ? `${open}${cut(x)}${close}` : '')
  return {
    before: `${head}${mark(a.slice(p, a.length - s), '[-', '-]')}${tail(a)}`,
    after: `${head}${mark(b.slice(p, b.length - s), '{+', '+}')}${tail(b)}`,
  }
}
