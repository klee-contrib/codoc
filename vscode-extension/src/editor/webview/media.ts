// Images et vidéos : barre de largeur / mise en page et poignée de redimensionnement.
import { button, grip, h, mediaBar, parseRange, placeAbove } from "./dom.js";
import { send, state } from "./state.js";
import { offerDrawio } from "./drawio.js";

type Layout = "center" | "wide" | "full-width" | undefined;

export function showMediaBar(media: HTMLImageElement | HTMLVideoElement): void {
  const block = media.closest<HTMLElement>("[data-block]");
  const range = parseRange(block?.dataset.block);
  const src = media.dataset.src ?? media.getAttribute("src");
  if (!range || !src || state.editing) return;
  const apply = (width: number | undefined, layout: Layout) =>
    send({ type: "media", version: state.version, start: range[0], end: range[1], src, width, layout });
  const layout = (media.getAttribute("data-layout") ?? undefined) as Layout;
  const width = h("input", { className: "codoc-media-width", type: "number", min: "16", step: "10", value: media.getAttribute("width") ?? String(Math.round(media.getBoundingClientRect().width)) });
  width.addEventListener("keydown", (e) => {
    if (e.key === "Enter") apply(Number(width.value) || undefined, layout);
  });
  const layoutBtn = (label: string, value: Layout, title: string) => {
    const b = button(label, title, () => apply(Number(media.getAttribute("width")) || undefined, value), `codoc-btn${layout === value ? " codoc-primary" : ""}`);
    return b;
  };
  mediaBar.replaceChildren(
    h("span", { className: "codoc-hint", textContent: "Largeur" }),
    width,
    h("span", { className: "codoc-hint", textContent: "px" }),
    button("OK", "Appliquer la largeur", () => apply(Number(width.value) || undefined, layout)),
    layoutBtn("Centré", "center", "Mise en page Confluence : centré"),
    layoutBtn("Large", "wide", "Mise en page Confluence : large"),
    layoutBtn("Pleine largeur", "full-width", "Mise en page Confluence : pleine largeur"),
    button("Réinitialiser", "Taille et mise en page d'origine", () => apply(undefined, undefined)),
  );
  mediaBar.style.display = "flex";
  placeAbove(mediaBar, media);
  if (media instanceof HTMLImageElement) offerDrawio(src);

  // Poignée de redimensionnement (coin bas-droit)
  const rect = media.getBoundingClientRect();
  grip.style.display = "block";
  grip.style.left = `${rect.right + window.scrollX - 6}px`;
  grip.style.top = `${rect.bottom + window.scrollY - 6}px`;
  grip.onmousedown = (e) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = media.getBoundingClientRect().width;
    const onMove = (ev: MouseEvent) => {
      const w = Math.max(16, Math.round(startWidth + ev.clientX - startX));
      media.style.width = `${w}px`;
      media.style.height = "auto";
      width.value = String(w);
      const r = media.getBoundingClientRect();
      grip.style.left = `${r.right + window.scrollX - 6}px`;
      grip.style.top = `${r.bottom + window.scrollY - 6}px`;
    };
    const onUp = () => {
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
      apply(Number(width.value) || undefined, layout);
    };
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
  };
}
