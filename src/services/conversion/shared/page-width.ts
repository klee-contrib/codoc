// Largeur de la page Confluence (propriétés `content-appearance-published` / `-draft`) ↔ marqueur Markdown
// `<!-- page-width: fixed -->` placé sous le H1. Sans marqueur : pleine largeur (`full-width`).
// Le pull n'écrit le marqueur que si la page a explicitement une autre largeur ; le publish l'applique.

/** Largeur Confluence par défaut des pages publiées : 100 %. */
export const DEFAULT_PAGE_WIDTH = 'full-width'

const MARKER_RE = /^[ \t]*<!--[ \t]*page-width[ \t]*[:=][ \t]*([\w-]+)[ \t]*-->[ \t]*(?:\r?\n|$)/m

/** Valeur Confluence → valeur courte du marqueur. Ex. `"fixed-width"` → `"fixed"`, `"default"` → `"fixed"`. */
function toLocal(appearance: string): string {
  return appearance === 'default' ? 'fixed' : appearance.replace(/-width$/, '')
}

/** Valeur du marqueur → valeur Confluence. Ex. `"fixed"` → `"fixed-width"`, `"max"` → `"max"`. */
function toConfluence(local: string): string {
  return local === 'fixed' || local === 'full' ? `${local}-width` : local
}

/** Marqueur à écrire au pull, ou `undefined` (pleine largeur ou largeur non définie sur la page). */
export function pageWidthMarker(appearance?: string): string | undefined {
  if (!appearance || appearance === DEFAULT_PAGE_WIDTH) return undefined
  return `<!-- page-width: ${toLocal(appearance)} -->`
}

/** Largeur Confluence demandée par le Markdown. Ex. `"# T\n\n<!-- page-width: fixed -->"` → `"fixed-width"` */
export function pageWidth(markdown: string): string {
  const m = markdown.match(MARKER_RE)
  return m ? toConfluence(m[1]) : DEFAULT_PAGE_WIDTH
}

/** Markdown sans le marqueur de largeur (ni la ligne vide qui le suit). */
export function stripPageWidth(markdown: string): string {
  return markdown.replace(MARKER_RE, '').replace(/^(?:[ \t]*\r?\n)+/, '')
}

/** Insère le marqueur sous le H1 de tête (ou en tête). Ex. `withPageWidth("# T\n\nx", "fixed-width")` → `"# T\n\n<!-- page-width: fixed -->\n\nx"` */
export function withPageWidth(markdown: string, appearance?: string): string {
  const marker = pageWidthMarker(appearance)
  if (!marker) return markdown
  const h1 = markdown.match(/^#[ \t]+.*(?:\r?\n|$)/)
  if (!h1) return `${marker}\n\n${markdown}`
  const rest = markdown.slice(h1[0].length).replace(/^(?:[ \t]*\r?\n)+/, '')
  return `${h1[0].replace(/\r?\n$/, '')}\n\n${marker}\n${rest ? `\n${rest}` : ''}`
}
