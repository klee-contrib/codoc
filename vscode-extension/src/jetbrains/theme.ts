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
