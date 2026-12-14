/// <reference lib="dom" />
// Thème de l'IDE (variables CSS --vscode-* calculées par le plugin Java) injecté en tête de page.
export function applyThemeCss(css: string): void {
  let style = document.getElementById("codoc-theme");
  if (!style) {
    style = document.createElement("style");
    style.id = "codoc-theme";
    document.head.prepend(style);
  }
  style.textContent = css;
}

/**
 * Options de thème de `codocHost.init` des pages de merge : variables CSS de l'IDE et, en thème sombre, couleurs de
 * l'IDE (sinon palette sombre fixe de codoc-merge.css).
 */
export function applyMergeTheme(options: { css?: string; dark?: boolean }): void {
  if (options.css !== undefined) applyThemeCss(options.css);
  if (options.dark !== undefined) document.body.classList.toggle("vscode-dark", options.dark);
}
