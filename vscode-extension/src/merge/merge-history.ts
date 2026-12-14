// Annuler / Rétablir des choix de l'éditeur de merge codoc (VS Code et IntelliJ) : instantanés des conflits, car le
// texte du fichier ne garde pas un conflit résolu (le relire en ferait du texte commun). Module sans dépendance VS Code.
import type { MergeSegment } from "../../../src/services/merge/conflict-hunks.js";

const LIMIT = 200;
const clone = (segments: MergeSegment[]): MergeSegment[] => segments.map((s) => ({ ...s }));
const same = (a: MergeSegment[], b: MergeSegment[]) => JSON.stringify(a) === JSON.stringify(b);

export class MergeHistory {
  private undos: MergeSegment[][] = [];
  private redos: MergeSegment[][] = [];

  /**
   * Applique `change` aux conflits en gardant l'état d'avant pour « Annuler ».
   * Faux si rien n'a changé (rien à enregistrer ni à écrire).
   */
  apply(segments: MergeSegment[], change: () => void): boolean {
    const before = clone(segments);
    change();
    if (same(before, segments)) return false;
    this.undos.push(before);
    if (this.undos.length > LIMIT) this.undos.shift();
    this.redos = [];
    return true;
  }

  /** Conflits d'avant le dernier choix, `undefined` s'il n'y a rien à annuler. */
  undo(current: MergeSegment[]): MergeSegment[] | undefined {
    const previous = this.undos.pop();
    if (previous) this.redos.push(clone(current));
    return previous;
  }

  /** Conflits du dernier choix annulé, `undefined` s'il n'y a rien à rétablir. */
  redo(current: MergeSegment[]): MergeSegment[] | undefined {
    const next = this.redos.pop();
    if (next) this.undos.push(clone(current));
    return next;
  }

  /** Fichier changé ailleurs : l'historique ne s'applique plus. */
  clear(): void {
    this.undos = [];
    this.redos = [];
  }
}

/** Raccourci Annuler / Rétablir d'un événement clavier (Ctrl+Z, Ctrl+Y, Ctrl+Maj+Z ; Cmd sur macOS). */
export function undoRedoKey(e: { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }): "undo" | "redo" | undefined {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return undefined;
  const key = e.key.toLowerCase();
  if (key === "z") return e.shiftKey ? "redo" : "undo";
  if (key === "y" && !e.shiftKey) return "redo";
  return undefined;
}
