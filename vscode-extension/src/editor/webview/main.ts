/// <reference lib="dom" />
// Script de la webview de l'éditeur visuel codoc (bundlé dans dist/webview.js). Point d'entrée : câblage seulement.
// Blocs : clic = sélection ; double-clic / Entrée = édition en place (paragraphes, titres) ou en Markdown ;
// poignée = glisser, dupliquer, supprimer ; contour du bloc = cliquer-glisser pour déplacer (block-drag) ; Alt+↑/↓ ;
// Ctrl+C / X / V sur le bloc sélectionné.
// Tableaux : clic = cellule active, Maj+clic ou glisser = plage, barre au-dessus du tableau (lignes, colonnes,
// fusion, division), double-clic = édition de la cellule. Images et vidéos : clic = largeur et mise en page.
// Toute modification part vers l'extension, qui renvoie le nouveau rendu.
// Modules : state (état, send), dom, render, block-select (bloc sélectionné), selection (poignée, clavier), rich-edit, palette-ui, tables/, media.
import type { HostMessage } from "../protocol.js";
import { current, select, updateToc } from "./block-select.js";
import { button, parseRange } from "./dom.js";
import { initPalette, openPalette } from "./palette-ui.js";
import { render } from "./render.js";
import { initBlockDrag } from "./block-drag.js";
import { initSelection } from "./selection.js";
import { send, state } from "./state.js";
import { initTables, showTableBar } from "./tables/ui.js";
import { onDrawio } from "./drawio.js";

// ─── Barre d'outils ──────────────────────────────────────────────────────────

document.getElementById("toolbar")!.append(
  button("＋ Insérer", "Insérer un bloc ou un composant après le bloc sélectionné (sinon en fin de document)", () => {
    const range = parseRange(state.selected);
    openPalette({ mode: "block", line: range ? range[1] : state.lines.length });
  }, "codoc-btn codoc-primary"),
  button("↻ Sommaire", "Actualiser le sommaire avec les titres de la page (en insère un après le bloc sélectionné s'il n'y en a pas)", updateToc),
  button("Source", "Ouvrir le Markdown à côté, sur le bloc sélectionné", () => send({ type: "openSource", line: parseRange(state.selected)?.[0] ?? 0 })),
);
// Affiché par VS Code (message defaultEditor) tant que codoc n'ouvre pas les .md par défaut ; jamais sous IntelliJ.
const defaultButton = button(
  "★ Éditeur par défaut",
  "Définir codoc comme éditeur par défaut : tous les fichiers .md s'ouvriront dans l'éditeur visuel (réglage utilisateur workbench.editorAssociations). « Source » ouvre toujours le Markdown.",
  () => send({ type: "setDefault" }),
  "codoc-btn codoc-default-btn",
);
defaultButton.hidden = true;
document.getElementById("toolbar")!.append(defaultButton);

// ─── Écouteurs globaux (ordre : palette, sélection, tableaux) ────────────────

initPalette();
initSelection();
initBlockDrag();
initTables();

window.addEventListener("message", (event: MessageEvent<HostMessage>) => {
  const message = event.data;
  // Messages de l'iframe draw.io (chaînes JSON) : traités par drawio.ts, ignorés ici.
  if (typeof message !== "object" || !message) return;
  if (message.type === "palette") state.palette = message.items;
  else if (message.type === "drawio") onDrawio(message);
  else if (message.type === "defaultEditor") defaultButton.hidden = message.on;
  else if (message.type === "render") {
    state.base = message.base ?? state.base;
    render(message.html, message.lines, message.version, message.focusLine);
  }
});

window.addEventListener("resize", () => {
  const block = current();
  if (block && !state.editing) select(block);
  if (state.active && !state.editing) showTableBar();
});

send({ type: "ready" });
