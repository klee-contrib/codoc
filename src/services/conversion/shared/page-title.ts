// Titre de page ↔ H1 en tête du .md : le pull l'écrit (`# Titre Confluence`), le publish le relit comme titre
// de page et le retire du corps (sinon le titre apparaîtrait deux fois dans la page).

/** H1 ATX en tout début de fichier (lignes vides admises avant). */
const TOP_H1_RE = /^(?:[ \t]*\r?\n)*#[ \t]+(.*?)[ \t]*(?:\r?\n|$)/

/** Texte du H1 en tête du markdown, s'il existe. Ex. `extractH1("# Titre du doc\n\ntexte")` → `"Titre du doc"` */
export function extractH1(markdown: string): string | undefined {
  return markdown.match(TOP_H1_RE)?.[1]?.trim() || undefined
}

/** Markdown sans son H1 de tête (ni les lignes vides qui le suivent). Ex. `"# T\n\ntexte"` → `"texte"` */
export function stripH1(markdown: string): string {
  const m = markdown.match(TOP_H1_RE)
  return m && m[1]?.trim() ? markdown.slice(m[0].length).replace(/^(?:[ \t]*\r?\n)+/, '') : markdown
}

/** Markdown précédé du titre de la page en H1. Ex. `withH1("T", "texte")` → `"# T\n\ntexte"` */
export function withH1(title: string, markdown: string): string {
  return markdown ? `# ${title}\n\n${markdown}` : `# ${title}\n`
}
