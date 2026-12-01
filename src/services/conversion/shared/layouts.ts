// Mises en page Confluence (colonnes, `<ac:layout>`) ↔ commentaires HTML markdown, invisibles au rendu :
//   <!-- layout two_equal wide 845 -->
//   <!-- column -->
//   …markdown de la colonne…
//   <!-- column -->
//   …
//   <!-- /layout -->
// Une section pleine largeur à une colonne (`fixed-width`, cas par défaut) n'a pas de marqueur : contenu normal.

export interface LayoutSpec {
  type: string;
  mode: string;
  width?: string;
}

const DEFAULT_MODE = "default";
const FIXED_WIDTH = "fixed-width";

/** Nombre de colonnes attendu par type de section Confluence. */
const CELL_COUNT: Record<string, number> = {
  "fixed-width": 1,
  single: 1,
  two_equal: 2,
  two_left_sidebar: 2,
  two_right_sidebar: 2,
  three_equal: 3,
  three_with_sidebars: 3,
  four_equal: 4,
  five_equal: 5,
};

/** Types de section Confluence → nombre de colonnes, ex. `{two_equal: 2, …}`. */
export const LAYOUT_CELL_COUNTS: Readonly<Record<string, number>> = CELL_COUNT;

/** Largeurs de section (`ac:breakout-mode`). */
export const LAYOUT_MODES: readonly string[] = [DEFAULT_MODE, "wide", "full-width"];

/** Section sans marqueur : pleine largeur, une colonne, largeur par défaut. */
export const isPlainSection = (spec: LayoutSpec, cells: number): boolean =>
  spec.type === FIXED_WIDTH && spec.mode === DEFAULT_MODE && !spec.width && cells <= 1;

/** Ex. `{type: "two_equal", mode: "wide", width: "845"}` → `"two_equal wide 845"` ; mode par défaut omis s'il n'y a pas de largeur. */
export const formatLayoutSpec = ({type, mode, width}: LayoutSpec): string =>
  [type, mode !== DEFAULT_MODE || width ? mode : "", width ?? ""].filter(Boolean).join(" ");

export const LAYOUT_OPEN_RE = /^<!--\s*layout\s+([a-z_-]+)(?:\s+([a-z-]+))?(?:\s+(\d+))?\s*-->\s*$/;
export const LAYOUT_COLUMN_RE = /^<!--\s*column\s*-->\s*$/;
export const LAYOUT_CLOSE_RE = /^<!--\s*\/layout\s*-->\s*$/;

/** Ex. `"<!-- layout two_equal wide -->"` → `{type: "two_equal", mode: "wide"}` */
export function parseLayoutOpen(comment: string): LayoutSpec | undefined {
  const m = comment.trim().match(LAYOUT_OPEN_RE);
  return m ? {type: m[1], mode: m[2] ?? DEFAULT_MODE, width: m[3]} : undefined;
}

/** `<ac:layout-section>` ; colonnes complétées (vides) ou fusionnées dans la dernière selon le type. */
export function layoutSectionXml(spec: LayoutSpec, cells: string[]): string {
  const count = CELL_COUNT[spec.type];
  let fitted = cells.length ? cells : [""];
  if (count && fitted.length > count) fitted = [...fitted.slice(0, count - 1), fitted.slice(count - 1).join("\n")];
  while (count && fitted.length < count) fitted.push("");
  const width = spec.width ? ` ac:breakout-width="${spec.width}"` : "";
  const body = fitted.map((c) => `<ac:layout-cell>\n${c.trim() || "<p />"}\n</ac:layout-cell>`).join("\n");
  return `<ac:layout-section ac:type="${spec.type}" ac:breakout-mode="${spec.mode}"${width}>\n${body}\n</ac:layout-section>`;
}

/** Section pleine largeur à une colonne (contenu hors marqueurs, bandeau, sommaire). */
export const plainSectionXml = (content: string): string =>
  layoutSectionXml({type: FIXED_WIDTH, mode: DEFAULT_MODE}, [content]);

export const LAYOUT_OPEN_TAG = "<ac:layout>";
export const PLAIN_SECTION_START = `${LAYOUT_OPEN_TAG}\n<ac:layout-section ac:type="${FIXED_WIDTH}" ac:breakout-mode="${DEFAULT_MODE}">\n<ac:layout-cell>\n`;
