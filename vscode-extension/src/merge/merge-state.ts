// État de l'éditeur de merge codoc, commun à l'hôte VS Code (merge-editor.ts) et à l'hôte IntelliJ
// (jetbrains/merge-host.ts) : conflits du fichier, choix de la page avec Annuler / Rétablir, message de rendu.
// Module sans dépendance VS Code.
import { hunkResult, parseConflicts, serializeConflicts, type MergeSegment } from "../../../src/services/merge/conflict-hunks.js";
import { MergeHistory } from "./merge-history.js";
import { conflictStats, renderMergeView, type MergeRenderOptions } from "./merge-view.js";
import type { MergeHostMessage, MergeViewMessage } from "./protocol.js";

/** Messages de la page qui changent les choix, donc le texte du fichier. */
export type MergeChange = Extract<MergeViewMessage, { type: "choose" | "reset" | "chooseAll" | "undo" | "redo" }>;

export class MergeState {
  private segments: MergeSegment[] = [];
  private readonly history = new MergeHistory();

  /** (Re)lit le texte du fichier : l'historique ne s'applique plus. */
  load(text: string): void {
    this.segments = parseConflicts(text);
    this.history.clear();
  }

  /** Applique un choix de la page (ou Annuler / Rétablir) ; vrai si les conflits ont changé (fichier à réécrire). */
  change(message: MergeChange): boolean {
    if (message.type === "undo" || message.type === "redo") {
      const next = message.type === "undo" ? this.history.undo(this.segments) : this.history.redo(this.segments);
      if (!next) return false;
      this.segments = next;
      return true;
    }
    if (message.type === "chooseAll")
      return this.history.apply(this.segments, () => {
        for (const s of this.segments) if (s.kind === "conflict" && hunkResult(s) === undefined) s.choice = message.choice;
      });
    const s = this.segments[message.index];
    if (s?.kind !== "conflict") return false;
    return this.history.apply(this.segments, () => {
      if (message.type === "choose") {
        s.choice = message.choice;
        s.custom = message.choice === "custom" ? message.custom : undefined;
      } else {
        delete s.choice;
        delete s.custom;
      }
    });
  }

  /** Texte du fichier de merge pour les choix actuels. */
  text(): string {
    return serializeConflicts(this.segments);
  }

  /** Conflits non résolus. */
  left(): number {
    const { total, resolved } = conflictStats(this.segments);
    return total - resolved;
  }

  /** Message de rendu de la page. `drafts[index]` : résultat actuel du conflit, sinon version locale. */
  render(options: MergeRenderOptions): MergeHostMessage {
    const html = renderMergeView(this.segments, options);
    const drafts: Record<number, string> = {};
    this.segments.forEach((s, i) => {
      if (s.kind === "conflict") drafts[i] = hunkResult(s) ?? s.local;
    });
    return { type: "render", html, drafts };
  }
}
