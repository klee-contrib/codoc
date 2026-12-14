/// <reference lib="dom" />
// Hôte de l'éditeur de merge codoc dans IntelliJ (JCEF). Même page que l'extension VS Code (merge/webview.ts) ; les
// choix sont appliqués ici, dans la page, et le plugin Java n'écrit que le texte qui en résulte. Doit être évalué
// avant merge/webview.ts, qui appelle `acquireVsCodeApi()` au chargement.
//
// Java → page : `codocHost.setText(text)`, `codocHost.init({ base, css, dark, fromList })`, `codocHost.undo()`,
// `codocHost.redo()` (raccourcis de l'IDE dans la fenêtre).
// Page → Java : `codocBridge(json)` avec `{ type: "ready" | "write" | "finish" | "openSource" | "openLink" }`.
import { undoRedoKey } from "../merge/merge-history.js";
import { MergeState } from "../merge/merge-state.js";
import type { MergeViewMode } from "../merge/merge-view.js";
import type { MergeViewMessage } from "../merge/protocol.js";
import { javaBridge, provideVsCodeApi, resolveUrl, setCodocHost } from "./bridge.js";
import { applyMergeTheme } from "./theme.js";

/** Page → Java. `finish` : conflits restants, pour la confirmation (sauf depuis la liste). */
type JavaMessage =
  | { type: "ready" }
  | { type: "write"; text: string }
  | { type: "finish"; left: number }
  | { type: "openSource" }
  | { type: "openLink"; href: string };

interface MergeHost {
  setText(text: string): void;
  init(options: { base?: string; css?: string; dark?: boolean; fromList?: boolean }): void;
  undo(): void;
  redo(): void;
}

const MODE_KEY = "codoc.merge.mode";

const state = new MergeState();
let base = "";
let fromList = false;
let loaded = false;
/** Texte que la page vient de faire écrire : son retour par `setText` ne doit pas relire le fichier (choix perdus). */
let written: string | undefined;
let mode: MergeViewMode = storedMode();

function storedMode(): MergeViewMode {
  try {
    return localStorage.getItem(MODE_KEY) === "markdown" ? "markdown" : "confluence";
  } catch {
    return "confluence";
  }
}

const toJava = javaBridge<JavaMessage>();

function render(): void {
  window.postMessage(state.render({ mode, fromList, resolveImage: (src) => resolveUrl(base, src) }), "*");
}

function write(): void {
  written = state.text();
  toJava({ type: "write", text: written });
  render();
}

function onViewMessage(message: MergeViewMessage): void {
  switch (message.type) {
    case "ready":
      toJava({ type: "ready" });
      break;
    case "choose":
    case "reset":
    case "chooseAll":
    case "undo":
    case "redo":
      if (state.change(message)) write();
      break;
    case "mode":
      mode = message.mode;
      try {
        localStorage.setItem(MODE_KEY, mode);
      } catch {
        // Stockage indisponible : le mode vaut pour cet onglet seulement.
      }
      render();
      break;
    case "finish":
      toJava({ type: "finish", left: state.left() });
      break;
    case "openSource":
    case "openLink":
      toJava(message);
      break;
  }
}

/** Zone de texte de l'édition libre d'un conflit : Annuler / Rétablir y portent sur la saisie. */
const typing = () => document.activeElement instanceof HTMLTextAreaElement || document.activeElement instanceof HTMLInputElement;

let lastShortcut = 0;
/**
 * Raccourci reçu de la page (clavier) ou de l'IDE (action de la fenêtre) : selon la configuration de JCEF, les deux
 * peuvent arriver pour une même frappe, le second est ignoré. Dans une zone de texte, porte sur la saisie.
 */
function shortcut(action: "undo" | "redo", fromPage: boolean): void {
  const now = Date.now();
  if (now - lastShortcut < 150) return;
  lastShortcut = now;
  if (typing()) {
    if (!fromPage) document.execCommand(action);
  } else if (state.change({ type: action })) write();
}

window.addEventListener(
  "keydown",
  (e) => {
    const action = undoRedoKey(e);
    if (!action) return;
    if (!typing()) e.preventDefault();
    shortcut(action, true);
  },
  true,
);

setCodocHost<MergeHost>({
  undo: () => shortcut("undo", false),
  redo: () => shortcut("redo", false),
  setText(next) {
    const text = next.replace(/\r\n/g, "\n");
    // Changement venu d'ailleurs (édition du texte, sync relancé) : le fichier fait foi.
    if (loaded && written !== undefined && text === written) return;
    written = undefined;
    loaded = true;
    state.load(text);
    render();
  },
  init(options) {
    applyMergeTheme(options);
    let changed = false;
    if (options.base !== undefined && options.base !== base) {
      base = options.base;
      changed = true;
    }
    if (options.fromList !== undefined && options.fromList !== fromList) {
      fromList = options.fromList;
      changed = true;
    }
    if (changed && loaded) render();
  },
});

provideVsCodeApi(onViewMessage);
