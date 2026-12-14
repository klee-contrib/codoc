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

/** Pages lues pendant un sync, par `env:pageId` (undefined = page absente). Lues avant toute modification. */
export type PageCache = Map<string, ConfluencePage | undefined>

/** Lecture partagée par les pré-passes du sync : la page est récupérée une seule fois puis gardée en cache. */
export async function peekPage(
  cache: PageCache | undefined,
  client: ConfluenceClient,
  envKey: string,
  pageId: string,
): Promise<ConfluencePage | undefined> {
  const key = `${envKey}:${pageId}`
  if (cache?.has(key)) return cache.get(key)
  const page = await fetchPageOrUndefined(client, pageId)
  cache?.set(key, page)
  return page
}

/**
 * Lecture à l'application (une fois par page) : la copie en cache est retirée et n'est réutilisée que si la page n'a pas
 * changé depuis (vérif. légère du numéro de version), sinon elle est relue - une modification faite pendant la
 * résolution des conflits n'est donc pas écrasée en silence.
 */
export async function takePage(
  cache: PageCache | undefined,
  client: ConfluenceClient,
  envKey: string,
  pageId: string,
): Promise<ConfluencePage | undefined> {
  const key = `${envKey}:${pageId}`
  const cached = cache?.get(key)
  cache?.delete(key)
  if (cached?.version !== undefined) {
    try {
      if ((await client.pages.getVersionNumber(pageId)) === cached.version) return cached
    } catch (error) {
      if (isPageNotFound(error)) return undefined
      throw error
    }
  }
  return fetchPageOrUndefined(client, pageId)
}
