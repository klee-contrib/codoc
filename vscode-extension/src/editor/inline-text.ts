// Édition en place d'un paragraphe ou d'un titre : retrouve, dans les lignes source, où se trouve le texte Markdown
// reconstruit depuis le DOM (préfixes `> `, `- `, `## `, marqueur de panneau…), puis réécrit ces lignes avec le
// nouveau texte en gardant les préfixes. Si le texte ne se retrouve pas tel quel, l'édition en place est refusée
// (l'éditeur retombe sur le Markdown brut) : on ne réécrit jamais une ligne qu'on ne comprend pas. Pur.

export interface TextSlot {
  /** Lignes réécrites : [start, end). Les lignes du bloc avant `start` (marqueur de panneau seul) sont gardées. */
  start: number;
  end: number;
  /** Préfixe de chaque ligne (indentation, `>`, puce, `#`…). */
  prefixes: string[];
  /** Fin de la dernière ligne (`##` fermants d'un titre). */
  suffix: string;
  heading: boolean;
}

const QUOTE = /^[ \t]*(?:>[ \t]?)*/;
const FIRST_PREFIX = /^[ \t>]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)?$/;
const HEADING_PREFIX = /^[ \t>]*#{1,6}[ \t]+$/;
const PANEL_PREFIX = /^[ \t>]*\[[^\]\n]+\](?:[ \t]+\{[^}\n]*\})?[ \t]+$/;
const MARKER_LINE = /^[ \t>]*\[[^\]\n]+\]/;
const LIST_REST = /^(?:[-*+]|\d{1,9}[.)])[ \t]+$/;

/** Place de `text` (une ligne par ligne source) dans les lignes [start, end) ; undefined si introuvable. */
export function alignText(lines: readonly string[], start: number, end: number, text: string, heading: boolean): TextSlot | undefined {
  const parts = text.split("\n");
  if (heading && parts.length !== 1) return undefined;
  const first = end - parts.length;
  if (first < start) return undefined;
  for (let l = start; l < first; l++) if (!MARKER_LINE.test(lines[l])) return undefined;
  const prefixes: string[] = [];
  let suffix = "";
  for (let i = 0; i < parts.length; i++) {
    const src = lines[first + i];
    const part = parts[i];
    const last = i === parts.length - 1;
    let pos: number;
    if (heading) {
      pos = part ? src.indexOf(part) : src.trimEnd().length;
      if (pos < 0) return undefined;
      suffix = src.slice(pos + part.length);
      if (!/^(?:[ \t]+#+)?[ \t]*$/.test(suffix)) return undefined;
    } else {
      const body = last ? src.trimEnd() : src;
      if (!body.endsWith(part)) return undefined;
      pos = body.length - part.length;
    }
    const prefix = src.slice(0, pos);
    const ok = heading ? HEADING_PREFIX.test(prefix) : i === 0 ? FIRST_PREFIX.test(prefix) || PANEL_PREFIX.test(prefix) : /^[ \t>]*$/.test(prefix);
    if (!ok) return undefined;
    prefixes.push(prefix);
  }
  return { start: first, end, prefixes, suffix, heading };
}

/** Préfixe des lignes ajoutées : celui de la 2e ligne, sinon déduit du 1er (`> - ` → `>   `). */
function continuation(slot: TextSlot): string {
  if (slot.prefixes.length > 1) return slot.prefixes[1];
  const first = slot.prefixes[0];
  const quote = first.match(QUOTE)![0];
  const rest = first.slice(quote.length);
  return LIST_REST.test(rest) ? quote + " ".repeat(rest.length) : quote;
}

/** Nouvelles lignes pour [slot.start, slot.end). */
export function writeText(slot: TextSlot, text: string): string[] {
  const parts = slot.heading ? [text.replace(/\s*\n\s*/g, " ")] : text.split("\n");
  const cont = continuation(slot);
  return parts.map((part, i) => {
    const prefix = i === 0 ? slot.prefixes[0] : (slot.prefixes[i] ?? cont);
    const line = prefix + part + (i === parts.length - 1 ? slot.suffix : "");
    return line.trim() ? line : line.trimEnd();
  });
}
