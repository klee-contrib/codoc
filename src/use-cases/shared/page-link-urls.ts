import {ConfluenceClient} from '../../clients/confluence/confluence-client.js'
import {pageUrl} from '../../clients/confluence/utils/confluence-url.js'
import {displayUrl, pageLinksToUrls, PageResolver, urlsToPageLinks} from '../../services/conversion/shared/page-link-url.js'

/** Pull : liens de page du storage XML → URL (`/spaces/KEY/pages/ID`, ou `/display/KEY/Titre` si la page est introuvable). */
export function pageLinksToUrlsVia(client: ConfluenceClient, xml: string, pageSpaceKey?: string): Promise<string> {
  const {baseUrl, spaceKey: defaultSpace} = client.configuration
  return pageLinksToUrls(xml, pageSpaceKey ?? defaultSpace, async ({title, spaceKey}) => {
    const found = await client.pages.findByTitle(title, spaceKey).catch(() => undefined)
    return found?.id ? pageUrl(baseUrl, spaceKey, String(found.id)) : displayUrl(baseUrl, spaceKey, title)
  })
}

// Résolutions mises en cache par client (un même lien revient sur plusieurs pages d'un publish).
const resolvers = new WeakMap<ConfluenceClient, PageResolver>()

function resolverFor(client: ConfluenceClient): PageResolver {
  let resolver = resolvers.get(client)
  if (!resolver) {
    const cache = new Map<string, ReturnType<PageResolver>>()
    resolver = (target) => {
      const key = 'pageId' in target ? target.pageId : `${target.spaceKey}\n${target.title}`
      if (!cache.has(key)) {
        cache.set(
          key,
          'pageId' in target
            ? Promise.resolve().then(() => client.pages.fetchPageRef(target.pageId))
            : client.pages
                .findByTitle(target.title, target.spaceKey)
                .then((p) => (p?.title ? {title: String(p.title), spaceKey: target.spaceKey} : undefined))
                .catch(() => undefined),
        )
      }
      return cache.get(key)!
    }
    resolvers.set(client, resolver)
  }
  return resolver
}

/** Publish : URL du même site Atlassian vers une page accessible → lien de page Confluence (avec aperçu). */
export function urlsToPageLinksVia(client: ConfluenceClient, xml: string): Promise<string> {
  return urlsToPageLinks(xml, client.configuration.baseUrl, resolverFor(client))
}
