// Marqueurs de page `<!-- nom: valeur -->` placés sous le H1 (page-width, page-emoji) : lecture, retrait, insertion.

/** Regex du marqueur `name`, valeur capturée en groupe 1. Ex. `markerRegex("page-width", "[\\w-]+")` */
export function markerRegex(name: string, value: string): RegExp {
  return new RegExp(`^[ \\t]*<!--[ \\t]*${name}[ \\t]*[:=][ \\t]*(${value})[ \\t]*-->[ \\t]*(?:\\r?\\n|$)`, 'm')
}

/** Markdown sans le marqueur (ni les lignes vides de tête qui restent). */
export function stripMarker(markdown: string, re: RegExp): string {
  return markdown.replace(re, '').replace(/^(?:[ \t]*\r?\n)+/, '')
}

/** Insère `marker` sous le H1 de tête (ou en tête). Ex. `insertUnderH1("# T\n\nx", "<!-- m: 1 -->")` → `"# T\n\n<!-- m: 1 -->\n\nx"` */
export function insertUnderH1(markdown: string, marker: string): string {
  const h1 = markdown.match(/^#[ \t]+.*(?:\r?\n|$)/)
  if (!h1) return `${marker}\n\n${markdown}`
  const rest = markdown.slice(h1[0].length).replace(/^(?:[ \t]*\r?\n)+/, '')
  return `${h1[0].replace(/\r?\n$/, '')}\n\n${marker}\n${rest ? `\n${rest}` : ''}`
}
