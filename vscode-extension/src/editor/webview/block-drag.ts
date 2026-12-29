// Déplacer un bloc en saisissant son contour : le curseur devient une main près du bord d'un bloc ; cliquer-glisser
// le dépose dans la zone d'insertion (`.codoc-ins`) la plus proche. La multi-sélection se déplace d'un bloc.
import { select, selectedRanges } from "./block-select.js";
import { blocks, docEl, parseRange, type Range } from "./dom.js";
import { send, state } from "./state.js";

/** Bande de saisie autour du bord d'un bloc : `OUTSIDE` px à l'extérieur, `INSIDE` px à l'intérieur. */
const OUTSIDE = 7;
const INSIDE = 4;
/** Déplacement minimal (px) avant de commencer à glisser : en deçà, c'est un clic (sélection). */
const THRESHOLD = 4;

/** Éléments qui gardent leur propre comportement au bord d'un bloc. */
const OWN = "button, input, textarea, select, a, .codoc-ins-btn, .codoc-table-sizer, .codoc-handle, [contenteditable=true], [contenteditable=plaintext-only]";

/** Pointeur sur le document (ou ses marges), hors des contrôles qui gardent leur comportement. */
const free = (target: HTMLElement | null): boolean =>
  !state.editing && !!target && !target.closest?.(OWN) && (docEl.contains(target) || target === document.body || target === document.documentElement);

/**
 * Plus petit bloc dont la bande de bord contient le point (bloc imbriqué avant son conteneur). Sur une cellule de
 * tableau, seule la marge extérieure compte : le bord intérieur sert à la sélection de cellules et aux colonnes.
 */
function edgeBlock(x: number, y: number, target: HTMLElement | null): HTMLElement | undefined {
  const pad = target?.closest?.("td, th") ? 0 : INSIDE;
  let best: HTMLElement | undefined;
  let bestArea = Infinity;
  for (const block of blocks()) {
    const r = block.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const outside = x >= r.left - OUTSIDE && x <= r.right + OUTSIDE && y >= r.top - OUTSIDE && y <= r.bottom + OUTSIDE;
    const inside = x > r.left + pad && x < r.right - pad && y > r.top + pad && y < r.bottom - pad;
    const area = r.width * r.height;
    if (outside && !inside && area < bestArea) {
      best = block;
      bestArea = area;
    }
  }
  return best;
}

let hover: HTMLElement | undefined;
function setHover(block: HTMLElement | undefined): void {
  if (block === hover) return;
  hover?.classList.remove("codoc-grab-target");
  hover = block;
  hover?.classList.add("codoc-grab-target");
  document.body.classList.toggle("codoc-grab", !!block);
}

/** Le clic qui suit un cliquer-glisser (ou une saisie du bord) ne doit pas re-sélectionner autre chose. */
function swallowClick(): void {
  const stop = (e: Event) => {
    e.stopPropagation();
    e.preventDefault();
  };
  window.addEventListener("click", stop, { capture: true, once: true });
  setTimeout(() => window.removeEventListener("click", stop, { capture: true }), 0);
}

/** Zone d'insertion la plus proche du pointeur, hors des blocs déplacés. */
function dropZone(x: number, y: number, moved: HTMLElement[]): HTMLElement | undefined {
  let best: HTMLElement | undefined;
  let bestDist = Infinity;
  for (const zone of docEl.querySelectorAll<HTMLElement>(".codoc-ins")) {
    if (moved.some((b) => b.contains(zone))) continue;
    const r = zone.getBoundingClientRect();
    if (x < r.left - 20 || x > r.right + 20) continue;
    const dist = Math.abs(y - (r.top + r.bottom) / 2);
    if (dist < bestDist) {
      best = zone;
      bestDist = dist;
    }
  }
  return best;
}

function startDrag(block: HTMLElement, x0: number, y0: number): void {
  let dragging = false;
  let ranges: Range[] = [];
  let moved: HTMLElement[] = [];
  let zone: HTMLElement | undefined;
  let pointer = { x: x0, y: y0 };
  let scroll = 0;

  const target = () => {
    zone?.classList.remove("codoc-drop");
    zone = dropZone(pointer.x, pointer.y, moved);
    zone?.classList.add("codoc-drop");
  };
  // Défilement automatique près du haut et du bas de la vue.
  const autoScroll = () => {
    if (!dragging) return;
    const edge = 50;
    const dy = pointer.y < edge ? pointer.y - edge : pointer.y > innerHeight - edge ? pointer.y - (innerHeight - edge) : 0;
    if (dy) {
      scrollBy(0, dy / 3);
      target();
    }
    scroll = requestAnimationFrame(autoScroll);
  };
  const begin = () => {
    dragging = true;
    const id = block.dataset.block;
    const inSelection = id === state.selected || state.extra.includes(id ?? "");
    if (!inSelection) select(block);
    ranges = selectedRanges();
    const ids = new Set(ranges.map((r) => r.join("-")));
    moved = blocks().filter((b) => ids.has(b.dataset.block ?? ""));
    moved.forEach((b) => b.classList.add("codoc-drag-source"));
    document.body.classList.add("codoc-dragging", "codoc-grabbing");
    getSelection()?.removeAllRanges();
    scroll = requestAnimationFrame(autoScroll);
  };
  const move = (e: MouseEvent) => {
    pointer = { x: e.clientX, y: e.clientY };
    if (!dragging && Math.hypot(e.clientX - x0, e.clientY - y0) < THRESHOLD) return;
    if (!dragging) begin();
    target();
  };
  const end = (drop: boolean) => {
    document.removeEventListener("mousemove", move);
    document.removeEventListener("mouseup", up);
    document.removeEventListener("keydown", key, true);
    cancelAnimationFrame(scroll);
    document.body.classList.remove("codoc-dragging", "codoc-grabbing");
    moved.forEach((b) => b.classList.remove("codoc-drag-source"));
    zone?.classList.remove("codoc-drop");
    swallowClick();
    if (!dragging) {
      select(block);
      return;
    }
    const to = Number(zone?.dataset.line);
    if (!drop || !zone || Number.isNaN(to) || !ranges.length) return;
    if (ranges.length > 1) send({ type: "moveMany", version: state.version, ranges, to });
    else send({ type: "move", version: state.version, start: ranges[0][0], end: ranges[0][1], to });
    select(undefined);
  };
  const up = () => end(true);
  const key = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    zone?.classList.remove("codoc-drop");
    zone = undefined;
    end(false);
  };
  document.addEventListener("mousemove", move);
  document.addEventListener("mouseup", up);
  document.addEventListener("keydown", key, true);
}

/** Écouteurs globaux (appelé une fois par main.ts). */
export function initBlockDrag(): void {
  let frame = 0;
  document.addEventListener("mousemove", (e) => {
    if (e.buttons) return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const target = e.target as HTMLElement | null;
      setHover(free(target) ? edgeBlock(e.clientX, e.clientY, target) : undefined);
    });
  });
  document.addEventListener("mouseleave", () => setHover(undefined));
  // Phase de capture : avant les tableaux (sélection de cellules) et la sélection de texte.
  document.addEventListener(
    "mousedown",
    (e) => {
      if (e.button !== 0 || e.detail > 1 || e.ctrlKey || e.metaKey || e.shiftKey || !free(e.target as HTMLElement | null)) return;
      const block = edgeBlock(e.clientX, e.clientY, e.target as HTMLElement);
      if (!block || !parseRange(block.dataset.block)) return;
      e.preventDefault();
      e.stopPropagation();
      startDrag(block, e.clientX, e.clientY);
    },
    true,
  );
}
