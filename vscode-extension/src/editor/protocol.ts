// Messages échangés entre l'éditeur visuel (extension) et sa webview. Lignes 0-based, fin exclue.

export interface PaletteItem {
  id: string;
  category: string;
  label: string;
  description: string;
  /** Markdown inséré (snippet développé). */
  text: string;
  /** Bloc (sur ses propres lignes) ou en ligne (au curseur d'un bloc en édition). */
  block: boolean;
}

/** Extension → webview. */
export type HostMessage =
  | {
      type: "render";
      html: string;
      /** Lignes du document, pour éditer un bloc ou un tableau en Markdown brut. */
      lines: string[];
      version: number;
      /** Bloc à ouvrir en édition après le rendu (ex. composant tout juste inséré). */
      focusLine?: number;
      /** URI (webview) du dossier du document, pour les images et vidéos relatives du HTML brut. */
      base?: string;
    }
  | { type: "palette"; items: PaletteItem[] };

/** Webview → extension. */
export type WebviewMessage =
  | { type: "ready" }
  | { type: "replace"; version: number; start: number; end: number; text: string; focus?: boolean }
  | { type: "insert"; version: number; line: number; text: string }
  | { type: "delete"; version: number; start: number; end: number }
  | { type: "swap"; version: number; first: [number, number]; second: [number, number] }
  | { type: "toggleTask"; version: number; line: number }
  | { type: "move"; version: number; start: number; end: number; to: number }
  | { type: "media"; version: number; start: number; end: number; src: string; width?: number; layout?: "center" | "wide" | "full-width" }
  /** Met à jour les sommaires de la page, ou en insère un à la ligne `line` s'il n'y en a pas. */
  | { type: "toc"; version: number; line: number }
  | { type: "openSource"; line: number }
  | { type: "openLink"; href: string }
  | { type: "undo" }
  | { type: "redo" };

/** Page → plugin IntelliJ (`codocBridge`, cf. CodocVisualEditor.java) : remplacement de lignes ou navigation. */
export type JavaMessage =
  | { type: "edit"; stamp: number; start: number; end: number; lines: string[] }
  | Extract<WebviewMessage, { type: "ready" | "openSource" | "openLink" | "undo" | "redo" }>;
