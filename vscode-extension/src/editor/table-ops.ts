// Opérations de l'éditeur visuel sur un tableau, quel que soit son format : un seul type d'opération, appliqué par
// le modèle GFM (`table-model`) ou HTML (`html-table-model`), chacun avec son sérialiseur. Pur, testable hors webview.
import { applyHtmlTableOp, gfmToHtml, type HtmlTable, serializeHtmlTable } from "./html-table-model.js";
import { applyTableOp, serializeTable, type TableModel } from "./table-model.js";

export type Align = "left" | "center" | "right" | null;

export interface Rect {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

/** `set.value` : Markdown brut (GFM) ou HTML (tableau HTML). `merge`/`split` : HTML seulement ; `align`/`moveRow` : GFM seulement. */
export type TableOp =
  | { op: "set"; row: number; col: number; value: string }
  | { op: "insertRow"; at: number }
  | { op: "deleteRow"; row: number }
  | { op: "insertCol"; at: number }
  | { op: "deleteCol"; col: number }
  | { op: "merge"; rect: Rect }
  | { op: "split"; row: number; col: number }
  | { op: "align"; col: number; align: Align }
  | { op: "moveRow"; row: number; to: number };

export type TableSource = { kind: "gfm"; model: TableModel } | { kind: "html"; table: HtmlTable };

/**
 * Applique `ops` dans l'ordre et rend les nouvelles lignes source ; undefined si une opération est impossible.
 * Une fusion sur un tableau GFM le fait passer en HTML (`renderInline` rend le Markdown de ses cellules).
 */
export function applyTableOps(source: TableSource, ops: readonly TableOp[], renderInline: (markdown: string) => string): string[] | undefined {
  let gfm = source.kind === "gfm" ? source.model : undefined;
  let html = source.kind === "html" ? source.table : undefined;
  for (const op of ops) {
    if (gfm && op.op === "merge") {
      html = gfmToHtml(gfm, renderInline);
      gfm = undefined;
    }
    if (gfm) gfm = applyTableOp(gfm, op);
    else if (html) html = applyHtmlTableOp(html, op);
    if (!gfm && !html) return undefined;
  }
  return html ? serializeHtmlTable(html) : gfm && serializeTable(gfm);
}
