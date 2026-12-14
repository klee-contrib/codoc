// Rendu HTML de l'éditeur de merge codoc (cf. merge-editor.ts), structuré comme l'outil de merge d'IntelliJ :
// version locale à gauche, résultat au milieu, Confluence à droite, en source Markdown (lignes différentes surlignées)
// ou rendu comme dans Confluence. Module sans dépendance VS Code : testable et réutilisable par le plugin IntelliJ.
import MarkdownIt from "markdown-it";

import { hunkResult, type MergeSegment } from "../../../src/services/merge/conflict-hunks.js";
import { codocMarkdownIt } from "../preview/codoc-markdown-it.js";

export type MergeViewMode = "markdown" | "confluence";
type Conflict = Extract<MergeSegment, { kind: "conflict" }>;

export interface MergeRenderOptions {
  mode: MergeViewMode;
  /** Traduit un chemin relatif d'image en URL chargeable par la page. */
  resolveImage?: (src: string) => string | undefined;
  /** Ouvert depuis la liste des docs en conflit : « Terminer » y revient au lieu de rendre la main au sync. */
  fromList?: boolean;
}

const md = new MarkdownIt({ html: true, linkify: true }).use(codocMarkdownIt);
const esc = md.utils.escapeHtml;
const isExternal = (src: string) => /^[a-z][\w+.-]*:|^\/\/|^#/i.test(src);

const defaultImage = md.renderer.rules.image!;
md.renderer.rules.image = (tokens, idx, options, env: MergeRenderOptions, self) => {
  const src = tokens[idx].attrGet("src");
  const resolved = src && !isExternal(src) ? env.resolveImage?.(src) : undefined;
  if (resolved) tokens[idx].attrSet("src", resolved);
  return defaultImage(tokens, idx, options, env, self);
};

const FENCE_RE = /^ {0,3}(`{3,}|~{3,})/;
const TABLE_SEP_RE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

/**
 * Contexte Markdown à ajouter autour d'un fragment pour le rendre seul comme dans le document : bloc de code ouvert,
 * tableau HTML ouvert, ou lignes d'un tableau Markdown (en-tête et séparateur repris).
 * Ex. `before` = "```js\nconst a = 1\n" → `{ prefix: "```js\n", suffix: "\n```\n" }`
 */
export function fragmentContext(before: string, fragment: string): { prefix: string; suffix: string } {
  const lines = before.replace(/\r\n/g, "\n").split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  let fence: { line: string; marker: string } | undefined;
  for (const line of lines) {
    const m = FENCE_RE.exec(line);
    if (!m) continue;
    if (!fence) fence = { line, marker: m[1] };
    else if (m[1][0] === fence.marker[0] && m[1].length >= fence.marker.length && line.trim() === m[1]) fence = undefined;
  }
  if (fence) return { prefix: `${fence.line}\n`, suffix: `\n${fence.marker}\n` };

  const opens = [...before.matchAll(/<table\b[^>]*>/gi)];
  const closes = before.match(/<\/table>/gi)?.length ?? 0;
  if (opens.length > closes) return { prefix: `${opens[opens.length - 1][0]}\n`, suffix: "\n</table>\n" };

  // Lignes d'un tableau Markdown : le bloc qui précède (sans ligne vide) en est le début.
  const first = fragment.replace(/\r\n/g, "\n").split("\n").find((l) => l.trim() !== "") ?? "";
  if (!first.trimStart().startsWith("|")) return { prefix: "", suffix: "" };
  let start = lines.length;
  while (start > 0 && lines[start - 1].trim() !== "") start--;
  const block = lines.slice(start);
  if (block.length >= 2 && block.every((l) => l.trimStart().startsWith("|")) && TABLE_SEP_RE.test(block[1])) {
    return { prefix: `${block[0]}\n${block[1]}\n`, suffix: "" };
  }
  return { prefix: "", suffix: "" };
}

/** Lignes communes (indices dans `a` et `b`) d'une plus longue sous-suite commune ; vide si trop grand à calculer. */
export function commonLines(a: string[], b: string[]): { a: Set<number>; b: Set<number> } {
  const res = { a: new Set<number>(), b: new Set<number>() };
  if (a.length * b.length > 4_000_000) return res;
  const dp = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (a[i] === b[j]) {
      res.a.add(i++);
      res.b.add(j++);
    } else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  return res;
}

const splitLines = (text: string) => {
  const lines = text.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
};

function sourceLines(lines: string[], same?: Set<number>, changedClass = ""): string {
  if (!lines.length) return `<div class="merge-empty">(vide)</div>`;
  const body = lines.map((l, i) => `<div class="merge-line${same && !same.has(i) ? ` ${changedClass}` : ""}">${esc(l) || " "}</div>`).join("");
  return `<pre class="merge-source">${body}</pre>`;
}

function rendered(fragment: string, before: string, options: MergeRenderOptions): string {
  if (!fragment.trim()) return `<div class="merge-empty">(vide)</div>`;
  const { prefix, suffix } = fragmentContext(before, fragment);
  return `<div class="markdown-body merge-rendered">${md.render(prefix + fragment + suffix, options)}</div>`;
}

const COLLAPSE_AFTER = 12;
const KEEP = 3;

/** Ligne de la grille : même contenu dans les trois colonnes (local, résultat, Confluence). */
const commonRow = (content: string) =>
  `<div class="merge-row common"><div class="merge-cell local">${content}</div><div class="merge-cell result">${content}</div><div class="merge-cell remote">${content}</div></div>`;

const fold = (count: number, rows: string) => `<details class="merge-fold"><summary>${count} lignes inchangées</summary>${rows}</details>`;

function renderCommon(text: string, before: string, options: MergeRenderOptions): string {
  const lines = splitLines(text);
  if (options.mode === "confluence") {
    const row = commonRow(rendered(text, before, options));
    return lines.length <= COLLAPSE_AFTER ? row : fold(lines.length, row);
  }
  if (lines.length <= COLLAPSE_AFTER) return commonRow(sourceLines(lines));
  const middle = lines.slice(KEEP, -KEEP);
  return (
    commonRow(sourceLines(lines.slice(0, KEEP))) +
    fold(middle.length, commonRow(sourceLines(middle))) +
    commonRow(sourceLines(lines.slice(-KEEP)))
  );
}

const CHOICE_LABEL: Record<NonNullable<Conflict["choice"]>, string> = {
  local: "local gardé",
  remote: "Confluence gardé",
  both: "les deux gardés",
  custom: "texte modifié",
};

const button = (action: string, label: string, title: string, primary = false) =>
  `<button type="button" class="merge-btn${primary ? " primary" : ""}" data-action="${action}" title="${esc(title)}">${esc(label)}</button>`;

const arrow = (action: "local" | "remote", label: string, title: string, active: boolean) =>
  `<button type="button" class="merge-arrow${active ? " active" : ""}" data-action="${action}" title="${esc(title)}">${label}</button>`;

/**
 * Conflit sur une ligne de la grille, comme l'outil de merge d'IntelliJ : version locale à gauche (» l'applique),
 * Confluence à droite (« l'applique), résultat au milieu (version commune tant que le conflit n'est pas résolu).
 */
function renderConflict(s: Conflict, index: number, number: number, total: number, before: string, options: MergeRenderOptions): string {
  const result = hunkResult(s);
  const show = (text: string) => (options.mode === "markdown" ? sourceLines(splitLines(text)) : rendered(text, before, options));
  let local: string;
  let remote: string;
  if (options.mode === "markdown") {
    const [a, b] = [splitLines(s.local), splitLines(s.remote)];
    const same = commonLines(a, b);
    local = sourceLines(a, same.a, "removed");
    remote = sourceLines(b, same.b, "added");
  } else {
    local = rendered(s.local, before, options);
    remote = rendered(s.remote, before, options);
  }
  const taken = (side: "local" | "remote") => s.choice === side || s.choice === "both";

  const localCell =
    `<div class="merge-cell local${taken("local") ? " taken" : ""}"><div class="merge-cell-head"><span class="merge-cell-label">Local</span>` +
    `${arrow("local", "»", "Appliquer la version locale au résultat", s.choice === "local")}</div>${local}</div>`;
  const remoteCell =
    `<div class="merge-cell remote${taken("remote") ? " taken" : ""}"><div class="merge-cell-head">` +
    `${arrow("remote", "«", "Appliquer la version de Confluence au résultat", s.choice === "remote")}<span class="merge-cell-label">Confluence</span></div>${remote}</div>`;

  let center: string;
  if (result !== undefined) center = show(result);
  else if (s.base !== undefined)
    center = `<div class="merge-base-label">Version commune (dernier sync)</div><div class="merge-base">${show(s.base)}</div>`;
  else center = `<div class="merge-empty">» garde le local, « garde Confluence</div>`;
  const resultCell =
    `<div class="merge-cell result"><div class="merge-cell-head"><span class="merge-conflict-title">Conflit ${number}/${total}</span>` +
    (result === undefined ? `<span class="merge-badge todo">à résoudre</span>` : `<span class="merge-badge done">${CHOICE_LABEL[s.choice!]}</span>`) +
    `<span class="merge-actions">` +
    (s.choice === "both" ? "" : button("both", "Les deux", "Garder la version locale puis celle de Confluence")) +
    button("edit", "Éditer…", "Saisir le texte du résultat") +
    (result === undefined ? "" : button("reset", "Annuler", "Revenir au conflit")) +
    `</span></div>${center}</div>`;

  return `<div class="merge-row merge-conflict${result === undefined ? "" : " resolved"}" id="conflict-${number}" data-index="${index}">${localCell}${resultCell}${remoteCell}</div>`;
}

/** Nombre de conflits et de conflits résolus. */
export function conflictStats(segments: MergeSegment[]): { total: number; resolved: number } {
  const conflicts = segments.filter((s): s is Conflict => s.kind === "conflict");
  return { total: conflicts.length, resolved: conflicts.filter((s) => hunkResult(s) !== undefined).length };
}

/** Page complète : barre d'outils et titres des colonnes, puis le document sur trois colonnes (local, résultat, Confluence). */
export function renderMergeView(segments: MergeSegment[], options: MergeRenderOptions): string {
  const { total, resolved } = conflictStats(segments);
  const toggle = (mode: MergeViewMode, label: string) =>
    `<button type="button" class="merge-mode${options.mode === mode ? " active" : ""}" data-action="mode" data-mode="${mode}">${label}</button>`;
  const plural = total > 1 ? "s" : "";
  const bar =
    `<header class="merge-bar"><div class="merge-toolbar"><span class="merge-modes">${toggle("confluence", "Rendu Confluence")}${toggle("markdown", "Markdown")}</span>` +
    `<span class="merge-count${total === resolved ? " done" : ""}">${resolved}/${total} conflit${plural} résolu${plural}</span>` +
    (total > resolved ? button("next", "Suivant", "Aller au prochain conflit à résoudre") : "") +
    `<span class="merge-spacer"></span>` +
    (total > resolved
      ? button("all-local", "Tout local", "Garder la version locale pour les conflits restants") +
        button("all-remote", "Tout Confluence", "Garder la version de Confluence pour les conflits restants")
      : "") +
    button("source", "Texte", "Ouvrir le fichier de merge en texte") +
    (options.fromList
      ? button("finish", "Retour à la liste", "Enregistrer et revenir à la liste des docs en conflit", true)
      : button("finish", "Terminer", "Enregistrer et fermer : codoc sync reprend", true)) +
    `</div><div class="merge-columns"><div class="local">Local (votre .md)</div><div class="result">Résultat</div><div class="remote">Confluence</div></div></header>`;

  const parts: string[] = [];
  let before = "";
  let number = 0;
  segments.forEach((s, index) => {
    if (s.kind === "common") {
      parts.push(renderCommon(s.text, before, options));
      before += s.text;
    } else {
      parts.push(renderConflict(s, index, ++number, total, before, options));
      before += hunkResult(s) ?? s.local;
    }
  });
  if (!total)
    parts.unshift(`<p class="merge-none">Aucun conflit dans ce fichier : « ${options.fromList ? "Retour à la liste" : "Terminer"} » ${options.fromList ? "y revient" : "reprend le sync"}.</p>`);
  return `${bar}<main class="merge-doc">${parts.join("")}</main>`;
}
