// Tableaux : actions sur la sélection de cellules (barre et menu contextuel) et menu contextuel.
import type { Align } from "../../table-ops.js";
import { h } from "../dom.js";
import { closeMenus } from "../palette-ui.js";
import { editSource } from "../rich-edit.js";
import { state } from "../state.js";
import { editCell } from "./cell-edit.js";
import { type TableCtl, tableOp } from "./ctl.js";
import { colsOf, rowsOf, single } from "./grid.js";

/** Actions possibles sur la sélection courante (barre et menu contextuel). */
export function tableActions(): { label: string; title: string; run: () => void; enabled: boolean; danger?: boolean }[] {
  const active = state.active;
  if (!active) return [];
  const { ctl, rect, anchor } = active;
  const gfm = ctl.kind === "gfm";
  const rows = rowsOf(rect);
  const cols = colsOf(rect);
  const nRows = rows.length > 1 ? ` (${rows.length})` : "";
  const nCols = cols.length > 1 ? ` (${cols.length})` : "";
  const delRows = rows.length < ctl.height && !(gfm && rect.top === 0);
  return [
    { label: "＋ Ligne ↑", title: "Insérer une ligne au-dessus", enabled: !(gfm && rect.top === 0), run: () => tableOp(ctl, { op: "insertRow", at: rect.top }, { row: rect.top, col: rect.left }) },
    { label: "＋ Ligne ↓", title: "Insérer une ligne en dessous", enabled: true, run: () => tableOp(ctl, { op: "insertRow", at: rect.bottom + 1 }, { row: rect.bottom + 1, col: rect.left }) },
    { label: "＋ Col. ←", title: "Insérer une colonne à gauche", enabled: true, run: () => tableOp(ctl, { op: "insertCol", at: rect.left }, { row: rect.top, col: rect.left }) },
    { label: "＋ Col. →", title: "Insérer une colonne à droite", enabled: true, run: () => tableOp(ctl, { op: "insertCol", at: rect.right + 1 }, { row: rect.top, col: rect.right + 1 }) },
    {
      label: `🗑 Ligne${nRows}`,
      title: gfm && rect.top === 0 ? "La ligne d'en-tête d'un tableau Markdown ne peut pas être supprimée" : "Supprimer la ou les lignes sélectionnées",
      enabled: delRows,
      danger: true,
      run: () => tableOp(ctl, rows.reverse().map((row) => ({ op: "deleteRow", row })), { row: Math.min(rect.top, ctl.height - rows.length - 1), col: rect.left }),
    },
    {
      label: `🗑 Colonne${nCols}`,
      title: "Supprimer la ou les colonnes sélectionnées",
      enabled: cols.length < ctl.width,
      danger: true,
      run: () => tableOp(ctl, cols.reverse().map((col) => ({ op: "deleteCol", col })), { row: rect.top, col: Math.min(rect.left, ctl.width - cols.length - 1) }),
    },
    {
      label: "⊞ Fusionner",
      title: gfm ? "Fusionner les cellules (le tableau passe en HTML, seul format qui le permet)" : "Fusionner les cellules sélectionnées",
      enabled: !single(rect),
      run: () => tableOp(ctl, { op: "merge", rect }, { row: rect.top, col: rect.left }),
    },
    {
      label: "⊟ Diviser",
      title: "Diviser la cellule fusionnée",
      enabled: ctl.merged(anchor.row, anchor.col),
      run: () => tableOp(ctl, { op: "split", row: anchor.row, col: anchor.col }, anchor),
    },
  ];
}

/** Couleurs de fond des cellules proposées (palette des tableaux Confluence). */
const BACKGROUNDS: [string, string][] = [
  ["gris", "#f4f5f7"],
  ["bleu", "#deebff"],
  ["turquoise", "#e6fcff"],
  ["vert", "#e3fcef"],
  ["jaune", "#fffae6"],
  ["rouge", "#ffebe6"],
  ["violet", "#eae6ff"],
];

export function tableMenu(ctl: TableCtl, x: number, y: number): void {
  closeMenus();
  if (!state.active) return;
  const { anchor } = state.active;
  const item = (label: string, run: () => void, enabled = true, title = "") =>
    h("button", {
      className: "codoc-menu-item",
      type: "button",
      textContent: label,
      title,
      disabled: !enabled,
      onclick: () => {
        closeMenus();
        run();
      },
    });
  const sep = () => h("hr");
  const cell = ctl.cellAt(anchor.row, anchor.col);
  const gfm = ctl.kind === "gfm";
  const align = (label: string, value: Align) => item(label, () => tableOp(ctl, { op: "align", col: anchor.col, align: value }, anchor));
  const { headers, height, width } = ctl;
  const toHtml = gfm ? " (le tableau passe en HTML)" : "";
  const rowMovable = (row: number) => (gfm ? row > 0 : row >= 0) && row < height;
  const { rect } = state.active;
  const swatch = (name: string, color: string | undefined) => {
    const b = h("button", {
      className: "codoc-swatch",
      type: "button",
      title: `Fond : ${name}${toHtml}`,
      textContent: color ? "" : "∅",
      onclick: () => {
        closeMenus();
        tableOp(ctl, { op: "bg", rect, color }, anchor);
      },
    });
    if (color) b.style.background = color;
    return b;
  };
  const menu = (state.menuEl = h(
    "div",
    { className: "codoc-menu" },
    item("Modifier la cellule", () => cell && editCell(ctl, cell)),
    sep(),
    ...tableActions().map((a) => item(a.label, a.run, a.enabled, a.title)),
    sep(),
    item(`${headers.row ? "✓ " : ""}Ligne d'en-tête`, () => tableOp(ctl, { op: "header", axis: "row", on: !headers.row }, anchor), true, headers.row ? `Retirer la ligne d'en-tête${toHtml}` : "Faire de la première ligne un en-tête"),
    item(`${headers.col ? "✓ " : ""}Colonne d'en-tête`, () => tableOp(ctl, { op: "header", axis: "col", on: !headers.col }, anchor), true, headers.col ? "Retirer la colonne d'en-tête" : `Faire de la première colonne un en-tête${toHtml}`),
    sep(),
    item("Monter la ligne", () => tableOp(ctl, { op: "moveRow", row: anchor.row, to: anchor.row - 1 }, { row: anchor.row - 1, col: anchor.col }), rowMovable(anchor.row - 1) && rowMovable(anchor.row)),
    item("Descendre la ligne", () => tableOp(ctl, { op: "moveRow", row: anchor.row, to: anchor.row + 1 }, { row: anchor.row + 1, col: anchor.col }), rowMovable(anchor.row) && anchor.row + 1 < height),
    item("Déplacer la colonne à gauche", () => tableOp(ctl, { op: "moveCol", col: anchor.col, to: anchor.col - 1 }, { row: anchor.row, col: anchor.col - 1 }), anchor.col > 0),
    item("Déplacer la colonne à droite", () => tableOp(ctl, { op: "moveCol", col: anchor.col, to: anchor.col + 1 }, { row: anchor.row, col: anchor.col + 1 }), anchor.col + 1 < width),
    sep(),
    align("Aligner à gauche", "left"),
    align("Centrer", "center"),
    align("Aligner à droite", "right"),
    align("Alignement par défaut", null),
    sep(),
    h(
      "div",
      { className: "codoc-swatches" },
      swatch("aucun", undefined),
      ...BACKGROUNDS.map(([name, color]) => swatch(name, color)),
    ),
    item("Largeurs automatiques", () => tableOp(ctl, { op: "widths", widths: undefined }, anchor), !gfm && (!!ctl.el.dataset.widths || !!ctl.el.querySelector("colgroup:not([data-codoc-view])")), "Oublier les largeurs de colonnes (aussi : double-clic sur un bord de colonne)"),
    sep(),
    item("Modifier le source du tableau", () => editSource(ctl.box, ctl.range)),
  ));
  document.body.append(menu);
  const { offsetWidth: w, offsetHeight: hgt } = menu;
  menu.style.left = `${Math.min(x, window.innerWidth - w - 4) + window.scrollX}px`;
  menu.style.top = `${Math.min(y, window.innerHeight - hgt - 4) + window.scrollY}px`;
}
