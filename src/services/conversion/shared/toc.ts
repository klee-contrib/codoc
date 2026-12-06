// Sommaire (macro Confluence `toc`) en Markdown : bloc `<!-- toc [param=valeur…] -->` … `<!-- /toc -->`.
// Le contenu entre les marqueurs est une liste de liens vers les titres, régénérée (pull, extension VS Code) pour la
// lecture locale ; le publish l'ignore et pose la macro avec les paramètres du marqueur. Marqueur fermant facultatif.
// Sans dépendance Node : partagé avec l'extension VS Code.
//
// Ex. `refreshToc("# Titre\n\n<!-- toc maxLevel=2 -->\n<!-- /toc -->\n\n## A\n\n### B")`
// → `"# Titre\n\n<!-- toc maxLevel=2 -->\n\n- [A](#a)\n\n<!-- /toc -->\n\n## A\n\n### B"`

const OPEN_RE = /^([ \t>]*)<!--\s*toc\b(.*?)\s*-->\s*$/;
const CLOSE_RE = /^[ \t>]*<!--\s*\/toc\s*-->\s*$/;
const FENCE_RE = /^[ \t>]*(`{3,}|~{3,})(.*)$/;
const PARAM_RE = /([\w-]+)=(?:"([^"]*)"|(\S+))/g;

export type TocParams = Array<[string, string]>;

export interface TocBlock {
  /** Lignes [début, fin] du bloc (fin = début si pas de marqueur fermant). */
  start: number;
  end: number;
  /** Préfixe de la ligne (indentation, `> ` d'un panneau), repris sur chaque ligne générée. */
  prefix: string;
  params: TocParams;
}

/** Ex. `parseTocParams(' maxLevel=3 exclude="Annexe.*"')` → `[["maxLevel","3"],["exclude","Annexe.*"]]` */
export function parseTocParams(raw: string): TocParams {
  return [...raw.matchAll(PARAM_RE)].map((m) => [m[1], m[2] ?? m[3]]);
}

/** Ex. `tocMarker([["maxLevel","3"],["exclude","A B"]])` → `<!-- toc maxLevel=3 exclude="A B" -->` */
export function tocMarker(params: TocParams = []): string {
  const args = params.map(([k, v]) => ` ${k}=${/^[^\s"]+$/.test(v) ? v : `"${v.replace(/"/g, "'")}"`}`).join("");
  return `<!-- toc${args} -->`;
}

/** Lignes hors blocs de code délimités : `true` si la ligne `i` est dans (ou délimite) un bloc de code. */
function fencedLines(lines: string[]): boolean[] {
  let fence: string | undefined;
  return lines.map((line) => {
    const m = line.match(FENCE_RE);
    if (!m) return fence !== undefined;
    if (!fence) fence = m[1];
    else if (m[1][0] === fence[0] && m[1].length >= fence.length && !m[2].trim()) fence = undefined;
    return true;
  });
}

/** Blocs sommaire du Markdown, hors blocs de code. */
export function findTocBlocks(markdown: string): TocBlock[] {
  const lines = markdown.split("\n");
  const fenced = fencedLines(lines);
  const blocks: TocBlock[] = [];
  for (let i = 0; i < lines.length; i++) {
    const open = !fenced[i] && lines[i].match(OPEN_RE);
    if (!open) continue;
    let end = i;
    for (let j = i + 1; j < lines.length && !OPEN_RE.test(lines[j]); j++) {
      if (!fenced[j] && CLOSE_RE.test(lines[j])) {
        end = j;
        break;
      }
    }
    blocks.push({ start: i, end, prefix: open[1], params: parseTocParams(open[2]) });
    i = end;
  }
  return blocks;
}

/** Texte affiché d'un titre Markdown (liens, emphase, code et balises retirés). */
function headingText(raw: string): string {
  return raw
    .replace(/\s+#+\s*$/, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/(\*\*|__|\*|_|~~|`)(.+?)\1/g, "$2")
    .replace(/\\([\\`*_{}[\]()#+\-.!>])/g, "$1")
    .trim();
}

/** Ancre d'un titre façon GitHub / aperçu VS Code. Ex. `headingSlug("Écran : Liste (v2)")` → `écran--liste-v2` */
export function headingSlug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .trim()
    .replace(/\s/g, "-");
}

interface Heading {
  level: number;
  text: string;
  slug: string;
}

// Titres de premier niveau du document (pas ceux des panneaux ni des blocs de code). Le H1 de tête, titre de la
// page (retiré au publish), est exclu.
function documentHeadings(lines: string[]): Heading[] {
  const fenced = fencedLines(lines);
  const firstContent = lines.findIndex((l) => l.trim() !== "");
  const seen = new Map<string, number>();
  const headings: Heading[] = [];
  lines.forEach((line, i) => {
    const m = !fenced[i] && line.match(/^(#{1,6})\s+(.+)$/);
    if (!m || (i === firstContent && m[1] === "#")) return;
    const text = headingText(m[2]);
    if (!text) return;
    const base = headingSlug(text);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    headings.push({ level: m[1].length, text, slug: n ? `${base}-${n}` : base });
  });
  return headings;
}

function levelParam(params: TocParams, name: string, fallback: number): number {
  const v = Number(params.find(([k]) => k === name)?.[1]);
  return Number.isInteger(v) && v >= 1 && v <= 7 ? v : fallback;
}

/** Liste Markdown des titres retenus par le sommaire (niveaux `minLevel`–`maxLevel`), imbriquée par niveau. */
export function tocList(markdown: string, params: TocParams = []): string[] {
  const min = levelParam(params, "minLevel", 1);
  const max = levelParam(params, "maxLevel", 7);
  const headings = documentHeadings(markdown.split("\n")).filter((h) => h.level >= min && h.level <= max);
  const base = Math.min(...headings.map((h) => h.level));
  const escape = (t: string) => t.replace(/([[\]\\])/g, "\\$1");
  return headings.map((h) => `${"  ".repeat(h.level - base)}- [${escape(h.text)}](#${h.slug})`);
}

/** Régénère la liste de chaque bloc sommaire (marqueur fermant ajouté au besoin) ; Markdown inchangé sans sommaire. */
export function refreshToc(markdown: string): string {
  const blocks = findTocBlocks(markdown);
  if (!blocks.length) return markdown;
  const lines = markdown.split("\n");
  for (const b of [...blocks].reverse()) {
    const p = b.prefix;
    const blank = p.trimEnd();
    const list = tocList(markdown, b.params).map((l) => p + l);
    const block = [p + tocMarker(b.params), ...(list.length ? [blank, ...list, blank] : []), `${p}<!-- /toc -->`];
    lines.splice(b.start, b.end - b.start + 1, ...block);
  }
  return lines.join("\n");
}
