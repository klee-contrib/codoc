// Repérage des zones de codoc.yaml mises en valeur dans l'éditeur (indépendant de VS Code, testable) :
// mots-clés de routage (`keywords`) affichés en étiquettes discrètes, codocId estompés, chemins des docs en relief.
// Le plugin IntelliJ applique les mêmes règles (CodocYamlAnnotator.java).

export interface TextSpan {
  line: number;
  start: number;
  end: number;
}

export interface ConfigHighlights {
  /** Chaque mot-clé de `keywords` (guillemets compris). */
  keywords: TextSpan[];
  /** Clés `keywords:` / `keywordOverrides:`. */
  keywordKeys: TextSpan[];
  /** Valeurs de `codocId`. */
  codocIds: TextSpan[];
  /** Valeurs de `path` (docs et keywordOverrides). */
  paths: TextSpan[];
}

const KEY_LINE = /^(\s*)(?:-\s+)?(keywords|keywordOverrides|codocId|path)(\s*):(\s*)(.*)$/;

/** Fin de la valeur hors commentaire `#` (précédé d'un blanc, hors guillemets). */
function valueEnd(text: string, from: number): number {
  let quote: string | undefined;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = undefined;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === "#" && (i === from || /\s/.test(text[i - 1]))) return i;
  }
  return text.length;
}

/** Éléments d'une liste en ligne `[a, "b", 'c']` (ou d'une portion), à partir de `from`. */
function flowItems(line: number, text: string, from: number, to: number, out: TextSpan[]): void {
  const re = /"[^"]*"|'[^']*'|[^,[\]\s][^,[\]]*/g;
  re.lastIndex = from;
  for (let m = re.exec(text); m && m.index < to; m = re.exec(text)) {
    const value = m[0].trimEnd();
    out.push({ line, start: m.index, end: m.index + value.length });
  }
}

function trimmedSpan(line: number, text: string, start: number, end: number): TextSpan | undefined {
  const value = text.slice(start, end).trimEnd();
  return value ? { line, start, end: start + value.length } : undefined;
}

export function configHighlights(text: string): ConfigHighlights {
  const lines = text.split(/\r?\n/);
  const out: ConfigHighlights = { keywords: [], keywordKeys: [], codocIds: [], paths: [] };
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(KEY_LINE);
    if (!m) continue;
    const [, , key, spaceBefore, spaceAfter] = m;
    const keyStart = lines[i].indexOf(key, m[1].length);
    const valueStart = keyStart + key.length + spaceBefore.length + 1 + spaceAfter.length;
    const end = valueEnd(lines[i], valueStart);
    if (key === "codocId" || key === "path") {
      const span = trimmedSpan(i, lines[i], valueStart, end);
      if (span) (key === "codocId" ? out.codocIds : out.paths).push(span);
      continue;
    }
    out.keywordKeys.push({ line: i, start: keyStart, end: keyStart + key.length });
    if (key === "keywordOverrides") continue;
    const value = lines[i].slice(valueStart, end).trim();
    if (value.startsWith("[")) {
      // Liste en ligne, éventuellement sur plusieurs lignes jusqu'au `]`.
      for (let j = i, from = valueStart + 1; j < lines.length; j++, from = 0) {
        const close = lines[j].indexOf("]", from);
        const stop = close >= 0 ? close : valueEnd(lines[j], from);
        flowItems(j, lines[j], from, stop, out.keywords);
        if (close >= 0) {
          i = j;
          break;
        }
      }
    } else if (value) {
      const span = trimmedSpan(i, lines[i], valueStart, end);
      if (span) out.keywords.push(span);
    } else {
      // Liste en blocs : lignes `- mot` indentées au moins comme la clé.
      for (let j = i + 1; j < lines.length; j++) {
        if (!lines[j].trim() || /^\s*#/.test(lines[j])) continue;
        const item = lines[j].match(/^(\s*-\s+)(.*)$/);
        if (!item || item[1].indexOf("-") < keyStart || /^[\w.-]+\s*:(\s|$)/.test(item[2])) break;
        const span = trimmedSpan(j, lines[j], item[1].length, valueEnd(lines[j], item[1].length));
        if (span) out.keywords.push(span);
        i = j;
      }
    }
  }
  return out;
}
