// Commentaires inline Confluence : le commentaire est stocké à part, la page ne garde qu'un marqueur
// `<ac:inline-comment-marker ac:ref="…">texte</ac:inline-comment-marker>` autour du texte commenté.
// Le .md ne porte pas ces marqueurs (ils appartiennent à Confluence) : au publish, ils sont réinjectés depuis
// la version actuelle de la page autour du même texte, sinon le commentaire se détache (« dangling »).

import { decodeHtmlEntities, opaqueXmlPattern } from "./xml-escaping.js";

/** Contenus jamais commentables en texte : CDATA (code), paramètres de macro, attributs et repli ADF. */
const OPAQUE = opaqueXmlPattern();
const TOKEN_RE = new RegExp(String.raw`${OPAQUE}|<[^>]*>|&(?:#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);|[^<&]|&`, "gi");

const MARKER_RE = /<ac:inline-comment-marker\b([^>]*?)(?:\/>|>([\s\S]*?)<\/ac:inline-comment-marker>)/g;
const REF_RE = /\bac:ref="([^"]*)"/;
const CONTEXT = 40;
/** Balises de bloc : un marqueur (en ligne) ne les englobe jamais. */
const BLOCK_RE = /^(p|li|ul|ol|td|th|tr|tbody|thead|table|h[1-6]|div|blockquote|pre|ac:(?!link$|link-body$|plain-text-link-body$).*)$/i;

/** Texte visible d'un XML (blancs fusionnés) + position XML [début, fin[ de chaque caractère. */
interface TextIndex {
  text: string;
  starts: number[];
  ends: number[];
}

function textIndex(xml: string): TextIndex {
  const idx: TextIndex = { text: "", starts: [], ends: [] };
  for (const m of xml.matchAll(TOKEN_RE)) {
    const tok = m[0];
    if (tok.length > 1 && tok[0] === "<") continue;
    const start = m.index ?? 0;
    const chars = tok[0] === "&" ? decodeHtmlEntities(tok) : tok;
    for (const raw of chars) {
      const ch = /\s/.test(raw) ? " " : raw;
      if (ch === " " && idx.text.endsWith(" ")) continue;
      idx.text += ch;
      for (let k = 0; k < ch.length; k++) {
        idx.starts.push(start);
        idx.ends.push(start + tok.length);
      }
    }
  }
  return idx;
}

/** Balises équilibrées dans `xml` (ni fermeture orpheline ni ouverture non fermée) ? */
function balanced(xml: string): boolean {
  let depth = 0;
  for (const m of xml.matchAll(/<(\/?)[a-z][^>]*?(\/?)>/gi)) {
    if (m[2]) continue;
    depth += m[1] ? -1 : 1;
    if (depth < 0) return false;
  }
  return depth === 0;
}

/**
 * Plage [from, to[ équilibrée, au besoin élargie aux balises ouvrantes collées avant et fermantes collées après
 * (texte commenté couvrant tout un lien, du gras…) ; undefined si impossible.
 * Ex. `<a><b>x</b> y</a>` sur « x y » → toute la chaîne
 */
function balancedRange(xml: string, from: number, to: number): [number, number] | undefined {
  for (let step = 0; step < 12; step++) {
    if (balanced(xml.slice(from, to))) return [from, to];
    const open = xml.slice(0, from).match(/<([a-z][\w:-]*)[^>]*(?<!\/)>$/i);
    const close = xml.slice(to).match(/^<\/([^>\s]+)\s*>/);
    if ((open && BLOCK_RE.test(open[1])) || (close && BLOCK_RE.test(close[1]))) return undefined;
    if (!open && !close) return undefined;
    if (open) from -= open[0].length;
    if (close) to += close[0].length;
  }
  return undefined;
}

/** Positions de début de chaque occurrence (chevauchantes comprises) de `needle` dans `text`. */
function occurrences(text: string, needle: string): number[] {
  const out: number[] = [];
  for (let s = text.indexOf(needle); s !== -1; s = text.indexOf(needle, s + 1)) out.push(s);
  return out;
}

function commonSuffix(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++;
  return n;
}

function commonPrefix(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
}

export interface InlineCommentsResult {
  xml: string;
  /** Refs des marqueurs remis en place. */
  restored: string[];
  /** Refs dont le texte commenté n'existe plus : ces commentaires se détacheront. */
  lost: string[];
}

/**
 * Réinjecte dans `xml` (page à publier) les marqueurs de commentaires inline de `currentXml` (version actuelle
 * de la page), autour du même texte ; à texte répété, l'occurrence dont le contexte (avant/après) colle le mieux.
 * Ex. `restoreInlineCommentMarkers("<p>Un texte</p>", '<p>Un <ac:inline-comment-marker ac:ref="r1">texte</ac:inline-comment-marker></p>').xml`
 * → `'<p>Un <ac:inline-comment-marker ac:ref="r1">texte</ac:inline-comment-marker></p>'`
 */
export function restoreInlineCommentMarkers(xml: string, currentXml: string): InlineCommentsResult {
  const result: InlineCommentsResult = { xml, restored: [], lost: [] };
  const markers = [...currentXml.matchAll(MARKER_RE)];
  if (markers.length === 0) return result;

  const target = textIndex(xml);
  const current = textIndex(currentXml);
  const taken: Array<[number, number]> = [];
  const inserts: Array<{ at: number; end: number; open: string }> = [];

  for (const m of markers) {
    const attrs = m[1] ?? "";
    const ref = attrs.match(REF_RE)?.[1];
    if (!ref || xml.includes(`ac:ref="${ref}"`)) continue;
    const needle = textIndex(m[2] ?? "").text.trim();
    if (!needle) continue;

    const before = textIndex(currentXml.slice(0, m.index)).text.slice(-CONTEXT);
    const after = textIndex(currentXml.slice((m.index ?? 0) + m[0].length)).text.slice(0, CONTEXT);
    // Rang de l'occurrence commentée parmi celles du texte actuel : si la page publiée a autant d'occurrences,
    // c'est la même (le contexte seul se trompe quand le texte voisin a bougé, ex. cellules de tableau).
    const pos = current.starts.findIndex((st) => st >= (m.index ?? 0));
    const currentOcc = occurrences(current.text, needle);
    const rank = currentOcc.filter((s) => s < (pos === -1 ? current.text.length : pos)).length;
    const targetOcc = occurrences(target.text, needle);
    const sameCount = targetOcc.length === currentOcc.length;
    let best: { at: number; end: number; score: number } | undefined;
    for (const [i, s] of targetOcc.entries()) {
      const e = s + needle.length;
      const range = balancedRange(xml, target.starts[s], target.ends[e - 1]);
      if (!range || taken.some(([a, b]) => range[0] < b && range[1] > a)) continue;
      const context = commonSuffix(target.text.slice(0, s), before) + commonPrefix(target.text.slice(e), after);
      // Même rang prioritaire à nombre égal, sinon contexte puis proximité du rang.
      const score = (sameCount && i === rank ? 1e6 : 0) + context * 1000 - Math.abs(i - rank);
      if (!best || score > best.score) best = { at: range[0], end: range[1], score };
    }
    if (!best) {
      result.lost.push(ref);
      continue;
    }
    const { at, end } = best;
    taken.push([at, end]);
    inserts.push({ at, end, open: `<ac:inline-comment-marker${attrs.replace(/\s*\/$/, "")}>` });
    result.restored.push(ref);
  }

  for (const { at, end, open } of inserts.sort((a, b) => b.at - a.at)) {
    result.xml = result.xml.slice(0, at) + open + result.xml.slice(at, end) + "</ac:inline-comment-marker>" + result.xml.slice(end);
  }
  return result;
}
