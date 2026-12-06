// Largeur d'un bloc (code, panneau, bloc dépliable, séparateur) ↔ suffixe markdown `{mode [px]}` en fin de ligne
// d'ouverture, même vocabulaire que les sections de colonnes (`default`, `wide`, `full-width`, largeur optionnelle).
// Ex. ```` ```bash {wide 760} ````, `> [info Titre] {wide 1800}`, `> [expand Détail] {full-width}`, `--- {wide 760}`.

export interface BlockWidth {
  mode: string;
  width?: string;
}

const MODES = "default|wide|full-width";

/** Suffixe en fin de chaîne (blanc devant compris). */
export const BLOCK_WIDTH_SUFFIX_RE = new RegExp(`[ \\t]*\\{(${MODES})(?:[ \\t]+(\\d+))?\\}[ \\t]*$`);

/** Fragment regex (sans groupe capturant) du suffixe, pour l'intégrer à un motif plus large. */
export const BLOCK_WIDTH_SUFFIX_PATTERN = `\\{(?:${MODES})(?:[ \\t]+\\d+)?\\}`;

/** Ex. `{mode: "wide", width: "760"}` → `"{wide 760}"` ; `undefined` si rien à écrire. */
export function formatBlockWidth(w: BlockWidth | undefined): string {
  if (!w || (w.mode === "default" && !w.width)) return "";
  return `{${w.mode}${w.width ? ` ${w.width}` : ""}}`;
}

/** Ex. `"bash {wide 760}"` → `{rest: "bash", width: {mode: "wide", width: "760"}}`. */
export function splitBlockWidth(text: string): { rest: string; width?: BlockWidth } {
  const m = text.match(BLOCK_WIDTH_SUFFIX_RE);
  if (!m) return { rest: text };
  return { rest: text.slice(0, m.index).trimEnd(), width: { mode: m[1], width: m[2] } };
}

/** Valeur d'attribut HTML intermédiaire du pull. Ex. `{mode: "wide", width: "760"}` → `"wide 760"`. */
export const blockWidthAttr = (w: BlockWidth | undefined): string => formatBlockWidth(w).slice(1, -1);

/** Ex. `"wide 760"` → `{mode: "wide", width: "760"}`. */
export function parseBlockWidthAttr(value: string | null | undefined): BlockWidth | undefined {
  return value ? splitBlockWidth(`{${value}}`).width : undefined;
}

/** Largeur d'une macro à partir de `breakoutMode` / `breakoutWidth` (et `data-layout` de la balise, cas du bloc dépliable). */
export function macroBlockWidth(mode: string | undefined, width: string | undefined): BlockWidth | undefined {
  if (!mode && !width) return undefined;
  return { mode: mode ?? "default", width };
}
