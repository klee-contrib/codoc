// État partagé de la webview et canal vers l'hôte. Module « feuille » : aucun import d'exécution des autres modules.
import type { PaletteItem, WebviewMessage } from "../protocol.js";
import type { Rect } from "../table-ops.js";
import type { Pos, TableCtl } from "./tables/ctl.js";

declare function acquireVsCodeApi(): { postMessage(message: WebviewMessage): void };

// Appelé une seule fois (IntelliJ définit `acquireVsCodeApi` dans src/jetbrains/host.ts, importé avant main.ts).
const vscode = acquireVsCodeApi();

export const send = (message: WebviewMessage) => vscode.postMessage(message);

/** Objet unique : un `let` exporté ne peut pas être réassigné par les modules importeurs. */
export const state: {
  lines: string[];
  version: number;
  base: string;
  palette: PaletteItem[];
  /** `data-block` du bloc sélectionné. */
  selected: string | undefined;
  /** Autres blocs de la multi-sélection (Ctrl+clic, Maj+clic). */
  extra: string[];
  /** Bloc d'où part une sélection par Maj+clic / Maj+flèches. */
  anchor: string | undefined;
  /** Ne s'écrit que via `beginEdit()` / `endEdit()`. */
  editing: boolean;
  /** Après le rendu : cellule à ouvrir en édition, ou cellule à resélectionner. */
  pendingCell: { table: number; row: number; col: number; edit: boolean } | undefined;
  /** Sélection de cellules courante d'un tableau. */
  active: { ctl: TableCtl; anchor: Pos; focus: Pos; rect: Rect } | undefined;
  /** Menu ouvert (palette ou menu contextuel de tableau) et son rappel de fermeture. */
  menuEl: HTMLElement | undefined;
  menuClosed: (() => void) | undefined;
} = {
  lines: [],
  version: 0,
  base: "",
  palette: [],
  selected: undefined,
  extra: [],
  anchor: undefined,
  editing: false,
  pendingCell: undefined,
  active: undefined,
  menuEl: undefined,
  menuClosed: undefined,
};

/** Une édition en place commence : le rendu de l'hôte et les raccourcis de bloc sont suspendus. */
export function beginEdit(): void {
  state.editing = true;
}

/** Fin d'édition (annulation, ou rendu renvoyé par l'hôte). */
export function endEdit(): void {
  state.editing = false;
}
