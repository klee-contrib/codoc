// Emoji du titre de la page Confluence (propriétés `emoji-title-published` / `-draft`) ↔ marqueur Markdown
// `<!-- page-emoji: 🟢 -->` placé sous le H1. Sans marqueur, le publish ne touche pas à l'emoji de la page.
// Confluence stocke les points de code en hexadécimal (`1f7e2`, `1f44d-1f3fb`) ; un autre identifiant
// (emoji personnalisé du site) est gardé tel quel dans le marqueur.

import {insertUnderH1, markerRegex, stripMarker} from './page-marker.js'

const MARKER_RE = markerRegex('page-emoji', '\\S+?')

const HEX_ID_RE = /^[\da-f]{2,6}(?:-[\da-f]{2,6})*$/i

/** Identifiant Confluence → caractère. Ex. `"1f7e2"` → `"🟢"`, `"custom-id"` → `"custom-id"`. */
function toLocal(id: string): string {
  if (!HEX_ID_RE.test(id)) return id
  const codes = id.split('-').map((h) => Number.parseInt(h, 16))
  return codes.every((c) => c <= 0x10ffff) ? String.fromCodePoint(...codes) : id
}

/** Valeur du marqueur → identifiant Confluence. Ex. `"🟢"` → `"1f7e2"`, `"custom-id"` → `"custom-id"`. */
function toConfluence(local: string): string {
  if (/^[\x21-\x7e]+$/.test(local)) return local
  return [...local].map((c) => c.codePointAt(0)!.toString(16)).join('-')
}

/** Marqueur à écrire au pull, ou `undefined` si la page n'a pas d'emoji de titre. */
export function pageEmojiMarker(titleEmoji?: string): string | undefined {
  return titleEmoji ? `<!-- page-emoji: ${toLocal(titleEmoji)} -->` : undefined
}

/** Emoji de titre demandé par le Markdown (identifiant Confluence), `undefined` sans marqueur.
 * Ex. `"# T\n\n<!-- page-emoji: 🟢 -->"` → `"1f7e2"` */
export function pageEmoji(markdown: string): string | undefined {
  const m = markdown.match(MARKER_RE)
  return m ? toConfluence(m[1]) : undefined
}

/** Markdown sans le marqueur d'emoji. */
export function stripPageEmoji(markdown: string): string {
  return stripMarker(markdown, MARKER_RE)
}

/** Insère le marqueur sous le H1 de tête (ou en tête). Ex. `withPageEmoji("# T\n\nx", "1f7e2")` → `"# T\n\n<!-- page-emoji: 🟢 -->\n\nx"` */
export function withPageEmoji(markdown: string, titleEmoji?: string): string {
  const marker = pageEmojiMarker(titleEmoji)
  return marker ? insertUnderH1(markdown, marker) : markdown
}
