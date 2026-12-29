// Édition d'un nœud de flowchart mermaid dans sa source : libellé, forme et couleurs (ligne `style`).
// Partagé par la webview (barre d'édition du diagramme) ; sans dépendance.
// La position et la taille des nœuds ne s'écrivent pas en mermaid (mise en page automatique) : voir la conversion draw.io.
// Ex. updateMermaidNode("flowchart LR\n  A[Début] --> B", "A", { label: "Go", fill: "#ffcc00" })
//   → "flowchart LR\n  A[Go] --> B\n  style A fill:#ffcc00"

export type MermaidShape =
  | "rect"
  | "round"
  | "stadium"
  | "subroutine"
  | "cylinder"
  | "circle"
  | "double-circle"
  | "rhombus"
  | "hexagon"
  | "asymmetric"
  | "parallelogram"
  | "parallelogram-alt"
  | "trapezoid"
  | "trapezoid-alt";

/** Délimiteurs de chaque forme, ouvertures les plus longues d'abord (`((` avant `(`). */
const SHAPES: ReadonlyArray<{ shape: MermaidShape; open: string; close: string; label: string }> = [
  { shape: "double-circle", open: "(((", close: ")))", label: "Double cercle" },
  { shape: "circle", open: "((", close: "))", label: "Cercle" },
  { shape: "stadium", open: "([", close: "])", label: "Stade" },
  { shape: "subroutine", open: "[[", close: "]]", label: "Sous-programme" },
  { shape: "cylinder", open: "[(", close: ")]", label: "Cylindre" },
  { shape: "hexagon", open: "{{", close: "}}", label: "Hexagone" },
  { shape: "parallelogram", open: "[/", close: "/]", label: "Parallélogramme" },
  { shape: "trapezoid", open: "[/", close: "\\]", label: "Trapèze" },
  { shape: "parallelogram-alt", open: "[\\", close: "\\]", label: "Parallélogramme inversé" },
  { shape: "trapezoid-alt", open: "[\\", close: "/]", label: "Trapèze inversé" },
  { shape: "rect", open: "[", close: "]", label: "Rectangle" },
  { shape: "round", open: "(", close: ")", label: "Arrondi" },
  { shape: "rhombus", open: "{", close: "}", label: "Losange" },
  { shape: "asymmetric", open: ">", close: "]", label: "Drapeau" },
];

/** Formes proposées à l'édition (libellé français), dans l'ordre d'affichage. */
export const MERMAID_SHAPES: ReadonlyArray<{ shape: MermaidShape; label: string }> = [
  ...["rect", "round", "stadium", "rhombus", "circle", "hexagon", "subroutine", "cylinder", "parallelogram", "trapezoid", "asymmetric"].map(
    (s) => SHAPES.find((d) => d.shape === s)!,
  ),
];

export interface MermaidStyle {
  fill?: string;
  stroke?: string;
  color?: string;
}

export interface MermaidNode {
  id: string;
  /** Texte affiché (guillemets retirés, `<br>` → retour à la ligne). */
  label: string;
  shape: MermaidShape;
  /** Propriétés de la dernière ligne `style <id>` (ex. `{ fill: "#f9f", "stroke-width": "2px" }`). */
  style: Record<string, string>;
}

/** `null` : pas de changement ; chaîne vide : propriété retirée. */
export type MermaidNodeChange = { label?: string; shape?: MermaidShape } & { [K in keyof MermaidStyle]?: string | null };

// Lignes qui ne déclarent pas de nœud (ou dont l'identifiant n'est pas celui d'un nœud).
const NON_NODE_LINE = /^(%%|style\s|classDef\s|class\s|click\s|linkStyle\s|subgraph\b|end\b|direction\s|accTitle|accDescr)/;
const HEADER = /^(flowchart|graph)\b/;

/** Lignes d'instructions : ni frontmatter `---…---`, ni commentaires / directives `%%`. */
function statementLines(lines: string[]): number[] {
  const out: number[] = [];
  let i = 0;
  if (lines[0]?.trim() === "---") {
    i = lines.findIndex((l, k) => k > 0 && l.trim() === "---") + 1;
    if (i === 0) return out;
  }
  for (; i < lines.length; i++) if (lines[i].trim() && !lines[i].trim().startsWith("%%")) out.push(i);
  return out;
}

/** Flowchart (`flowchart` / `graph`) : seul type dont les nœuds sont éditables ici. */
export function isEditableMermaid(source: string): boolean {
  const lines = source.split("\n");
  const first = statementLines(lines)[0];
  return first !== undefined && HEADER.test(lines[first].trim());
}

/** Types convertibles en draw.io (comme au publish) : flowchart / graph et classDiagram. */
export function isConvertibleMermaid(source: string): boolean {
  const lines = source.split("\n");
  const first = statementLines(lines)[0];
  return first !== undefined && /^(flowchart|graph|classDiagram)\b/.test(lines[first].trim());
}

/** Masque les libellés `"…"` et `|…|` (espaces) : un identifiant n'y est pas cherché. */
function mask(line: string): string {
  return line.replace(/"[^"]*"|\|[^|]*\|/g, (m) => " ".repeat(m.length));
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

interface Definition {
  line: number;
  /** Début de l'identifiant, début et fin (exclue) de la forme `[…]` dans la ligne. */
  idStart: number;
  shapeStart: number;
  end: number;
  shape: MermaidShape;
  /** Libellé brut, guillemets compris. */
  raw: string;
}

/** Forme commençant à `pos` (juste après l'identifiant), ou undefined. */
function readShape(line: string, pos: number): { shape: MermaidShape; raw: string; end: number } | undefined {
  for (const open of [...new Set(SHAPES.map((s) => s.open))]) {
    if (!line.startsWith(open, pos)) continue;
    const start = pos + open.length;
    const candidates = SHAPES.filter((s) => s.open === open);
    let best: { shape: MermaidShape; raw: string; end: number } | undefined;
    for (const c of candidates) {
      let at: number;
      if (line[start] === '"') {
        const quote = line.indexOf('"', start + 1);
        if (quote < 0) continue;
        at = line.startsWith(c.close, quote + 1) ? quote + 1 : -1;
      } else at = line.indexOf(c.close, start);
      if (at < 0 || (best && at + c.close.length >= best.end)) continue;
      best = { shape: c.shape, raw: line.slice(start, at), end: at + c.close.length };
    }
    return best;
  }
  return undefined;
}

/** Occurrences de l'identifiant `id` dans les instructions : définitions (avec forme) et références nues. */
function occurrences(lines: string[], id: string): { defs: Definition[]; refs: Array<{ line: number; start: number }> } {
  const defs: Definition[] = [];
  const refs: Array<{ line: number; start: number }> = [];
  // Identifiant isolé (lettres accentuées comprises : le `D` de `Début` n'en est pas un).
  const word = "[\\p{L}\\p{N}_]";
  const re = new RegExp(`(?<!${word})${escapeRe(id)}(?!${word})`, "gu");
  const statements = statementLines(lines);
  for (const i of statements.slice(1)) {
    const line = lines[i];
    if (NON_NODE_LINE.test(line.trim())) continue;
    let skipUntil = 0; // fin de la dernière forme lue : son libellé n'est pas cherché
    for (const m of mask(line).matchAll(re)) {
      if (m.index < skipUntil) continue;
      const shapeStart = m.index + id.length;
      const shape = readShape(line, shapeStart);
      if (shape) {
        defs.push({ line: i, idStart: m.index, shapeStart, end: shape.end, shape: shape.shape, raw: shape.raw });
        skipUntil = shape.end;
      } else refs.push({ line: i, start: m.index });
    }
  }
  return { defs, refs };
}

function unquote(raw: string): string {
  const text = raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"') ? raw.slice(1, -1) : raw;
  return text.replace(/#quot;/g, '"').replace(/<br\s*\/?>/gi, "\n");
}

/** Libellé écrit dans la source : entre guillemets s'il contient un caractère de syntaxe. */
function quote(label: string, wasQuoted: boolean): string {
  const text = label.replace(/\r?\n/g, "<br>");
  if (!wasQuoted && !/["[\](){}<>|;]|^\s|\s$/.test(text.replace(/<br>/g, "")) && text) return text;
  return `"${text.replace(/"/g, "#quot;")}"`;
}

function styleLines(lines: string[], id: string): number[] {
  const re = new RegExp(`^\\s*style\\s+${escapeRe(id)}\\s`);
  return lines.map((l, i) => (re.test(l) ? i : -1)).filter((i) => i >= 0);
}

function parseStyle(line: string): Record<string, string> {
  const props = line.trim().replace(/^style\s+\S+\s+/, "").replace(/;\s*$/, "");
  const out: Record<string, string> = {};
  for (const part of props.split(",")) {
    const at = part.indexOf(":");
    if (at > 0) out[part.slice(0, at).trim()] = part.slice(at + 1).trim();
  }
  return out;
}

/** Nœud `id` du flowchart (libellé = identifiant s'il n'est jamais défini avec une forme), ou undefined s'il n'apparaît pas. */
export function mermaidNode(source: string, id: string): MermaidNode | undefined {
  const lines = source.split("\n");
  const { defs, refs } = occurrences(lines, id);
  if (!defs.length && !refs.length) return undefined;
  const last = defs.at(-1);
  const styles = styleLines(lines, id);
  return {
    id,
    label: last ? unquote(last.raw) : id,
    shape: last?.shape ?? "rect",
    style: styles.length ? parseStyle(lines[styles.at(-1)!]) : {},
  };
}

/** Indentation des instructions (celle de la 2e instruction, sinon 4 espaces). */
function indentOf(lines: string[]): string {
  const second = statementLines(lines)[1];
  return second === undefined ? "    " : (lines[second].match(/^\s*/)?.[0] ?? "    ");
}

/** Source après modification du nœud `id` ; inchangée si le nœud n'apparaît pas. */
export function updateMermaidNode(source: string, id: string, change: MermaidNodeChange): string {
  const lines = source.split("\n");
  const node = mermaidNode(source, id);
  if (!node) return source;

  if ((change.label !== undefined && change.label !== node.label) || (change.shape && change.shape !== node.shape)) {
    const { defs, refs } = occurrences(lines, id);
    const shape = SHAPES.find((s) => s.shape === (change.shape ?? node.shape))!;
    const write = (raw: string, wasQuoted: boolean) =>
      `${shape.open}${change.label !== undefined ? quote(change.label, wasQuoted) : raw}${shape.close}`;
    if (defs.length) {
      // De la fin vers le début : les positions des définitions précédentes restent valides.
      for (const d of [...defs].reverse()) {
        const line = lines[d.line];
        lines[d.line] = line.slice(0, d.shapeStart) + write(d.raw, d.raw.startsWith('"')) + line.slice(d.end);
      }
    } else {
      // Jamais défini (`A --> B`) : la première référence devient la définition.
      const r = refs[0];
      const line = lines[r.line];
      lines[r.line] = line.slice(0, r.start + id.length) + write(quote(id, false), false) + line.slice(r.start + id.length);
    }
  }

  const keys = (["fill", "stroke", "color"] as const).filter((k) => change[k] !== undefined && change[k] !== null);
  if (keys.length) {
    const style = { ...node.style };
    for (const k of keys) {
      if (change[k]) style[k] = change[k]!;
      else delete style[k];
    }
    const props = Object.entries(style).map(([k, v]) => `${k}:${v}`).join(",");
    const existing = styleLines(lines, id);
    const indent = indentOf(lines);
    if (existing.length) {
      // Une seule ligne `style` gardée (la dernière l'emportait déjà).
      const keep = existing.at(-1)!;
      lines[keep] = props ? `${lines[keep].match(/^\s*/)![0]}style ${id} ${props}` : "\u0000";
      for (const i of existing.slice(0, -1)) lines[i] = "\u0000";
    } else if (props) {
      let at = lines.length;
      while (at > 0 && !lines[at - 1].trim()) at--;
      lines.splice(at, 0, `${indent}style ${id} ${props}`);
    }
    return lines.filter((l) => l !== "\u0000").join("\n");
  }
  return lines.join("\n");
}

/**
 * Identifiant mermaid d'un nœud du SVG rendu : `data-id`, sinon l'`id` du groupe (`flowchart-A-0`,
 * préfixé par l'identifiant de rendu selon les versions). Ex. `codoc-mermaid-3-flowchart-Etape_1-12` → `Etape_1`.
 */
export function mermaidIdFromSvg(dataId: string | null, elementId: string): string | undefined {
  if (dataId) return dataId;
  return elementId.match(/(?:^|-)flowchart-(.+)-\d+$/)?.[1];
}
