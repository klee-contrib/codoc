// Mises en forme d'une sélection markdown (extension VS Code / Kiro) : fonctions pures sur le texte,
// sans dépendance à l'éditeur, pour être testées côté codoc. Les syntaxes produites sont celles que le
// publish sait convertir (cf. COMPOSANTS.md).

/** Groupe d'une action dans le sous-menu « Codoc : mise en forme » (préfixe numérique = ordre). */
export type FormatGroup = "1_Texte" | "2_Liens" | "3_Paragraphe" | "4_Blocs";

export interface FormatAction {
  id: string;
  label: string;
  group: FormatGroup;
  /** Raccourci clavier (Windows/Linux, puis macOS), actif si `codoc.format.shortcuts`. */
  key?: string;
  mac?: string;
  /** Proposée dans l'ampoule (Ctrl+.) quand du texte est sélectionné. */
  quick?: boolean;
}

export const FORMAT_ACTIONS: readonly FormatAction[] = [
  { id: "bold", label: "Gras", group: "1_Texte", key: "ctrl+b", mac: "cmd+b", quick: true },
  { id: "italic", label: "Italique", group: "1_Texte", key: "ctrl+i", mac: "cmd+i", quick: true },
  { id: "underline", label: "Souligné", group: "1_Texte", key: "ctrl+u", mac: "cmd+u", quick: true },
  { id: "strike", label: "Barré", group: "1_Texte", key: "alt+s", mac: "alt+s", quick: true },
  { id: "code", label: "Code en ligne", group: "1_Texte", quick: true },
  { id: "color", label: "Couleur du texte…", group: "1_Texte", quick: true },
  { id: "clear", label: "Effacer la mise en forme", group: "1_Texte" },
  { id: "link", label: "Lien…", group: "2_Liens", quick: true },
  { id: "page-link", label: "Lien vers une page Confluence…", group: "2_Liens", quick: true },
  { id: "jira-issue", label: "Ticket Jira…", group: "2_Liens" },
  { id: "date", label: "Date Confluence", group: "2_Liens" },
  { id: "status", label: "Statut…", group: "2_Liens", quick: true },
  { id: "heading", label: "Titre…", group: "3_Paragraphe" },
  { id: "bullet-list", label: "Liste à puces", group: "3_Paragraphe" },
  { id: "ordered-list", label: "Liste numérotée", group: "3_Paragraphe" },
  { id: "task-list", label: "Liste de tâches", group: "3_Paragraphe" },
  { id: "panel", label: "Panneau / bloc dépliable / citation…", group: "4_Blocs", quick: true },
  { id: "code-block", label: "Bloc de code", group: "4_Blocs" },
  { id: "excerpt", label: "Extrait", group: "4_Blocs" },
];

// ---------------------------------------------------------------------------------------------------------------
// Styles en ligne (bascule : appliqué s'il manque, retiré s'il est déjà là)
// ---------------------------------------------------------------------------------------------------------------

export type InlineStyleId = "bold" | "italic" | "underline" | "strike" | "code";

/** Marqueurs écrits, puis variantes reconnues au retrait (ex. `*x*` pour l'italique). */
const INLINE_MARKERS: Record<InlineStyleId, Array<[string, string]>> = {
  bold: [["**", "**"], ["__", "__"]],
  italic: [["_", "_"], ["*", "*"]],
  underline: [["<u>", "</u>"]],
  strike: [["~~", "~~"]],
  code: [["`", "`"]],
};

/** Préfixe de bloc d'une ligne, laissé hors de la mise en forme : indentation, `> `, puce, case, numéro, `#`. */
const BLOCK_PREFIX_RE = /^\s*(?:>\s?)*(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+|#{1,6}\s+)?/;

/** Longueur de la suite de `ch` en tête de `s`. */
const runLength = (s: string, ch: string): number => s.length - s.replace(new RegExp(`^\\${ch}+`), "").length;

/** Un marqueur d'un seul caractère (`*`, `_`) ne compte que s'il n'est pas doublé (`**` = gras), sauf `***`. */
function singleCharOk(text: string, open: string, atEnd: boolean): boolean {
  if (open.length !== 1 || !"*_".includes(open)) return true;
  const run = atEnd ? runLength([...text].reverse().join(""), open) : runLength(text, open);
  return run === 1 || run === 3;
}

/** Texte entièrement entouré par l'un des marqueurs du style → texte sans marqueurs, sinon undefined. */
function unwrapInline(core: string, id: InlineStyleId): string | undefined {
  if (id === "code") return core.match(/^(`+) ?([\s\S]*?) ?\1$/)?.[2];
  for (const [open, close] of INLINE_MARKERS[id]) {
    if (core.length <= open.length + close.length || !core.startsWith(open) || !core.endsWith(close)) continue;
    if (!singleCharOk(core, open, false) || !singleCharOk(core, close, true)) continue;
    return core.slice(open.length, core.length - close.length);
  }
  return undefined;
}

function wrapInline(core: string, id: InlineStyleId): string {
  if (id === "code") {
    const longest = Math.max(0, ...(core.match(/`+/g) ?? []).map((r) => r.length));
    const fence = "`".repeat(longest + 1);
    return longest ? `${fence} ${core} ${fence}` : `\`${core}\``;
  }
  const [open, close] = INLINE_MARKERS[id][0];
  return `${open}${core}${close}`;
}

interface Segment {
  /** Préfixe de bloc + espaces de tête, conservés hors des marqueurs. */
  head: string;
  core: string;
  /** Espaces de fin + saut de ligne. */
  tail: string;
}

/** Découpe ligne par ligne : la mise en forme s'applique au contenu de chaque ligne (un `**` ne traverse pas un paragraphe). */
function segments(text: string): Segment[] {
  return (text.match(/[^\r\n]*(?:\r?\n|$)/g) ?? []).filter((l, i, all) => l !== "" || i < all.length - 1).map((line) => {
    const eol = line.match(/\r?\n$/)?.[0] ?? "";
    const body = line.slice(0, line.length - eol.length);
    const prefix = body.match(BLOCK_PREFIX_RE)?.[0] ?? "";
    const rest = body.slice(prefix.length);
    const [, lead, core, trail] = rest.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
    return { head: prefix + lead, core, tail: trail + eol };
  });
}

const join = (segs: Segment[]): string => segs.map((s) => s.head + s.core + s.tail).join("");

/**
 * Bascule un style en ligne sur `text`. Retire le style si chaque ligne non vide l'a déjà, sinon l'ajoute aux lignes
 * qui ne l'ont pas. Espaces de bord et préfixes de bloc restent hors des marqueurs.
 * Ex. `toggleInline(" mot ", "bold")` → `" **mot** "` ; `toggleInline("**mot**", "bold")` → `"mot"`
 */
export function toggleInline(text: string, id: InlineStyleId): string {
  const segs = segments(text);
  const filled = segs.filter((s) => s.core);
  if (!filled.length) return text;
  const remove = filled.every((s) => unwrapInline(s.core, id) !== undefined);
  for (const s of filled) {
    const inner = unwrapInline(s.core, id);
    if (remove) s.core = inner!;
    else if (inner === undefined) s.core = wrapInline(s.core, id);
  }
  return join(segs);
}

/**
 * Marqueurs du style juste autour de la sélection (`**|mot|**`) : longueurs à retirer avant/après, sinon undefined.
 * Ex. `markersAround("du **", "** texte", "bold")` → `[2, 2]`
 */
export function markersAround(before: string, after: string, id: InlineStyleId): [number, number] | undefined {
  for (const [open, close] of INLINE_MARKERS[id]) {
    if (!before.endsWith(open) || !after.startsWith(close)) continue;
    if (!singleCharOk(before, open, true) || !singleCharOk(after, close, false)) continue;
    return [open.length, close.length];
  }
  return undefined;
}

/** Marqueurs à insérer au curseur (sans sélection ni mot) : `[ouverture, fermeture]`. */
export const emptyInlineMarkers = (id: InlineStyleId): [string, string] => INLINE_MARKERS[id][0];

// ---------------------------------------------------------------------------------------------------------------
// Couleur, statut, effacement
// ---------------------------------------------------------------------------------------------------------------

/** Couleurs de texte de l'éditeur Confluence (palette ADF). */
export const TEXT_COLOURS: ReadonlyArray<{ label: string; hex: string }> = [
  { label: "Rouge", hex: "#de350b" },
  { label: "Rouge vif", hex: "#ff5630" },
  { label: "Orange", hex: "#ff991f" },
  { label: "Jaune", hex: "#ffc400" },
  { label: "Vert foncé", hex: "#006644" },
  { label: "Vert", hex: "#36b37e" },
  { label: "Bleu foncé", hex: "#0747a6" },
  { label: "Bleu", hex: "#4c9aff" },
  { label: "Turquoise foncé", hex: "#008da6" },
  { label: "Turquoise", hex: "#00b8d9" },
  { label: "Violet foncé", hex: "#403294" },
  { label: "Violet", hex: "#6554c0" },
  { label: "Gris", hex: "#97a0af" },
];

const COLOR_SPAN_RE = /^<span style="color:\s*[^";]*;?\s*">([\s\S]*)<\/span>$/;

/**
 * Colore chaque ligne de `text` (`hex` absent : retire la couleur). Une couleur existante est remplacée.
 * Ex. `colorize("alerte", "#de350b")` → `<span style="color: #de350b">alerte</span>`
 */
export function colorize(text: string, hex?: string): string {
  const segs = segments(text);
  for (const s of segs.filter((seg) => seg.core)) {
    const inner = s.core.match(COLOR_SPAN_RE)?.[1] ?? s.core;
    s.core = hex ? `<span style="color: ${hex}">${inner}</span>` : inner;
  }
  return join(segs);
}

const STATUS_SPAN_RE = /^<span data-confluence-status="[^"]*"[^>]*>([\s\S]*)<\/span>$/;

/** Pastille de statut sur une ligne. Ex. `statusBadge("En cours", "Yellow")` → `<span data-confluence-status="Yellow">En cours</span>` */
export function statusBadge(text: string, colour: string): string {
  const { head, core, tail } = segments(text.replace(/\s*\r?\n\s*/g, " "))[0] ?? { head: "", core: "", tail: "" };
  const inner = core.match(STATUS_SPAN_RE)?.[1] ?? core;
  return `${head}<span data-confluence-status="${colour}">${inner || "STATUT"}</span>${tail}`;
}

/**
 * Retire gras, italique, souligné, barré, code en ligne, couleur et statut ; préfixes de bloc conservés.
 * Ex. `clearFormatting("**a** _b_ <u>c</u>")` → `"a b c"`
 */
export function clearFormatting(text: string): string {
  const rules: Array<[RegExp, string]> = [
    [/<span data-confluence-status="[^"]*"[^>]*>([\s\S]*?)<\/span>/g, "$1"],
    [/<span style="[^"]*">([\s\S]*?)<\/span>/g, "$1"],
    [/<\/?u>/g, ""],
    [/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, "$2"],
    [/~~(?=\S)([\s\S]*?\S)~~/g, "$1"],
    [/(^|[^\w*])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?![\w*])/gm, "$1$2"],
    [/(^|[^\w_])_(?=[^\s_])([^_\n]*?[^\s_])_(?![\w_])/gm, "$1$2"],
    [/(`+) ?([^`\n]+?) ?\1/g, "$2"],
  ];
  let out = text;
  for (let previous = ""; previous !== out; ) {
    previous = out;
    for (const [re, by] of rules) out = out.replace(re, by);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Liens et date
// ---------------------------------------------------------------------------------------------------------------

/** `[texte](url)` ; texte vide → autolien `<url>`. URL avec espaces ou parenthèses entre `<…>`. */
export function markdownLink(text: string, url: string): string {
  const target = /[\s()<>]/.test(url) ? `<${url}>` : url;
  return text.trim() ? `[${text.trim()}](${target})` : `<${url}>`;
}

/** Clé de ticket Jira, ex. `DEP-918`. */
export const JIRA_KEY_RE = /^[A-Z][A-Z0-9_]+-\d+$/;

/** Ex. `jiraIssueLink("DEP-918", "https://jira.example.com/")` → `[DEP-918](https://jira.example.com/browse/DEP-918)` */
export const jiraIssueLink = (key: string, baseUrl: string): string => `[${key}](${baseUrl.replace(/\/+$/, "")}/browse/${key})`;

/**
 * Lien vers une page Confluence par son titre ; espace vide = même espace.
 * Ex. `pageLink("la spec", "Spécification", "EP")` → `[la spec](<confluence-page://EP/Spécification>)`
 */
export function pageLink(text: string, title: string, space?: string): string {
  const href = space?.trim() ? `confluence-page://${space.trim()}/${title.trim()}` : `confluence-page:${title.trim()}`;
  return `[${text.trim() || title.trim()}](<${href}>)`;
}

const MONTHS = ["janvier", "fevrier", "mars", "avril", "mai", "juin", "juillet", "aout", "septembre", "octobre", "novembre", "decembre"];

/**
 * Date reconnue → date Confluence `📅 AAAA-MM-JJ`, sinon undefined.
 * Formats : `2026-12-15`, `15/12/2026`, `15-12-2026`, `15.12.2026`, `15/12/26`, `15 décembre 2026`, `1er mars 2026`.
 */
export function toConfluenceDate(text: string): string | undefined {
  const t = text.trim().replace(/^📅\s*/, "");
  const normalized = t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  let y: number, m: number, d: number;
  let match: RegExpMatchArray | null;
  if ((match = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) [y, m, d] = [+match[1], +match[2], +match[3]];
  else if ((match = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/))) {
    [d, m, y] = [+match[1], +match[2], +match[3]];
    if (match[3].length === 2) y += 2000;
  } else if ((match = normalized.match(/^(\d{1,2})(?:er)?\s+([a-z]+)\s+(\d{4})$/)) && MONTHS.includes(match[2])) {
    [d, m, y] = [+match[1], MONTHS.indexOf(match[2]) + 1, +match[3]];
  } else return undefined;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return undefined;
  return `📅 ${date.toISOString().slice(0, 10)}`;
}

// ---------------------------------------------------------------------------------------------------------------
// Lignes entières : titres et listes
// ---------------------------------------------------------------------------------------------------------------

const LIST_MARKER_RE = /^(\s*)(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)/;
const HEADING_RE = /^(\s*)#{1,6}\s+/;

/** Titre de niveau `level` (0 : paragraphe) sur chaque ligne non vide ; puces et `#` existants retirés. */
export function setHeading(lines: string[], level: number): string[] {
  return lines.map((line) => {
    if (!line.trim()) return line;
    const text = line.replace(LIST_MARKER_RE, "").replace(HEADING_RE, "").trim();
    return level ? `${"#".repeat(level)} ${text}` : text;
  });
}

export type ListKind = "bullet-list" | "ordered-list" | "task-list";

const LIST_KIND_RE: Record<ListKind, RegExp> = {
  "task-list": /^\s*[-*+]\s+\[[ xX]\]\s/,
  "bullet-list": /^\s*[-*+]\s+(?!\[[ xX]\]\s)/,
  "ordered-list": /^\s*\d+[.)]\s/,
};

/**
 * Bascule une liste sur les lignes : retirée si toutes les lignes non vides sont déjà de ce type, sinon appliquée
 * (en remplaçant puce, case, numéro ou `#` existants). Indentation conservée, numérotation par niveau.
 * Ex. `toggleList(["a", "b"], "ordered-list")` → `["1. a", "2. b"]`
 */
export function toggleList(lines: string[], kind: ListKind): string[] {
  const filled = lines.filter((l) => l.trim());
  const remove = filled.length > 0 && filled.every((l) => LIST_KIND_RE[kind].test(l));
  const counters = new Map<number, number>();
  return lines.map((line) => {
    if (!line.trim()) return line;
    const indent = line.match(/^\s*/)![0];
    const text = line.replace(LIST_MARKER_RE, "").replace(HEADING_RE, "").trim();
    if (remove) return `${indent}${text}`;
    for (const depth of counters.keys()) if (depth > indent.length) counters.delete(depth);
    const n = (counters.get(indent.length) ?? 0) + 1;
    counters.set(indent.length, n);
    const marker = kind === "ordered-list" ? `${n}.` : kind === "task-list" ? "- [ ]" : "-";
    return `${indent}${marker} ${text}`;
  });
}
