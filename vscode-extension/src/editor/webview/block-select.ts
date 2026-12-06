// Bloc sélectionné : état, poignée et source Markdown. Module de base, sans dépendance vers les modes d'édition
// (rich-edit, tables) qui l'importent : il casse le cycle selection ↔ rich-edit / tables.
import { blocks, button, docEl, handle, parseRange, placeAbove } from "./dom.js";
import { send, state } from "./state.js";

export const DRAG_TYPE = "application/x-codoc-block";

export function updateToc(): void {
  const range = parseRange(state.selected);
  send({ type: "toc", version: state.version, line: range ? range[1] : 0 });
}

export const dragGrip = button("⠿", "Glisser pour déplacer le bloc", () => {}, "codoc-grip");
dragGrip.draggable = true;
export const tocButton = button("↻", "Actualiser le sommaire avec les titres de la page", () => updateToc());

export const current = () => (state.selected ? blocks().find((b) => b.dataset.block === state.selected) : undefined);
export const blockSource = (range: string) => {
  const r = parseRange(range)!;
  return state.lines.slice(r[0], r[1]).join("\n");
};

export function select(block: HTMLElement | undefined): void {
  docEl.querySelectorAll(".codoc-selected").forEach((el) => el.classList.remove("codoc-selected"));
  state.selected = block?.dataset.block;
  if (!block) {
    handle.style.display = "none";
    return;
  }
  block.classList.add("codoc-selected");
  tocButton.style.display = block.closest(".codoc-toc") ? "" : "none";
  handle.style.display = "flex";
  placeAbove(handle, block, "right");
}
