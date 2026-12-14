// Messages entre l'éditeur de merge codoc (cf. merge-editor.ts) et sa page.
import type { HunkChoice } from "../../../src/services/merge/conflict-hunks.js";
import type { MergeViewMode } from "./merge-view.js";

/**
 * Hôte → page. `drafts[index]` : texte proposé à l'édition d'un conflit (résultat actuel, sinon version locale).
 * `undoRedo` : raccourci reçu par l'hôte (VS Code) ; la page l'applique à la zone de texte en cours, sinon le renvoie.
 */
export type MergeHostMessage = { type: "render"; html: string; drafts: Record<number, string> } | { type: "undoRedo"; action: "undo" | "redo" };

/** Page → hôte. */
export type MergeViewMessage =
  | { type: "ready" }
  | { type: "choose"; index: number; choice: HunkChoice; custom?: string }
  | { type: "reset"; index: number }
  | { type: "chooseAll"; choice: "local" | "remote" }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "mode"; mode: MergeViewMode }
  | { type: "openSource" }
  | { type: "finish" }
  | { type: "openLink"; href: string };

/** Hôte → page de la liste des docs en conflit (cf. merge-list-editor.ts). */
export type MergeListHostMessage = { type: "render"; html: string };

/** Page de la liste → hôte. `index` : position de la doc dans la liste. */
export type MergeListViewMessage =
  | { type: "ready" }
  | { type: "open"; index: number }
  | { type: "chooseAll"; index: number; choice: "local" | "remote" }
  | { type: "finish" };
