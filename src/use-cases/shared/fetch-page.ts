import {ConfluencePage} from '../../clients/confluence/clients/pages-client.js'
import {ConfluenceClient} from '../../clients/confluence/confluence-client.js'

/** Vrai si l'erreur est une réponse HTTP « page absente » (404, ou 410 pour une page purgée). */
export function isPageNotFound(error: unknown): boolean {
  const status = (error as {response?: {status?: number}})?.response?.status
  return status === 404 || status === 410
}

/**
 * Récupère une page sur un environnement, ou undefined si elle n'existe pas (404). Toute autre erreur (droits,
 * réseau, 5xx…) est propagée : ne pas la confondre avec une suppression, que le `sync` répercuterait.
 */
export async function fetchPageOrUndefined(client: ConfluenceClient, pageId: string): Promise<ConfluencePage | undefined> {
  try {
    return await client.pages.fetchPage(pageId)
  } catch (error) {
    if (isPageNotFound(error)) return undefined
    throw error
  }
}
