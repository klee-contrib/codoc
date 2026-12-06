// Palette de composants (insertion de blocs ou de composants en ligne) et gestion des menus ouverts.
import type { PaletteItem } from "../protocol.js";
import { h } from "./dom.js";
import { send, state } from "./state.js";

export type PaletteTarget = { mode: "block"; line: number } | { mode: "inline"; insert: (text: string) => void; onClose?: () => void };

export function closeMenus(): void {
  state.menuEl?.remove();
  state.menuEl = undefined;
  const closed = state.menuClosed;
  state.menuClosed = undefined;
  closed?.();
}

export function openPalette(target: PaletteTarget): void {
  closeMenus();
  const search = h("input", { className: "codoc-search", placeholder: "Rechercher : panneau, tableau, statut, Jira…" });
  const list = h("div", { className: "codoc-palette-list" });
  const items = target.mode === "inline" ? state.palette.filter((i) => !i.block) : state.palette;

  const choose = (item: PaletteItem) => {
    if (target.mode === "inline") {
      state.menuClosed = undefined;
      closeMenus();
      target.insert(item.text);
      target.onClose?.();
    } else {
      closeMenus();
      send({ type: "insert", version: state.version, line: target.line, text: item.text });
    }
  };
  const fill = () => {
    const q = search.value.trim().toLowerCase();
    const found = items.filter((i) => !q || `${i.label} ${i.description} ${i.category}`.toLowerCase().includes(q));
    list.replaceChildren();
    let category = "";
    for (const item of found) {
      if (item.category !== category) list.append(h("div", { className: "codoc-palette-cat", textContent: (category = item.category) }));
      list.append(
        h(
          "button",
          { className: "codoc-palette-item", type: "button", onclick: () => choose(item) },
          h("span", { className: "codoc-palette-label", textContent: item.label + (item.block || target.mode === "inline" ? "" : " (en ligne)") }),
          h("span", { className: "codoc-palette-desc", textContent: item.description }),
        ),
      );
    }
    if (!found.length) list.append(h("div", { className: "codoc-hint", textContent: "Aucun composant." }));
  };
  search.addEventListener("input", fill);
  search.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeMenus();
    if (e.key === "Enter") list.querySelector<HTMLButtonElement>(".codoc-palette-item")?.click();
    if (e.key === "ArrowDown") list.querySelector<HTMLButtonElement>(".codoc-palette-item")?.focus();
  });
  list.addEventListener("keydown", (e) => {
    const focused = document.activeElement as HTMLElement;
    const buttons = [...list.querySelectorAll<HTMLButtonElement>(".codoc-palette-item")];
    const i = buttons.indexOf(focused as HTMLButtonElement);
    if (e.key === "ArrowDown") buttons[i + 1]?.focus();
    else if (e.key === "ArrowUp") (buttons[i - 1] ?? search).focus();
    else if (e.key === "Escape") closeMenus();
    else return;
    e.preventDefault();
  });
  fill();
  const title = target.mode === "inline" ? "Composant en ligne (au curseur)" : `Insérer à la ligne ${target.line + 1}`;
  state.menuEl = h("div", { className: "codoc-palette" }, h("div", { className: "codoc-palette-title", textContent: title }), search, list);
  if (target.mode === "inline") state.menuClosed = target.onClose;
  document.body.append(state.menuEl);
  search.focus();
}

/** Écouteurs globaux de la palette (appelé une fois par main.ts). */
export function initPalette(): void {
  document.addEventListener("mousedown", (e) => {
    if (state.menuEl && !state.menuEl.contains(e.target as Node)) closeMenus();
  });
}
