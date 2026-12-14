import {ConfluenceClient} from '../../clients/confluence/confluence-client.js'

/**
 * Titre comparable : Unicode normalisé (espace insécable → espace), apostrophes unifiées, espaces fusionnés,
 * casse ignorée, préfixe retiré s'il est en tête.
 * Ex. `normalizeTitle("[X]Mon  titre", "[X] ")` → `"mon titre"`
 */
export function normalizeTitle(title: string, prefix = ''): string {
  const norm = (s: string) =>
    s.normalize('NFKC').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase()
  const t = norm(title)
  const p = norm(prefix)
  return p && t.startsWith(p) ? t.slice(p.length).trim() : t
}

// Pages enfants directes de `parentId`, qu'il soit une page ou un dossier ; [] si introuvable.
async function childPages(client: ConfluenceClient, parentId: string): Promise<Array<{id: string; title: string}>> {
  const pages = await client.pages.fetchChildren(parentId).catch(() => [])
  if (pages.length) return pages
  const children = await client.folders.children(parentId).catch(() => [])
  return children.filter((c) => c.type === 'page')
}

/**
 * Page sous `parentId` dont le titre ne diffère de `title` que par le préfixe, les espaces, la casse ou
 * les apostrophes (ex. `[X]Titre` publié alors que la page s'appelle `[X] Titre`). Titre exact préféré.
 */
export async function findLookalikePage(
  client: ConfluenceClient,
  title: string,
  parentId: string,
  prefix = '',
): Promise<{id: string; title: string} | undefined> {
  const pages = await childPages(client, parentId)
  const exact = pages.find((p) => p.title === title)
  if (exact) return exact
  const wanted = normalizeTitle(title, prefix)
  return pages.find((p) => normalizeTitle(p.title, prefix) === wanted)
}
