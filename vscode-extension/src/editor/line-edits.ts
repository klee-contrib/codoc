// Modifications de l'éditeur visuel exprimées en lignes : « remplacer les lignes [start, end) par `lines` ».
// Pur (testable) ; visual-editor.ts les applique au TextDocument.

export interface LineEdit {
  start: number;
  end: number;
  lines: string[];
  /** Première ligne du contenu inséré/remplacé (bloc à ouvrir en édition). */
  focusLine?: number;
}

const blank = (lines: readonly string[], i: number): boolean => i < 0 || i >= lines.length || !lines[i].trim();

const splitText = (text: string): string[] => text.replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n");

/** Insère un bloc avant la ligne `at`, séparé de ses voisins par une ligne vide. */
export function insertBlock(lines: readonly string[], at: number, text: string): LineEdit {
  const before = blank(lines, at - 1) ? [] : [""];
  const after = blank(lines, at) ? [] : [""];
  return { start: at, end: at, lines: [...before, ...separateList(lines, at, splitText(text)), ...after], focusLine: at + before.length };
}

/** Élément de liste de premier niveau (préfixe de citation éventuel, marqueur, espace). */
const ITEM_RE = /^((?:>\s?)*)([-*+]|\d+[.)])(\s)/;
const markerChar = (marker: string) => marker.slice(-1);

/** Marqueur de la liste voisine (au-dessus ou en dessous de `at`), s'il y en a une au même niveau. */
function neighbourMarker(lines: readonly string[], at: number, step: -1 | 1, prefix: string): string | undefined {
  for (let i = step < 0 ? at - 1 : at; i >= 0 && i < lines.length; i += step) {
    const line = lines[i];
    if (!line.trim()) continue;
    const rest = line.startsWith(prefix) ? line.slice(prefix.length) : undefined;
    if (rest === undefined) return undefined;
    if (/^\s/.test(rest)) {
      if (step > 0) return undefined; // contenu indenté sous un élément : on remonte jusqu'à lui
      continue;
    }
    const m = line.match(ITEM_RE);
    return m && m[1] === prefix ? markerChar(m[2]) : undefined;
  }
  return undefined;
}

/**
 * Deux listes du même type séparées par une ligne vide n'en forment qu'une en Markdown : un bloc collé ou déplacé
 * contre une liste se fondrait dedans. On change alors son marqueur (- ↔ * ↔ +, 1. ↔ 1)) pour garder deux listes.
 */
function separateList(lines: readonly string[], at: number, block: string[]): string[] {
  const first = block[0]?.match(ITEM_RE);
  if (!first) return block;
  const [, prefix, marker] = first;
  const char = markerChar(marker);
  const used = [neighbourMarker(lines, at, -1, prefix), neighbourMarker(lines, at, 1, prefix)];
  if (!used.includes(char)) return block;
  const choices = /\d/.test(marker) ? [".", ")"] : ["-", "*", "+"];
  const next = choices.find((c) => !used.includes(c));
  if (!next) return block;
  return block.map((line) => {
    const m = line.match(ITEM_RE);
    if (!m || m[1] !== prefix || markerChar(m[2]) !== char) return line;
    const replaced = /\d/.test(m[2]) ? m[2].slice(0, -1) + next : next;
    return prefix + replaced + line.slice(m[1].length + m[2].length);
  });
}

/** Supprime les lignes [start, end) et une ligne vide en trop. */
export function deleteBlock(lines: readonly string[], start: number, end: number): LineEdit {
  const extra = blank(lines, start - 1) && end < lines.length && blank(lines, end) ? 1 : 0;
  return { start, end: Math.min(lines.length, end + extra), lines: [] };
}

/** Remplace un bloc par du Markdown saisi ; texte vide = suppression. */
export function replaceBlock(lines: readonly string[], start: number, end: number, text: string): LineEdit {
  if (!text.trim()) return deleteBlock(lines, start, end);
  return { start, end, lines: splitText(text), focusLine: start };
}

/** Échange deux blocs (le premier avant le second), en gardant les lignes qui les séparent. */
export function swapBlocks(lines: readonly string[], first: [number, number], second: [number, number]): LineEdit | undefined {
  const [a, b] = first[0] < second[0] ? [first, second] : [second, first];
  if (a[1] > b[0]) return undefined;
  return {
    start: a[0],
    end: b[1],
    lines: [...lines.slice(b[0], b[1]), ...lines.slice(a[1], b[0]), ...lines.slice(a[0], a[1])],
  };
}

const TASK_RE = /^(\s*(?:>\s?)*\s*(?:[-*+]|\d+[.)])\s+)\[([ xX])\]/;

/** Coche / décoche la tâche de la ligne `line`. */
export function toggleTask(lines: readonly string[], line: number): LineEdit | undefined {
  const m = lines[line]?.match(TASK_RE);
  if (!m) return undefined;
  const mark = m[2] === " " ? "x" : " ";
  return { start: line, end: line + 1, lines: [`${m[1]}[${mark}]${lines[line].slice(m[0].length)}`] };
}

/** Déplace le bloc [start, end) avant la ligne `to` (glisser-déposer), lignes vides autour comprises. */
export function moveBlock(lines: readonly string[], start: number, end: number, to: number): LineEdit | undefined {
  if (to >= start && to <= end) return undefined;
  const block = lines.slice(start, end);
  const removal = deleteBlock(lines, start, end);
  const rest = [...lines.slice(0, removal.start), ...lines.slice(removal.end)];
  const at = to > start ? to - (removal.end - removal.start) : to;
  const insertion = insertBlock(rest, at, block.join("\n"));
  const next = [...rest.slice(0, insertion.start), ...insertion.lines, ...rest.slice(insertion.end)];
  return { ...diffLines(lines, next), focusLine: undefined };
}

/** Plages de blocs triées, sans doublon ni plage incluse dans une autre (bloc dans un conteneur aussi sélectionné). */
export function outerRanges(ranges: readonly (readonly [number, number])[]): [number, number][] {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const out: [number, number][] = [];
  for (const [start, end] of sorted) {
    const last = out[out.length - 1];
    if (last && start < last[1]) continue;
    out.push([start, end]);
  }
  return out;
}

/** Retire plusieurs blocs (du bas vers le haut) ; renvoie les lignes restantes et le nouvel indice de `to`. */
function removeBlocks(lines: readonly string[], ranges: [number, number][], to: number): { rest: string[]; at: number } {
  const rest = [...lines];
  let at = to;
  for (const [start, end] of [...ranges].reverse()) {
    const removal = deleteBlock(rest, start, end);
    rest.splice(removal.start, removal.end - removal.start);
    if (to > start) at -= removal.end - removal.start;
  }
  return { rest, at };
}

/** Supprime plusieurs blocs (multi-sélection). */
export function deleteBlocks(lines: readonly string[], ranges: readonly (readonly [number, number])[]): LineEdit | undefined {
  const outer = outerRanges(ranges);
  if (!outer.length) return undefined;
  return diffLines(lines, removeBlocks(lines, outer, lines.length).rest);
}

/**
 * Regroupe plusieurs blocs avant la ligne `to` (glisser-déposer d'une multi-sélection), dans l'ordre du document,
 * séparés par une ligne vide. Une cible à l'intérieur d'un des blocs vaut « à la place de ce bloc ».
 */
export function moveBlocks(lines: readonly string[], ranges: readonly (readonly [number, number])[], to: number): LineEdit | undefined {
  const outer = outerRanges(ranges);
  if (!outer.length) return undefined;
  const inside = outer.find(([start, end]) => to >= start && to <= end);
  const target = inside ? inside[0] : to;
  const text = outer.map(([start, end]) => lines.slice(start, end).join("\n")).join("\n\n");
  const { rest, at } = removeBlocks(lines, outer, target);
  const insertion = insertBlock(rest, at, text);
  const next = [...rest.slice(0, insertion.start), ...insertion.lines, ...rest.slice(insertion.end)];
  const edit = diffLines(lines, next);
  return edit.start === edit.end && !edit.lines.length ? undefined : edit;
}

/** Plus petite modification de lignes qui transforme `before` en `after`. */
export function diffLines(before: readonly string[], after: readonly string[]): LineEdit {
  let head = 0;
  while (head < before.length && head < after.length && before[head] === after[head]) head++;
  let tail = 0;
  while (tail < before.length - head && tail < after.length - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
  return { start: head, end: before.length - tail, lines: after.slice(head, after.length - tail) };
}

export type MediaLayout = "center" | "wide" | "full-width" | undefined;

const attr = (tag: string, name: string): string | undefined =>
  tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"))?.slice(1).find((v) => v !== undefined);

function setAttr(tag: string, name: string, value: string | undefined): string {
  const re = new RegExp(`\\s${name}\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s>/]+)`, "i");
  const without = tag.replace(re, "");
  if (value === undefined) return without;
  return without.replace(/\s*(\/?>)$/, ` ${name}="${value}"$1`);
}

/**
 * Largeur / mise en page d'une image ou vidéo du bloc [start, end), repérée par sa source : `![alt](src)` devient
 * `<img src alt width data-layout>` (le Markdown n'a pas de largeur) ; une balise HTML est mise à jour.
 */
export function setMediaSize(lines: readonly string[], start: number, end: number, src: string, width: number | undefined, layout: MediaLayout): LineEdit | undefined {
  // markdown-it normalise la source (`mon image.png` → `mon%20image.png`, accents encodés) : on compare décodé.
  const target = sameSource(src);
  const markdown = /!\[([^\]]*)\]\(\s*(?:<([^>]*)>|([^\s)]+))(?:\s+"([^"]*)")?\s*\)/g;
  const html = /<(img|video)\b[^>]*>/gi;
  for (let i = start; i < end; i++) {
    const line = lines[i];
    for (const m of line.matchAll(markdown)) {
      const raw = m[2] ?? m[3];
      if (!target(raw)) continue;
      if (width === undefined && !layout) return undefined;
      const title = m[4] ? ` title="${escapeAttr(m[4])}"` : "";
      const tag = `<img src="${escapeAttr(raw)}" alt="${escapeAttr(m[1])}"${title}${width ? ` width="${width}"` : ""}${layout ? ` data-layout="${layout}"` : ""}>`;
      return { start: i, end: i + 1, lines: [line.slice(0, m.index) + tag + line.slice(m.index! + m[0].length)] };
    }
    for (const h of line.matchAll(html)) {
      const raw = attr(h[0], "src");
      if (raw === undefined || !target(decodeEntities(raw))) continue;
      let tag = setAttr(h[0], "width", width ? String(width) : undefined);
      tag = setAttr(tag, "height", width && attr(h[0], "height") ? undefined : attr(h[0], "height"));
      tag = setAttr(tag, "data-layout", layout);
      return { start: i, end: i + 1, lines: [line.slice(0, h.index) + tag + line.slice(h.index! + h[0].length)] };
    }
  }
  return undefined;
}

const escapeAttr = (value: string): string => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const decodeEntities = (value: string): string =>
  value.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

function safeDecode(value: string): string {
  try {
    return decodeURI(value);
  } catch {
    return value;
  }
}

/** Prédicat « même source » : égalité brute, ou après décodage des `%xx` des deux côtés. */
function sameSource(src: string): (candidate: string) => boolean {
  const decoded = safeDecode(src);
  return (candidate) => candidate === src || safeDecode(candidate) === decoded;
}
