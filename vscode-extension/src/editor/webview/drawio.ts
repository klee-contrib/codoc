// draw.io : édition des diagrammes d'une page (PNG rendu + source `.drawio` voisine, écrits par le pull) dans
// draw.io embarqué (embed.diagrams.net, protocole JSON). L'hôte lit le `.drawio` et enregistre `.drawio` + PNG.
// Ex. image `img/Archi.png` avec `img/Archi.drawio` à côté : bouton « Modifier dans draw.io » dans la barre de l'image.
// Les sources lues sont gardées par diagrams.ts (cache unique, aussi utilisé par le visualiseur).
import { drawioPathOf, isLocalPng } from "../diagram-src.js";
import type { HostMessage } from "../protocol.js";
import { drawioSource, refreshDrawioSource, setDrawioSource } from "./diagrams.js";
import { button, docEl, h, hideFloating, mediaBar } from "./dom.js";
import { beginEdit, endEdit, send } from "./state.js";

const ORIGIN = "https://embed.diagrams.net";
const EDITOR_URL = `${ORIGIN}/?embed=1&proto=json&spin=1&saveAndExit=1&noExitBtn=0&lang=fr`;

/** Images réenregistrées : suffixe anti-cache appliqué après chaque rendu. */
const busts = new Map<string, number>();

/** Barre d'une image : bouton tout de suite si la source est connue, et relecture du `.drawio` (modifié à côté ?). */
export function offerDrawio(src: string): void {
  mediaBar.dataset.src = src;
  if (!isLocalPng(src)) return;
  showEditButton(src);
  refreshDrawioSource(src);
}

/** Message `drawio` de l'hôte : source lue (visualiseur, bouton de la barre) ou diagramme enregistré (image rafraîchie). */
export function onDrawio(message: Extract<HostMessage, { type: "drawio" }>): void {
  const { src } = message;
  if (message.saved) {
    busts.set(src, Date.now());
    applyBusts();
    refreshDrawioSource(src);
    return;
  }
  setDrawioSource(src, message.xml ?? null);
  showEditButton(src);
}

function showEditButton(src: string): void {
  if (typeof drawioSource(src) !== "string" || mediaBar.style.display === "none" || mediaBar.dataset.src !== src || mediaBar.querySelector(".codoc-drawio-btn")) return;
  // Source lue au clic (la plus récente), pas à l'affichage du bouton.
  mediaBar.append(button("✎ Modifier dans draw.io", `Ouvrir ${drawioPathOf(src)} dans draw.io (embed.diagrams.net) ; l'enregistrement met à jour le .drawio et le PNG`, () => openEditor(src, drawioSource(src) ?? ""), "codoc-btn codoc-primary codoc-drawio-btn"));
}

/** Après un rendu : les images réenregistrées sont rechargées (pas l'ancienne version en cache). */
export function applyBusts(): void {
  if (!busts.size) return;
  for (const img of docEl.querySelectorAll<HTMLImageElement>("img[data-src]")) {
    const stamp = busts.get(img.dataset.src!);
    if (stamp) img.src = `${img.src.replace(/[?#].*$/, "")}?v=${stamp}`;
  }
}

/**
 * Ouvre `xml` dans draw.io ; l'enregistrement écrit `src` (PNG) et son `.drawio`.
 * `onClose(written)` : à la fermeture, `written` si au moins un enregistrement a été envoyé à l'hôte.
 */
export function openEditor(src: string, xml: string, onClose?: (written: boolean) => void): void {
  hideFloating();
  beginEdit();
  const frame = h("iframe", { className: "codoc-drawio-frame", src: EDITOR_URL, title: "draw.io" });
  const overlay = h("div", { className: "codoc-drawio" }, frame);
  document.body.append(overlay);
  const post = (message: object) => frame.contentWindow?.postMessage(JSON.stringify(message), ORIGIN);
  let saved = xml;
  let exit = false;
  let written = false;
  const close = () => {
    window.removeEventListener("message", onMessage);
    overlay.remove();
    endEdit();
    onClose?.(written);
  };
  const onMessage = (e: MessageEvent) => {
    if (e.origin !== ORIGIN || e.source !== frame.contentWindow || typeof e.data !== "string") return;
    let message: { event?: string; xml?: string; data?: string; exit?: boolean };
    try {
      message = JSON.parse(e.data);
    } catch {
      return;
    }
    switch (message.event) {
      case "init":
        post({ action: "load", xml, autosave: 0, title: src.split("/").pop() });
        break;
      case "save":
        // Enregistrer : on demande d'abord le PNG, écrit avec le .drawio à la réponse (`export`).
        saved = message.xml ?? saved;
        exit = !!message.exit;
        post({ action: "export", format: "png", xml: saved, spinKey: "saving" });
        break;
      case "export":
        if (message.data) {
          send({ type: "drawioSave", src, xml: saved, png: message.data });
          written = true;
        }
        if (exit) close();
        else post({ action: "status", message: "Enregistré", modified: false });
        break;
      case "exit":
        close();
        break;
    }
  };
  window.addEventListener("message", onMessage);
}
