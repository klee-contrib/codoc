// Bloc sélectionné : état, poignée et source Markdown. Module de base, sans dépendance vers les modes d'édition
// (rich-edit, tables) qui l'importent : il casse le cycle selection ↔ rich-edit / tables.
import { outerRanges } from "../line-edits.js";
import { blocks, button, docEl, h, handle, parseRange, placeAbove, type Range } from "./dom.js";
import { send, state } from "./state.js";

export const DRAG_TYPE = "application/x-codoc-block";

export function updateToc(): void {
  const range = parseRange(state.selected);
  send({ type: "toc", version: state.version, line: range ? range[1] : 0 });
}

export const dragGrip = button("⠿", "Glisser pour déplacer le bloc (ou saisir son contour) — Alt+↑/↓ : monter / descendre", () => {}, "codoc-grip");
dragGrip.draggable = true;
export const tocButton = button("↻", "Actualiser le sommaire avec les titres de la page", () => updateToc());

export const current = () => (state.selected ? blocks().find((b) => b.dataset.block === state.selected) : undefined);
export const blockSource = (range: string) => {
  const r = parseRange(range)!;
  return state.lines.slice(r[0], r[1]).join("\n");
};

/** Plages de la sélection (bloc principal + blocs ajoutés par Ctrl+clic / Maj+clic), triées, sans imbrication. */
export const selectedRanges = (): Range[] => outerRanges([state.selected, ...state.extra].map(parseRange).filter((r): r is Range => !!r));

/** Source Markdown de la sélection (blocs séparés par une ligne vide). */
export const selectionSource = () =>
  selectedRanges()
    .map(([start, end]) => state.lines.slice(start, end).join("\n"))
    .join("\n\n");

export const multiSelected = () => state.extra.length > 0;

/** Nombre de blocs sélectionnés, affiché dans la poignée en multi-sélection. */
export const countLabel = h("span", { className: "codoc-handle-count" });

function paint(primary: HTMLElement | undefined): void {
  docEl.querySelectorAll(".codoc-selected").forEach((el) => el.classList.remove("codoc-selected"));
  const ids = new Set([state.selected, ...state.extra]);
  for (const block of blocks()) if (ids.has(block.dataset.block)) block.classList.add("codoc-selected");
  if (!primary) {
    handle.style.display = "none";
    return;
  }
  const multi = multiSelected();
  handle.classList.toggle("codoc-handle-multi", multi);
  countLabel.textContent = multi ? `${selectedRanges().length} blocs` : "";
  tocButton.style.display = !multi && primary.matches(".codoc-toc-block") ? "" : "none";
  handle.dataset.kind = primary.matches(".codoc-layout-block") ? "layout" : "";
  handle.style.display = "flex";
  placeAbove(handle, primary, "right");
}

/** Sélectionne un seul bloc (ou aucun). */
export function select(block: HTMLElement | undefined): void {
  state.selected = block?.dataset.block;
  state.extra = [];
  state.anchor = state.selected;
  paint(block);
}

/** Ctrl+clic : ajoute le bloc à la sélection, ou l'en retire. */
export function toggleSelect(block: HTMLElement): void {
  const id = block.dataset.block!;
  if (!state.selected) return select(block);
  if (id === state.selected) {
    const [next, ...rest] = state.extra;
    state.selected = next;
    state.extra = rest;
  } else if (state.extra.includes(id)) state.extra = state.extra.filter((x) => x !== id);
  else {
    state.extra.push(state.selected);
    state.selected = id;
    state.anchor = id;
  }
  paint(state.selected ? blocks().find((b) => b.dataset.block === state.selected) : undefined);
}

/** Blocs frères (même conteneur), dans l'ordre. */
export const siblingBlocks = (block: HTMLElement) =>
  [...(block.parentElement?.children ?? [])].filter((el): el is HTMLElement => el instanceof HTMLElement && !!el.dataset.block);

/** Maj+clic ou Maj+↑/↓ : sélectionne les blocs frères entre l'ancre (premier bloc sélectionné) et `block`. */
export function extendSelect(block: HTMLElement, anchor = state.anchor): void {
  const first = anchor ? blocks().find((b) => b.dataset.block === anchor) : current();
  if (!first || first.parentElement !== block.parentElement) return select(block);
  const siblings = siblingBlocks(block);
  const [a, b] = [siblings.indexOf(first), siblings.indexOf(block)].sort((x, y) => x - y);
  state.selected = block.dataset.block;
  state.extra = siblings
    .slice(a, b + 1)
    .map((el) => el.dataset.block!)
    .filter((id) => id !== state.selected);
  state.anchor = first.dataset.block;
  paint(block);
}

/** Rétablit la sélection après un rendu (blocs disparus ignorés). */
export function restoreSelection(): void {
  const ids = new Set(blocks().map((b) => b.dataset.block));
  state.extra = state.extra.filter((id) => ids.has(id));
  if (!state.selected || !ids.has(state.selected)) {
    state.selected = state.extra.shift();
  }
  // Ancre disparue (plages décalées par l'édition) : Maj+clic repart du bloc principal, sans perdre la sélection.
  if (!state.anchor || !ids.has(state.anchor)) state.anchor = state.selected;
  paint(state.selected ? blocks().find((b) => b.dataset.block === state.selected) : undefined);
}
