// Rendu HTML de la première page de l'éditeur de merge codoc (cf. merge-list-editor.ts) : une ligne par doc en
// conflit, comme la fenêtre « Conflicts » d'IntelliJ ; double-clic (ou Entrée) ouvre le merge trois colonnes.
// Module sans dépendance VS Code : testable, partagé avec le plugin IntelliJ (cf. jetbrains/merge-list-host.ts).
import { hunkResult, parseConflicts, serializeConflicts } from "../../../src/services/merge/conflict-hunks.js";
import type { MergeListEntry } from "../../../src/services/merge/merge-list.js";
import { conflictStats } from "./merge-view.js";

export interface MergeListRow {
  doc: string;
  title?: string;
  /** Conflits à l'ouverture (au moins ceux qui restent). */
  total: number;
  resolved: number;
  /** Fichier de merge introuvable (supprimé entre-temps). */
  missing?: boolean;
}

/** Ligne d'une doc d'après le texte actuel de son fichier de merge (`undefined` : fichier introuvable). */
export function mergeListRow(entry: Pick<MergeListEntry, "doc" | "title" | "conflicts">, text: string | undefined): MergeListRow {
  if (text === undefined) return { doc: entry.doc, title: entry.title, total: entry.conflicts, resolved: 0, missing: true };
  const { total, resolved } = conflictStats(parseConflicts(text));
  const left = total - resolved;
  const all = Math.max(entry.conflicts, left);
  return { doc: entry.doc, title: entry.title, total: all, resolved: all - left };
}

/** Docs encore en conflit (ou au fichier de merge introuvable), pour la confirmation de « Terminer ». */
export const docsLeft = (rows: MergeListRow[]) => rows.filter((r) => r.missing || r.resolved < r.total).length;

/** « Garder local / Confluence » pour les conflits non résolus d'une doc : nouveau texte, `undefined` si rien ne change. */
export function chooseAllInText(text: string, choice: "local" | "remote"): string | undefined {
  const segments = parseConflicts(text);
  let changed = false;
  for (const s of segments)
    if (s.kind === "conflict" && hunkResult(s) === undefined) {
      s.choice = choice;
      changed = true;
    }
  return changed ? serializeConflicts(segments) : undefined;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const button = (action: string, label: string, title: string, primary = false) =>
  `<button type="button" class="merge-btn${primary ? " primary" : ""}" data-action="${action}" title="${esc(title)}">${esc(label)}</button>`;

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;

function status(row: MergeListRow): string {
  if (row.missing) return `<span class="merge-badge todo">fichier absent</span>`;
  if (row.resolved >= row.total) return `<span class="merge-badge done">résolu</span>`;
  return `<span class="merge-badge todo">${plural(row.total - row.resolved, "conflit")} à résoudre</span>`;
}

/** Page complète : barre d'outils, puis le tableau des docs (`data-index` = position dans la liste). */
export function renderMergeList(rows: MergeListRow[]): string {
  const total = rows.reduce((n, r) => n + r.total, 0);
  const resolved = rows.reduce((n, r) => n + Math.min(r.resolved, r.total), 0);
  const done = rows.filter((r) => !r.missing && r.resolved >= r.total).length;
  const bar =
    `<header class="merge-bar"><div class="merge-toolbar">` +
    `<span class="merge-list-title">${plural(rows.length, "doc")} en conflit</span>` +
    `<span class="merge-count${done === rows.length ? " done" : ""}">${resolved}/${plural(total, "conflit")} résolu${total > 1 ? "s" : ""}</span>` +
    `<span class="merge-spacer"></span>` +
    button("open", "Fusionner…", "Ouvrir la doc sélectionnée : local | résultat | Confluence (double-clic)") +
    button("all-local", "Garder local", "Garder la version locale pour les conflits restants de la doc sélectionnée") +
    button("all-remote", "Garder Confluence", "Garder la version de Confluence pour les conflits restants de la doc sélectionnée") +
    button("finish", "Terminer", "Enregistrer, fermer les merges : codoc sync reprend", true) +
    `</div></header>`;

  const body = rows
    .map(
      (r, i) =>
        `<tr class="merge-list-row${r.resolved >= r.total && !r.missing ? " resolved" : ""}" data-index="${i}" tabindex="0">` +
        `<td class="merge-list-doc"><span class="merge-list-name">${esc(r.title ?? r.doc.split("/").pop()!)}</span>` +
        `<span class="merge-list-path">${esc(r.doc)}</span></td>` +
        `<td class="merge-list-num">${Math.min(r.resolved, r.total)}/${r.total}</td>` +
        `<td>${status(r)}</td></tr>`,
    )
    .join("");
  const table = rows.length
    ? `<table class="merge-list"><thead><tr><th>Doc</th><th>Conflits résolus</th><th>État</th></tr></thead><tbody>${body}</tbody></table>`
    : `<p class="merge-none">Aucune doc en conflit : « Terminer » reprend le sync.</p>`;
  return `${bar}<main class="merge-list-main">${table}<p class="merge-hint">Double-clic sur une doc (ou Entrée) : version locale à gauche, résultat au milieu, Confluence à droite.</p></main>`;
}
