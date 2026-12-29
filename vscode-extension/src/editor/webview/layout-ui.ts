// Section en colonnes sélectionnée (`.codoc-layout-block`, cf. source-map.ts) : menu « ▥ Colonnes » de la poignée
// pour choisir le nombre et la répartition des colonnes (types Confluence) et la largeur de la section.
import { LAYOUT_CHOICES, LAYOUT_MODE_CHOICES, type LayoutSpec, parseLayoutOpen, relayout } from "../layout-ops.js";
import { current } from "./block-select.js";
import { button, h, parseRange } from "./dom.js";
import { closeMenus } from "./palette-ui.js";
import { send, state } from "./state.js";

function layoutMenu(block: HTMLElement, x: number, y: number): void {
  closeMenus();
  const range = parseRange(block.dataset.block);
  if (!range) return;
  const lines = state.lines.slice(range[0], range[1]);
  const spec = parseLayoutOpen(lines[0] ?? "");
  if (!spec) return;
  const apply = (next: Partial<LayoutSpec>) => {
    const out = relayout(lines, next);
    if (out) send({ type: "replace", version: state.version, start: range[0], end: range[1], text: out.join("\n") });
  };
  const item = (label: string, checked: boolean, run: () => void, title = "") =>
    h("button", {
      className: "codoc-menu-item",
      type: "button",
      textContent: `${checked ? "✓ " : " "}${label}`,
      title,
      onclick: () => {
        closeMenus();
        if (!checked) run();
      },
    });
  const menu = (state.menuEl = h(
    "div",
    { className: "codoc-menu" },
    h("div", { className: "codoc-menu-title", textContent: "Colonnes" }),
    ...LAYOUT_CHOICES.map((c) =>
      item(c.label, c.type === spec.type || (c.type === "single" && spec.type === "fixed-width"), () => apply({ type: c.type }), "Colonnes en trop : leur contenu passe dans la dernière colonne gardée"),
    ),
    h("hr"),
    h("div", { className: "codoc-menu-title", textContent: "Largeur de la section" }),
    ...LAYOUT_MODE_CHOICES.map((m) => item(m.label, m.mode === spec.mode, () => apply({ mode: m.mode }))),
  ));
  document.body.append(menu);
  const { offsetWidth: w, offsetHeight: hgt } = menu;
  menu.style.left = `${Math.min(x, window.innerWidth - w - 4) + window.scrollX}px`;
  menu.style.top = `${Math.min(y, window.innerHeight - hgt - 4) + window.scrollY}px`;
}

/** Bouton de la poignée, visible seulement sur une section en colonnes (CSS : `.codoc-handle[data-kind=layout]`). */
export const layoutButton = button(
  "▥ Colonnes",
  "Nombre et largeur des colonnes, largeur de la section",
  (e) => {
    const block = current();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    if (block) layoutMenu(block, r.left, r.bottom + 2);
  },
  "codoc-btn codoc-layout-btn",
);
