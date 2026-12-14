// Moteur de l'éditeur visuel, sans dépendance à l'éditeur hôte (VS Code, IntelliJ) : rendu Markdown → HTML annoté
// et calcul des modifications de lignes demandées par la webview. Tourne côté extension (VS Code) ou dans la page
// elle-même (IntelliJ, cf. jetbrains-host.ts).
import MarkdownIt from "markdown-it";

import { findTocBlocks, refreshToc, tocMarker } from "../../../src/services/conversion/shared/toc.js";
import { codocMarkdownIt } from "../preview/codoc-markdown-it.js";
import { deleteBlock, deleteBlocks, diffLines, insertBlock, type LineEdit, moveBlock, moveBlocks, replaceBlock, setMediaSize, swapBlocks, toggleTask } from "./line-edits.js";
import { paletteItems } from "./palette.js";
import type { HostMessage, PaletteItem, WebviewMessage } from "./protocol.js";
import { type SourceMapEnv, sourceMap } from "./source-map.js";

const md = new MarkdownIt({ html: true, linkify: true }).use(codocMarkdownIt).use(sourceMap);

/** Rendu du document ; `resolveImage` traduit les chemins relatifs d'images et vidéos en URL chargeables. */
export function renderDocument(text: string, resolveImage?: SourceMapEnv["codocResolveImage"]): string {
  try {
    return md.render(text, { codocResolveImage: resolveImage } satisfies SourceMapEnv);
  } catch (e) {
    return `<div class="codoc-error">Rendu impossible : ${md.utils.escapeHtml(String(e))}</div>`;
  }
}

/** Palette avec aperçus, rendue une fois par jeu de snippets (ils changent avec la date du jour) pour tous les éditeurs. */
let palette: { key: string; items: PaletteItem[] } | undefined;
function renderedPalette(): PaletteItem[] {
  const items = paletteItems();
  const key = items.map((item) => item.text).join("\0");
  if (palette?.key !== key) palette = { key, items: items.map((item) => ({ ...item, html: renderDocument(item.text) })) };
  return palette.items;
}

const apply = (lines: readonly string[], edit: LineEdit): string[] => [...lines.slice(0, edit.start), ...edit.lines, ...lines.slice(edit.end)];

/** Remplit les sommaires si l'édition en touche un (composant « Sommaire » inséré, collé, modifié). */
function withToc(lines: readonly string[], edit: LineEdit | undefined): LineEdit | undefined {
  if (!edit || !edit.lines.some((l) => /<!--\s*toc\b/.test(l))) return edit;
  const after = apply(lines, edit);
  const refreshed = refreshToc(after.join("\n")).split("\n");
  // Le sommaire se remplit tout seul : inutile de l'ouvrir en Markdown brut.
  return diffLines(lines, refreshed);
}

/**
 * Sommaire : met à jour ceux de la page ou, s'il n'y en a pas, en insère un à la ligne `at` (après le titre de
 * tête si `at` le précède). `undefined` si rien ne change.
 */
export function updateToc(lines: readonly string[], at: number): LineEdit | undefined {
  let text = lines.join("\n");
  if (!findTocBlocks(text).length) {
    const first = lines.findIndex((l) => l.trim() !== "");
    const line = first >= 0 && at <= first && /^#\s/.test(lines[first]) ? first + 1 : at;
    text = apply(lines, insertBlock(lines, line, `${tocMarker([["maxLevel", "3"]])}\n<!-- /toc -->`)).join("\n");
  }
  const refreshed = refreshToc(text).split("\n");
  const edit = diffLines(lines, refreshed);
  return edit.start === edit.end && !edit.lines.length ? undefined : edit;
}

export type EditMessage = Extract<WebviewMessage, { type: "replace" | "insert" | "delete" | "swap" | "toggleTask" | "move" | "deleteMany" | "moveMany" | "media" | "toc" }>;

export const isEditMessage = (m: WebviewMessage): m is EditMessage =>
  ["replace", "insert", "delete", "swap", "toggleTask", "move", "deleteMany", "moveMany", "media", "toc"].includes(m.type);

/** Source d'image ou de vidéo hors document (URL absolue, `//hôte`, ancre) : laissée telle quelle. */
export const isExternalSrc = (src: string): boolean => /^[a-z][\w+.-]*:|^\/\/|^#/i.test(src);

/** Ce que l'éditeur hôte (VS Code, page IntelliJ) fournit à une `EditorSession`. */
export interface EditorHost {
  /** Texte courant du document. */
  text(): string;
  /** Version courante : une action calculée sur une autre version est refusée. */
  version(): number;
  /** URL (webview) du dossier du document, pour les médias relatifs du HTML brut. */
  base(): string | undefined;
  /** URL chargeable d'un chemin relatif au document (`undefined` : laissé tel quel). */
  resolveRelative(src: string): string | undefined;
  post(message: HostMessage): void;
  /** Appelé quand une action arrive sur une version périmée du document. */
  onStale?(): void;
}

/** État d'un éditeur visuel ouvert, commun aux hôtes : rendu, bloc à rouvrir en édition, calcul des modifications. */
export class EditorSession {
  private focusLine: number | undefined;

  constructor(private readonly host: EditorHost) {}

  lines(): string[] {
    return this.host.text().split(/\r?\n/);
  }

  /** Une modification attend-elle son rendu pour rouvrir un bloc en édition ? */
  get focusPending(): boolean {
    return this.focusLine !== undefined;
  }

  render(): void {
    const html = renderDocument(this.host.text(), (src) => (isExternalSrc(src) ? undefined : this.host.resolveRelative(src)));
    this.host.post({ type: "render", html, lines: this.lines(), version: this.host.version(), focusLine: this.focusLine, base: this.host.base() });
    this.focusLine = undefined;
  }

  ready(): void {
    this.host.post({ type: "palette", items: renderedPalette() });
  }

  /**
   * Modification de lignes à appliquer pour une action de la webview. `undefined` si rien à appliquer (version
   * périmée, action sans effet) : la session a déjà renvoyé un rendu, que la webview attend pour quitter l'édition.
   */
  edit(message: EditMessage): LineEdit | undefined {
    if (message.version !== this.host.version()) {
      this.host.onStale?.();
      this.render();
      return undefined;
    }
    const edit = computeEdit(this.lines(), message);
    if (!edit) {
      this.render();
      return undefined;
    }
    this.focusLine = edit.focusLine;
    return edit;
  }

  /** L'hôte n'a pas pu appliquer la modification : rendu de l'état inchangé. */
  rejected(): void {
    this.focusLine = undefined;
    this.render();
  }
}

/** Modification de lignes correspondant à une action de la webview (`undefined` : rien à faire). */
export function computeEdit(lines: readonly string[], m: EditMessage): LineEdit | undefined {
  switch (m.type) {
    case "replace": {
      const edit = replaceBlock(lines, m.start, m.end, m.text);
      if (!m.focus) edit.focusLine = undefined;
      return withToc(lines, edit);
    }
    case "insert":
      return withToc(lines, insertBlock(lines, m.line, m.text));
    case "delete":
      return deleteBlock(lines, m.start, m.end);
    case "swap":
      return swapBlocks(lines, m.first, m.second);
    case "toggleTask":
      return toggleTask(lines, m.line);
    case "move":
      return moveBlock(lines, m.start, m.end, m.to);
    case "deleteMany":
      return deleteBlocks(lines, m.ranges);
    case "moveMany":
      return moveBlocks(lines, m.ranges, m.to);
    case "media":
      return setMediaSize(lines, m.start, m.end, m.src, m.width, m.layout);
    case "toc":
      return updateToc(lines, m.line);
  }
}
