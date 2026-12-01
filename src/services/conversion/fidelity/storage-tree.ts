// Arbre XML tolérant pour le Storage Format Confluence (sans dépendance de parseur) + forme canonique :
// sert à comparer deux versions d'une page en ignorant le bruit (ids techniques, ordre des attributs, blancs).

import {decodeHtmlEntities} from '../shared/xml-escaping.js'
import {emoticonIdentity} from '../shared/emoticons.js'
import {isPlainSection} from '../shared/layouts.js'

export interface XElement {
  type: 'el'
  name: string
  attrs: Record<string, string>
  children: XNode[]
}

export interface XText {
  type: 'text'
  text: string
  /** Contenu CDATA (corps de macro code…) : blancs significatifs, jamais réduits. */
  cdata?: boolean
}

export type XNode = XElement | XText

const VOID = new Set(['br', 'hr', 'img', 'col', 'input', 'meta', 'link', 'wbr', 'source', 'area', 'embed', 'track'])

// Entités → caractères (`&nbsp;` → U+00A0, réduit en espace comme tout blanc par normalizeTree).
const decodeEntities = decodeHtmlEntities

/** Index du `>` fermant la balise ouverte en `lt`, hors valeurs d'attributs entre guillemets ; -1 si absent. */
function tagEnd(xml: string, lt: number): number {
  let quote = ''
  for (let i = lt + 1; i < xml.length; i++) {
    const c = xml[i]
    if (quote) {
      if (c === quote) quote = ''
    } else if (c === '"' || c === "'") {
      quote = c
    } else if (c === '>') {
      return i
    }
  }
  return -1
}

const ATTR_RE = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g

/**
 * Storage Format → forêt de nœuds. Tolérant : balises orphelines ignorées, balises non fermées
 * fermées implicitement, `<` littéral gardé en texte. Noms d'éléments et d'attributs en minuscules.
 */
export function parseStorage(xml: string): XNode[] {
  const root: XElement = {type: 'el', name: '#root', attrs: {}, children: []}
  const stack: XElement[] = [root]
  const pushText = (text: string, cdata = false) => {
    if (text) stack[stack.length - 1].children.push(cdata ? {type: 'text', text, cdata} : {type: 'text', text})
  }

  let i = 0
  while (i < xml.length) {
    const lt = xml.indexOf('<', i)
    if (lt < 0) {
      pushText(decodeEntities(xml.slice(i)))
      break
    }
    if (lt > i) pushText(decodeEntities(xml.slice(i, lt)))

    if (xml.startsWith('<![CDATA[', lt)) {
      const end = xml.indexOf(']]>', lt + 9)
      pushText(xml.slice(lt + 9, end < 0 ? xml.length : end), true)
      i = end < 0 ? xml.length : end + 3
      continue
    }
    if (xml.startsWith('<!--', lt)) {
      const end = xml.indexOf('-->', lt + 4)
      i = end < 0 ? xml.length : end + 3
      continue
    }
    if (!/^<[A-Za-z/!?]/.test(xml.slice(lt, lt + 2))) {
      pushText('<')
      i = lt + 1
      continue
    }
    const end = tagEnd(xml, lt)
    if (end < 0) {
      pushText(decodeEntities(xml.slice(lt)))
      break
    }
    const raw = xml.slice(lt + 1, end)
    i = end + 1
    if (raw[0] === '!' || raw[0] === '?') continue // doctype, instruction de traitement

    if (raw[0] === '/') {
      const name = raw.slice(1).trim().toLowerCase()
      const idx = stack.findLastIndex((el) => el.name === name)
      if (idx > 0) stack.length = idx // ferme aussi les éléments non fermés entre-temps
      continue
    }

    const selfClosing = raw.endsWith('/')
    const body = selfClosing ? raw.slice(0, -1) : raw
    const nameMatch = body.match(/^\s*([^\s/>]+)/)
    if (!nameMatch) continue
    const name = nameMatch[1].toLowerCase()
    const attrs: Record<string, string> = {}
    for (const a of body.slice(nameMatch[0].length).matchAll(ATTR_RE)) {
      attrs[a[1].toLowerCase()] = decodeEntities(a[2] ?? a[3] ?? a[4] ?? '')
    }
    const el: XElement = {type: 'el', name, attrs, children: []}
    stack[stack.length - 1].children.push(el)
    if (!selfClosing && !VOID.has(name)) stack.push(el)
  }
  return root.children
}

// ─────────────────────────────── Normalisation ───────────────────────────────

/** Attributs techniques régénérés à chaque sauvegarde : sans valeur pour la comparaison. */
const VOLATILE_ATTRS = new Set([
  'ac:macro-id',
  'ac:local-id',
  'local-id',
  'data-local-id',
  'ri:version-at-save',
  'ac:schema-version',
])

/**
 * Attributs que Confluence recalcule à partir du contenu : taille native d'une image (densité de pixels comprise,
 * donc non déductible du fichier seul). Leur absence au publish n'est pas une perte.
 */
const DERIVED_ATTRS = new Set(['ac:original-width', 'ac:original-height'])

/** Éléments dont les blancs entre enfants directs ne s'affichent pas. */
const CONTAINERS = new Set([
  '#root', 'ul', 'ol', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'colgroup',
  'ac:structured-macro', 'ac:rich-text-body', 'ac:layout', 'ac:layout-section', 'ac:layout-cell',
  'ac:task-list', 'ac:task', 'ac:image', 'ac:link', 'ac:adf-extension', 'ac:adf-node', 'ac:adf-content',
])

/** Conteneurs affichés dans le flux du texte : l'espace contre eux reste significatif. */
const INLINE_CONTAINERS = new Set(['ac:image', 'ac:link'])

/** Éléments de niveau bloc : les blancs à leurs bords (et contre eux) ne s'affichent pas. */
const BLOCKS = new Set([
  ...[...CONTAINERS].filter((c) => !INLINE_CONTAINERS.has(c)),
  'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'td', 'th', 'blockquote', 'div', 'pre', 'hr',
  'ac:task-body', 'ac:parameter', 'ac:plain-text-body',
])

const isEl = (n: XNode | undefined, name?: string): n is XElement =>
  n?.type === 'el' && (name === undefined || n.name === name)
const isBlockEl = (n: XNode | undefined): boolean => isEl(n) && (BLOCKS.has(n.name) || n.name === 'br')
const isBlank = (n: XNode): boolean => n.type === 'text' && !n.cdata && !n.text.trim()

// Couleurs CSS → hex minuscule 6 chiffres. Ex. `normalizeColor("rgb(255, 0, 0)")` → `"#ff0000"`
function normalizeColor(v: string): string {
  return v
    .replace(/rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/gi, (_, ...rgb: string[]) =>
      `#${rgb.slice(0, 3).map((x) => Number(x).toString(16).padStart(2, '0')).join('')}`,
    )
    .replace(/#([0-9a-f]{3})\b/gi, (_, h: string) => `#${[...h].map((c) => c + c).join('')}`)
    .replace(/#[0-9a-f]{6}\b/gi, (m) => m.toLowerCase())
}

// Déclarations triées, espaces et couleurs normalisés. Ex. `"Color: rgb(0,0,0) ; text-align:left"` → `"color:#000000;text-align:left"`
export function normalizeStyle(style: string): string {
  return style
    .split(';')
    .map((d) => d.trim())
    .filter(Boolean)
    .map((d) => {
      const i = d.indexOf(':')
      if (i < 0) return d.toLowerCase()
      return `${d.slice(0, i).trim().toLowerCase()}:${normalizeColor(d.slice(i + 1).trim().replace(/\s+/g, ' '))}`
    })
    .sort()
    .join(';')
}

function normalizeAttrs(attrs: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, raw] of Object.entries(attrs)) {
    if (VOLATILE_ATTRS.has(k) || DERIVED_ATTRS.has(k)) continue
    const v = k === 'style' ? normalizeStyle(raw) : raw.trim()
    if (k === 'style' && !v) continue
    out[k] = v
  }
  return out
}

function normalizeText(n: XText): XText {
  if (n.cdata) return {type: 'text', text: n.text.replace(/\r\n?/g, '\n').replace(/\s+$/, ''), cdata: true}
  return {type: 'text', text: n.text.replace(/[\s ]+/g, ' ')}
}

/** Fusionne les textes adjacents de même nature. */
function mergeTexts(nodes: XNode[]): XNode[] {
  const out: XNode[] = []
  for (const n of nodes) {
    const prev = out[out.length - 1]
    if (n.type === 'text' && prev?.type === 'text' && Boolean(prev.cdata) === Boolean(n.cdata)) {
      out[out.length - 1] = {...prev, text: prev.text + n.text}
    } else {
      out.push(n)
    }
  }
  return out
}

/** Retire les blancs non affichés : bords d'un bloc, contre un bloc ou un `<br>`, entre enfants d'un conteneur. */
function trimWhitespace(parent: string, nodes: XNode[]): XNode[] {
  const kept = nodes.filter(
    (n, i) => !isBlank(n) || (!CONTAINERS.has(parent) && !isBlockEl(nodes[i - 1]) && !isBlockEl(nodes[i + 1])),
  )
  return kept
    .map((n, i): XNode => {
      if (n.type !== 'text' || n.cdata) return n
      let text = n.text
      if ((i === 0 && BLOCKS.has(parent)) || isBlockEl(kept[i - 1])) text = text.trimStart()
      if ((i === kept.length - 1 && BLOCKS.has(parent)) || isBlockEl(kept[i + 1])) text = text.trimEnd()
      return {type: 'text', text}
    })
    .filter((n) => n.type !== 'text' || n.text !== '')
}

/** `<p>` vide (ou ne contenant que des `<br>`) : espacement visuel sans contenu. */
const isEmptyParagraph = (n: XNode): boolean =>
  isEl(n, 'p') && Object.keys(n.attrs).length === 0 && n.children.every((c) => isEl(c, 'br') || isBlank(c))

/** `<ac:adf-attribute key="local-id">` : identifiant technique d'un nœud ADF, comme l'attribut `local-id`. */
const isVolatileAdfAttribute = (n: XNode): boolean => isEl(n, 'ac:adf-attribute') && VOLATILE_ATTRS.has(n.attrs.key ?? '')

// Emoji : comparé par son id Atlassian (nom d'ancien éditeur et repli ignorés), emoji Unicode ≡ son caractère.
// Ex. `<ac:emoticon ac:name="blue-star" ac:emoji-id="1f4c4" ac:emoji-fallback="📄"/>` ≡ `📄`
function normalizeEmoticon(el: XElement): XNode {
  const identity = emoticonIdentity(el.attrs)
  return 'text' in identity
    ? {type: 'text', text: identity.text}
    : {type: 'el', name: el.name, attrs: {'ac:emoji-id': identity.atlassianId}, children: []}
}

function normalizeChild(c: XNode): XNode {
  if (c.type === 'text') return normalizeText(c)
  return c.name === 'ac:emoticon' ? normalizeEmoticon(c) : normalizeElement(c)
}

// Section pleine largeur à une colonne ≡ son contenu (le découpage en sections n'en change pas l'affichage) ;
// mise en page sans autre section ≡ son contenu.
// Ex. `<ac:layout><ac:layout-section ac:type="fixed-width" ac:breakout-mode="default"><ac:layout-cell><p>a</p>…` ≡ `<p>a</p>`
function unwrapPlainLayouts(parent: string, children: XNode[]): XNode[] {
  if (parent === 'ac:layout') {
    return children.flatMap((s) => {
      if (!isEl(s, 'ac:layout-section')) return [s]
      const cells = s.children.filter((c): c is XElement => isEl(c, 'ac:layout-cell'))
      const spec = {
        type: s.attrs['ac:type'] ?? 'fixed-width',
        mode: s.attrs['ac:breakout-mode'] ?? 'default',
        width: s.attrs['ac:breakout-width'],
      }
      return isPlainSection(spec, cells.length) ? cells.flatMap((c) => c.children) : [s]
    })
  }
  return children.flatMap((c) =>
    isEl(c, 'ac:layout') && !c.children.some((s) => isEl(s, 'ac:layout-section')) ? c.children : [c],
  )
}

function normalizeElement(el: XElement): XElement {
  let children = mergeTexts(el.children.map(normalizeChild))
  children = trimWhitespace(el.name, children).filter((c) => !isEmptyParagraph(c) && !isVolatileAdfAttribute(c))
  children = unwrapPlainLayouts(el.name, children)

  // Cellule / item avec un seul paragraphe nu (éventuellement suivi de sous-listes) : rendu identique au texte seul.
  // Ex. `<li><p>a</p><ul>…</ul></li>` ≡ `<li>a<ul>…</ul></li>`
  if (['td', 'th', 'li'].includes(el.name)) {
    const paras = children.filter((c) => isEl(c, 'p'))
    const p = paras[0]
    const rest = children.filter((c) => c !== p)
    if (paras.length === 1 && isEl(p, 'p') && Object.keys(p.attrs).length === 0 && rest.every((c) => isEl(c, 'ul') || isEl(c, 'ol')))
      children = children.flatMap((c) => (c === p ? p.children : [c]))
  }

  // Paramètres de macro : l'ordre n'a pas de sens → triés par nom, en tête.
  if (el.name === 'ac:structured-macro') {
    const params = children.filter((c): c is XElement => isEl(c, 'ac:parameter'))
    params.sort((a, b) => (a.attrs['ac:name'] ?? '').localeCompare(b.attrs['ac:name'] ?? ''))
    children = [...params, ...children.filter((c) => !isEl(c, 'ac:parameter'))]
  }

  return {type: 'el', name: el.name, attrs: normalizeAttrs(el.attrs), children}
}

/** Forme canonique d'une forêt : attributs techniques retirés, blancs non significatifs supprimés, etc. */
export function normalizeTree(nodes: XNode[]): XNode[] {
  return normalizeElement({type: 'el', name: '#root', attrs: {}, children: nodes}).children
}

// ─────────────────────────────── Sérialisation ───────────────────────────────

const escText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const escAttr = (s: string) => escText(s).replace(/"/g, '&quot;')

/** Sérialisation canonique (attributs triés, CDATA échappé) : deux nœuds équivalents → même chaîne. */
export function serializeNode(n: XNode): string {
  if (n.type === 'text') return escText(n.text)
  const attrs = Object.keys(n.attrs)
    .sort()
    .map((k) => ` ${k}="${escAttr(n.attrs[k])}"`)
    .join('')
  if (!n.children.length) return `<${n.name}${attrs}/>`
  return `<${n.name}${attrs}>${n.children.map(serializeNode).join('')}</${n.name}>`
}

/** Texte visible d'un nœud (CDATA inclus). */
export function textContent(n: XNode): string {
  return n.type === 'text' ? n.text : n.children.map(textContent).join(' ')
}
