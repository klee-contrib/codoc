// Helpers DOM et éléments flottants partagés. Module « feuille » : n'importe aucun autre module de la webview.
import MarkdownIt from "markdown-it";

export const docEl = document.getElementById("doc")!;
export const inlineMd = new MarkdownIt({ html: true });

export type Range = [number, number];
export const parseRange = (value: string | null | undefined): Range | undefined => {
  const m = value?.match(/^(\d+)-(\d+)$/);
  return m ? [Number(m[1]), Number(m[2])] : undefined;
};

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { className?: string } = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  Object.assign(el, props);
  el.append(...children);
  return el;
}

export const button = (label: string, title: string, onClick: (e: MouseEvent) => void, className = "codoc-btn") =>
  h("button", { className, title, type: "button", textContent: label, onclick: (e: MouseEvent) => (e.stopPropagation(), onClick(e)) });

export const blocks = () => [...docEl.querySelectorAll<HTMLElement>("[data-block]")];

/** Place un élément flottant (`position: absolute`) au-dessus de `target`, aligné à gauche ou à droite. */
export function placeAbove(el: HTMLElement, target: Element, align: "left" | "right" = "left"): void {
  const rect = target.getBoundingClientRect();
  el.style.top = `${Math.max(window.scrollY + 40, rect.top + window.scrollY - el.offsetHeight - 4)}px`;
  const left = align === "left" ? rect.left : rect.right - el.offsetWidth;
  el.style.left = `${Math.max(4, Math.min(left, window.innerWidth - el.offsetWidth - 4)) + window.scrollX}px`;
}

// ─── Éléments flottants (créés ici, dans cet ordre ; remplis par les autres modules) ───

/** Poignée du bloc sélectionné (boutons ajoutés par selection.ts). */
export const handle = h("div", { className: "codoc-handle" });
document.body.append(handle);
/** Barre de mise en forme de l'édition en place. */
export const formatBar = h("div", { className: "codoc-format" });
document.body.append(formatBar);
export const tableBar = h("div", { className: "codoc-table-bar" });
document.body.append(tableBar);
export const mediaBar = h("div", { className: "codoc-media-bar" });
document.body.append(mediaBar);
export const grip = h("div", { className: "codoc-media-grip", title: "Glisser pour redimensionner" });
document.body.append(grip);
/** Barre d'un diagramme mermaid (nœud cliqué : texte, forme, couleurs ; conversion draw.io), remplie par mermaid-edit.ts. */
export const mermaidBar = h("div", { className: "codoc-media-bar codoc-mermaid-bar" });
document.body.append(mermaidBar);

export function hideFloating(): void {
  handle.style.display = "none";
  mermaidBar.style.display = "none";
  mediaBar.style.display = "none";
  grip.style.display = "none";
  tableBar.style.display = "none";
  formatBar.style.display = "none";
}
