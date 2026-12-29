// Éditeur visuel : changer le type (nombre et largeurs des colonnes) et la largeur d'une section en colonnes
// `<!-- layout TYPE [mode] [px] -->` … `<!-- /layout -->`. Confluence n'a que des répartitions fixes : la largeur
// des colonnes se règle par le type (½ ½, ⅓ ⅔, ¼ ½ ¼…).
import {
  formatLayoutSpec,
  LAYOUT_CELL_COUNTS,
  LAYOUT_CLOSE_RE,
  LAYOUT_COLUMN_RE,
  type LayoutSpec,
  parseLayoutOpen,
} from "../../../src/services/conversion/shared/layouts.js";

export { LAYOUT_CELL_COUNTS, parseLayoutOpen };
export type { LayoutSpec };

/** Types proposés dans l'éditeur, avec leur répartition. */
export const LAYOUT_CHOICES: readonly { type: string; label: string }[] = [
  { type: "single", label: "1 colonne" },
  { type: "two_equal", label: "2 colonnes : ½ ½" },
  { type: "two_left_sidebar", label: "2 colonnes : ⅓ ⅔" },
  { type: "two_right_sidebar", label: "2 colonnes : ⅔ ⅓" },
  { type: "three_equal", label: "3 colonnes : ⅓ ⅓ ⅓" },
  { type: "three_with_sidebars", label: "3 colonnes : ¼ ½ ¼" },
  { type: "four_equal", label: "4 colonnes égales" },
  { type: "five_equal", label: "5 colonnes égales" },
];

export const LAYOUT_MODE_CHOICES: readonly { mode: string; label: string }[] = [
  { mode: "default", label: "Largeur normale" },
  { mode: "wide", label: "Large" },
  { mode: "full-width", label: "Pleine largeur" },
];

const OPEN = /^\s*<!--\s*layout\b/;

/**
 * Nouveau source d'une section (lignes de `<!-- layout` à `<!-- /layout -->` inclus) avec le type et le mode donnés :
 * marqueurs `<!-- column -->` ajoutés (colonnes vides) ou retirés (contenu fusionné dans la dernière colonne gardée).
 * Les sections imbriquées ne sont pas touchées. `undefined` si les lignes ne forment pas une section.
 */
export function relayout(lines: readonly string[], spec: Partial<LayoutSpec>): string[] | undefined {
  const current = parseLayoutOpen(lines[0] ?? "");
  let close = lines.length - 1;
  while (close > 0 && !LAYOUT_CLOSE_RE.test(lines[close].trim())) close--;
  if (!current || close <= 0) return undefined;
  const next: LayoutSpec = { ...current, ...spec };
  const want = LAYOUT_CELL_COUNTS[next.type] ?? 1;

  // Marqueurs de colonne de premier niveau.
  const columns: number[] = [];
  let depth = 0;
  for (let i = 1; i < close; i++) {
    const line = lines[i].trim();
    if (OPEN.test(line)) depth++;
    else if (LAYOUT_CLOSE_RE.test(line)) depth--;
    else if (depth === 0 && LAYOUT_COLUMN_RE.test(line)) columns.push(i);
  }

  const out = [`<!-- layout ${formatLayoutSpec(next)} -->`];
  const drop = new Set(columns.slice(Math.max(want, 1)));
  for (let i = 1; i < close; i++) {
    if (!drop.has(i)) out.push(lines[i]);
    // Marqueur retiré : la ligne vide qui le suit aussi, pour ne pas accumuler les blancs.
    else if (lines[i + 1]?.trim() === "") i++;
  }
  for (let n = columns.length; n < want; n++) {
    if (out.at(-1)?.trim() !== "") out.push("");
    out.push("<!-- column -->", "", `Colonne ${n + 1}`, "");
  }
  if (out.at(-1)?.trim() !== "") out.push("");
  out.push(lines[close], ...lines.slice(close + 1));
  return out;
}
