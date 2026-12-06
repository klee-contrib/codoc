// Lecture « par lignes » d'un YAML en blocs (forme de codoc.yaml) : chemin et position de chaque clé et de chaque
// élément de liste. Tolère un fichier en cours de frappe (invalide), contrairement à un parseur complet.

export type Segment = string | number;

export interface OutlineLine {
  line: number;
  /** Clé portée par la ligne (`clé: valeur` ou `- clé: valeur`). */
  key?: string;
  keyPath?: Segment[];
  keyStart: number;
  keyEnd: number;
  /** Valeur scalaire sur la même ligne (sans commentaire), vide pour un bloc. */
  value: string;
  valueStart: number;
  /** Élément de liste ouvert par `- ` sur la ligne. */
  itemPath?: Segment[];
  dashCol?: number;
}

interface Frame {
  indent: number;
  path: Segment[];
  kind: "key" | "item";
}

const KEY_RE = /^("[^"]*"|'[^']*'|[^\s:#"'\-[{][^:#]*?|-[^\s:#][^:#]*?)[ \t]*:(?=[ \t]|$)/;
const BLOCK_SCALAR_RE = /^[|>][-+0-9]*\s*(?:#.*)?$/;

/** Retire un commentaire de fin de ligne hors guillemets. */
function stripComment(value: string): string {
  let quote: string | undefined;
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (quote) {
      if (c === quote) quote = undefined;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === "#" && (i === 0 || /\s/.test(value[i - 1]))) return value.slice(0, i).trimEnd();
  }
  return value.trimEnd();
}

const unquote = (key: string) => (/^(["']).*\1$/.test(key) ? key.slice(1, -1) : key);

export const pathKey = (path: Segment[]) => path.join("\u0000");

/** Ex. `"docs:\n  - path: a.md"` → ligne 1 : `{key: "path", keyPath: ["docs", 0, "path"], itemPath: ["docs", 0], value: "a.md"}`. */
export function parseOutline(text: string): OutlineLine[] {
  const out: OutlineLine[] = [];
  const stack: Frame[] = [];
  const counters = new Map<string, number>();
  let blockIndent = -1;

  text.split(/\r?\n/).forEach((raw, line) => {
    const indent = raw.length - raw.trimStart().length;
    const content = raw.trim();
    if (blockIndent >= 0) {
      if (!content || indent > blockIndent) return;
      blockIndent = -1;
    }
    if (!content || content.startsWith("#") || content === "---" || content === "...") return;

    const rec: OutlineLine = { line, keyStart: 0, keyEnd: 0, value: "", valueStart: raw.length };
    let col = indent;
    let rest = raw.slice(indent);

    const dash = rest.match(/^-(?:[ \t]+|$)/);
    if (dash) {
      while (stack.length && (stack.at(-1)!.indent > col || (stack.at(-1)!.indent === col && stack.at(-1)!.kind === "item"))) stack.pop();
      const parent = stack.at(-1)?.path ?? [];
      const index = counters.get(pathKey(parent)) ?? 0;
      counters.set(pathKey(parent), index + 1);
      rec.itemPath = [...parent, index];
      rec.dashCol = col;
      stack.push({ indent: col, path: rec.itemPath, kind: "item" });
      col += dash[0].length;
      rest = rest.slice(dash[0].length);
      rec.value = stripComment(rest);
      rec.valueStart = col;
    }

    const key = rest.match(KEY_RE);
    if (key) {
      while (stack.length && stack.at(-1)!.indent >= col) stack.pop();
      const name = unquote(key[1].trim());
      rec.key = name;
      rec.keyPath = [...(stack.at(-1)?.path ?? []), name];
      rec.keyStart = col;
      rec.keyEnd = col + key[1].trimEnd().length;
      const after = rest.slice(key[0].length);
      rec.value = stripComment(after.trimStart());
      rec.valueStart = col + key[0].length + (after.length - after.trimStart().length);
      stack.push({ indent: col, path: rec.keyPath, kind: "key" });
      if (BLOCK_SCALAR_RE.test(rec.value)) blockIndent = col;
    } else if (!dash) {
      rec.value = stripComment(rest);
      rec.valueStart = col;
    }
    out.push(rec);
  });
  return out;
}

/** Chemin de l'objet qui recevrait une clé tapée à la colonne `col` de la ligne `line` (avec ou sans `- `). */
export function containerAt(text: string, line: number, col: number, dash: boolean): Segment[] {
  const lines = text.split(/\r?\n/).slice(0, line);
  const probe = `${" ".repeat(Math.max(0, dash ? col - 2 : col))}${dash ? "- " : ""}__codoc_probe__:`;
  const outline = parseOutline([...lines, probe].join("\n"));
  const rec = outline.at(-1);
  return rec?.keyPath?.slice(0, -1) ?? [];
}
