// Macros « à corps riche » - blockquote typé au pull (`[info] …`), macro structurée au publish.
import { CUSTOM_PANEL_MARKER } from "./custom-panel.js";

/** Noms des macros Confluence converties en blockquote typé. */
export const RICH_BODY_MACRO_TYPES = ["info", "note", "warning", "tip", "expand"] as const;

/** Fragment d'alternation regex des noms de macros, ex. "info|note|warning|tip|expand". */
export const RICH_BODY_MACRO_TYPES_PATTERN = RICH_BODY_MACRO_TYPES.join("|");

// Panneaux : le marqueur markdown est le nom affiché dans l'UI Confluence, décalé du nom de macro stockée
// (« Avertissement » jaune = macro `note`, « Erreur » rouge = macro `warning`, « Réussite » verte = macro `tip`).
// La note violette n'a pas de macro : Confluence la stocke en extension ADF (`panel-type` = marqueur).
const MACRO_BY_MARKER: Record<string, string> = { info: "info", success: "tip", warning: "note", error: "warning", expand: "expand" };
const MARKER_BY_MACRO: Record<string, string> = Object.fromEntries(Object.entries(MACRO_BY_MARKER).map(([k, v]) => [v, k]));
/** Panneaux stockés en extension ADF (sans macro). */
export const ADF_PANEL_MARKERS: readonly string[] = ["note"];
/** Anciens marqueurs acceptés au publish. */
const MARKER_ALIASES: Record<string, string> = { tip: "success" };

/** Marqueurs de panneau à proposer à l'écriture (sans les alias historiques), ex. `["info", "success", …, "note"]`. */
export const PANEL_MARKERS: readonly string[] = [...Object.keys(MACRO_BY_MARKER).filter((m) => m !== "expand"), ...ADF_PANEL_MARKERS, CUSTOM_PANEL_MARKER];

/** Marqueurs `> [type]` reconnus, ex. "info|success|warning|error|expand|note|panel|tip". */
export const RICH_BODY_MARKERS_PATTERN = [...Object.keys(MACRO_BY_MARKER), ...ADF_PANEL_MARKERS, CUSTOM_PANEL_MARKER, ...Object.keys(MARKER_ALIASES)].join("|");

/** Ex. `markerForMacro("note")` → `"warning"` (panneau jaune). */
export const markerForMacro = (macro: string): string => MARKER_BY_MACRO[macro] ?? macro;

/** Ex. `macroForMarker("warning")` → `"note"` ; undefined pour un panneau ADF (`note`) ou personnalisé (`panel`). */
export const macroForMarker = (marker: string): string | undefined => {
  const m = marker.toLowerCase();
  return MACRO_BY_MARKER[MARKER_ALIASES[m] ?? m];
};

/** Marqueur `> [quote]` : citation Confluence native (`<blockquote>`), distincte du `>` nu qui publie une macro info. */
export const NATIVE_QUOTE_MARKER = "quote";
