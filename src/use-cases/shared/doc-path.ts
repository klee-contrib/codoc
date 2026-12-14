// Chemins `docs:` du yaml : suffixe dossier / glob (`/**`, `/*`, `/` final).

/** Vrai si le chemin yaml désigne un dossier ou un glob. Ex. `"docs/**"` → true, `"docs/a.md"` → false */
export function isFolderPath(docPath: string): boolean {
  return /\/\*\*?$/.test(docPath) || docPath.endsWith('/')
}

/** Chemin yaml sans son suffixe dossier / glob. Ex. `"docs/**"` → `"docs"` */
export function cleanDocPath(docPath: string): string {
  return docPath.replace(/\/\*\*?$/, '').replace(/\/+$/, '')
}
