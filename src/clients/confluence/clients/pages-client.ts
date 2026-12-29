import {ConfluenceConfig} from '../../../types/codoc-types.js'
import {ConfluenceHttp} from '../confluence-client.js'
import {titleVariants} from '../utils/confluence-url.js'
import {extractCursor} from './folders-client.js'

export interface ConfluencePage {
  id: string
  title: string
  storageXml: string
  parentId?: string
  hasImages: boolean
  /** Numéro de version Confluence de la page récupérée. */
  version?: number
  /** Largeur de la page (`full-width`, `fixed-width`…), absente si jamais définie. */
  appearance?: string
  /** Emoji du titre (identifiant Confluence, ex. `1f7e2`), absent si la page n'en a pas. */
  titleEmoji?: string
  /** Clé de l'espace de la page (espace implicite de ses liens `<ri:page>` sans `ri:space-key`). */
  spaceKey?: string
}

/** Propriétés de contenu qui portent la largeur de la page (publiée et brouillon de l'éditeur). */
const APPEARANCE_KEYS = ['content-appearance-published', 'content-appearance-draft'] as const

/** Propriétés de contenu qui portent l'emoji du titre (publiée et brouillon de l'éditeur). */
const TITLE_EMOJI_KEYS = ['emoji-title-published', 'emoji-title-draft'] as const

/** Paramètres de `GET pages/{id}` : corps storage + propriétés (largeur, emoji du titre). */
const PAGE_PARAMS = {'body-format': 'storage', 'include-properties': true}

interface ConfluenceVersionResponse {
  id: string
  title: string
  version: {
    number: number
  }
}

/** Nouvelles tentatives d'un PUT refusé en 409 (version relue périmée, édition concurrente). */
const CONFLICT_RETRIES = 3
const CONFLICT_DELAY_MS = 700

/** Garde-fou de pagination (tranches de 250). */
const MAX_PAGES = 1000

/**
 * Pages Confluence via l'API v2 : les routes v1 `content` répondent 410 (retirées par Atlassian, site par site).
 * Seul l'ajout de labels, sans équivalent v2, reste en v1.
 */
export class ConfluencePagesClient {
  /** Dernière version écrite par ce processus, par page : la relecture juste après un PUT peut être en retard. */
  private readonly written = new Map<string, number>()
  private readonly spaceIds = new Map<string, Promise<string | undefined>>()
  private readonly spaceKeys = new Map<string, Promise<string | undefined>>()

  constructor(
    private readonly http: ConfluenceHttp,
    private readonly configuration: ConfluenceConfig,
  ) {}

  async exists(id: string): Promise<boolean> {
    try {
      await this.http.v2.get(`pages/${id}`).json()
      return true
    } catch {
      return false
    }
  }

  async testConnection(): Promise<boolean> {
    try {
      await this.http.v2.get('spaces', {searchParams: {limit: 1}})
      return true
    } catch {
      return false
    }
  }

  async fetchPage(pageId: string): Promise<ConfluencePage> {
    const data = await this.http.v2.get(`pages/${pageId}`, {searchParams: PAGE_PARAMS}).json<any>()
    return toConfluencePage(data, await this.spaceKey(data.spaceId))
  }

  /** Contenu d'une version passée de la page (base du merge 3-way du `sync`). */
  async fetchPageVersion(pageId: string, version: number): Promise<ConfluencePage> {
    const data = await this.http.v2
      .get(`pages/${pageId}`, {searchParams: {'body-format': 'storage', version}})
      .json<any>()
    return toConfluencePage(data)
  }

  /** Numéro de version courant de la page. */
  async getVersionNumber(pageId: string): Promise<number> {
    return Math.max((await this.getVersion(pageId)).version.number, this.written.get(pageId) ?? 0)
  }

  /** Historique des versions (numéro + date ISO), plus récente en premier. */
  async listVersions(pageId: string): Promise<Array<{number: number; when: string}>> {
    const versions = await this.paginate(`pages/${pageId}/versions`)
    return versions
      .map((v) => ({number: Number(v.number), when: String(v.createdAt)}))
      .sort((a, b) => b.number - a.number)
  }

  /** Ancêtres (racine en premier) puis la page elle-même, avec leurs titres. */
  async fetchAncestors(pageId: string): Promise<Array<{id: string; title: string}>> {
    const [page, data] = await Promise.all([
      this.http.v2.get(`pages/${pageId}`).json<any>(),
      this.http.v2.get(`pages/${pageId}/ancestors`, {searchParams: {limit: 250}}).json<any>(),
    ])
    const ancestors = await Promise.all(
      (data.results ?? []).map(async (a: any) => {
        const id = String(a.id)
        return {id, title: (await this.titleOf(id, a.type)) ?? id}
      }),
    )
    return [...ancestors, {id: String(page.id), title: page.title}]
  }

  /**
   * Pages enfants directes, toutes tranches de pagination suivies. `direct-children` (`children` est déprécié)
   * renvoie aussi les dossiers, tableaux blancs… : seules les pages sont gardées.
   */
  async fetchChildren(pageId: string): Promise<Array<{id: string; title: string}>> {
    const children = await this.paginate(`pages/${pageId}/direct-children`)
    return children.filter((c) => c.type === 'page').map((p) => ({id: String(p.id), title: p.title}))
  }

  /** Titre et espace de la page `pageId`, ou undefined si elle est introuvable ou inaccessible. */
  async fetchPageRef(pageId: string): Promise<{title: string; spaceKey: string} | undefined> {
    try {
      const data = await this.http.v2.get(`pages/${pageId}`).json<any>()
      const spaceKey = await this.spaceKey(data?.spaceId)
      return data?.title && spaceKey ? {title: data.title, spaceKey} : undefined
    } catch {
      return undefined
    }
  }

  /** Page de titre `title` dans l'espace `spaceKey` (par défaut celui de la configuration). */
  async findByTitle(title: string, spaceKey: string = this.configuration.spaceKey) {
    const spaceId = await this.spaceId(spaceKey)
    if (!spaceId) return undefined
    for (const variant of titleVariants(title)) {
      const data = await this.http.v2
        .get('pages', {searchParams: {'space-id': spaceId, title: variant, status: 'current', limit: 1}})
        .json<any>()

      if (data.results?.[0]) {
        return data.results[0]
      }
    }

    return undefined
  }

  /** Fixe la largeur de la page (propriétés publiée et brouillon), sans réécrire celles déjà à jour. */
  async setAppearance(pageId: string, appearance: string): Promise<void> {
    await this.setProperties(pageId, APPEARANCE_KEYS, appearance)
  }

  /** Fixe l'emoji du titre (identifiant Confluence, ex. `1f7e2`), sans réécrire les propriétés déjà à jour. */
  async setTitleEmoji(pageId: string, emoji: string): Promise<void> {
    await this.setProperties(pageId, TITLE_EMOJI_KEYS, emoji)
  }

  async delete(pageId: string): Promise<void> {
    await this.http.v2.delete(`pages/${pageId}`)
  }

  /** Ajoute des labels à une page (n'écrase ni ne retire les existants - API additive, sans équivalent v2). */
  async addLabels(pageId: string, labels: string[]): Promise<void> {
    if (!labels.length) return
    await this.http.v1.post(`content/${pageId}/label`, {
      json: labels.map((name) => ({prefix: 'global', name})),
    })
  }

  async create(title: string, storageContent: string, parentId?: number) {
    const effectiveParent = parentId ?? this.configuration.defaultParentPageId
    const spaceId = await this.spaceId(this.configuration.spaceKey)
    if (!spaceId) throw new Error(`Espace "${this.configuration.spaceKey}" introuvable.`)

    return this.http.v2
      .post('pages', {
        json: {
          spaceId,
          status: 'current',
          title,
          ...(effectiveParent ? {parentId: String(effectiveParent)} : {}),
          body: {representation: 'storage', value: storageContent},
        },
      })
      .json<any>()
  }

  async update(pageId: string, title: string, storageContent: string, parentId?: number) {
    for (let attempt = 0; ; attempt++) {
      try {
        const result = await this.put(pageId, title, storageContent, parentId)
        const number = Number(result?.version?.number)
        if (Number.isFinite(number)) this.written.set(pageId, number)
        return result
      } catch (error: any) {
        if (error.response?.status !== 409 || attempt >= CONFLICT_RETRIES) throw error
        await new Promise((resolve) => setTimeout(resolve, CONFLICT_DELAY_MS * (attempt + 1)))
      }
    }
  }

  async updateContent(pageId: string, storageContent: string) {
    const page = await this.getVersion(pageId)

    return this.update(pageId, page.title, storageContent)
  }

  private async put(pageId: string, title: string, storageContent: string, parentId?: number) {
    const current = await this.getVersionNumber(pageId)
    const parent = parentId ?? this.configuration.defaultParentPageId
    // Une page ne peut être son propre parent (400 en v2) : elle reste alors où elle est.
    const effectiveParent = String(parent) === pageId ? undefined : parent

    return this.http.v2
      .put(`pages/${pageId}`, {
        json: {
          id: pageId,
          status: 'current',
          title,
          ...(effectiveParent ? {parentId: String(effectiveParent)} : {}),
          body: {representation: 'storage', value: storageContent},
          version: {number: current + 1},
        },
      })
      .json<any>()
  }

  private async getVersion(pageId: string): Promise<ConfluenceVersionResponse> {
    return this.http.v2.get(`pages/${pageId}`).json<ConfluenceVersionResponse>()
  }

  private async setProperties(pageId: string, keys: readonly string[], value: string): Promise<void> {
    for (const key of keys) {
      const data = await this.http.v2.get(`pages/${pageId}/properties`, {searchParams: {key}}).json<any>()
      const current: {id: string; value: unknown; version: {number: number}} | undefined = data.results?.[0]
      if (current?.value === value) continue
      await (current
        ? this.http.v2.put(`pages/${pageId}/properties/${current.id}`, {
            json: {key, value, version: {number: current.version.number + 1, message: ''}},
          })
        : this.http.v2.post(`pages/${pageId}/properties`, {json: {key, value}}))
    }
  }

  /** Suit la pagination par curseur (`_links.next`) d'une liste v2. */
  private async paginate(path: string): Promise<any[]> {
    const results: any[] = []
    let cursor: string | undefined
    for (let page = 0; page < MAX_PAGES; page++) {
      const data = await this.http.v2
        .get(path, {searchParams: cursor ? {limit: 250, cursor} : {limit: 250}})
        .json<any>()
      results.push(...(data.results ?? []))
      cursor = extractCursor(data._links?.next)
      if (!cursor) break
    }
    return results
  }

  /** Titre d'un ancêtre (page ou dossier), undefined si illisible. */
  private async titleOf(id: string, type: string | undefined): Promise<string | undefined> {
    const route = type === 'folder' ? 'folders' : type === 'page' ? 'pages' : undefined
    if (!route) return undefined
    return this.http.v2
      .get(`${route}/${id}`)
      .json<any>()
      .then((d) => (typeof d?.title === 'string' ? d.title : undefined))
      .catch(() => undefined)
  }

  /** Identifiant v2 de l'espace `spaceKey` (mis en cache), undefined s'il est introuvable. */
  private spaceId(spaceKey: string): Promise<string | undefined> {
    let id = this.spaceIds.get(spaceKey)
    if (!id) {
      id = this.http.v2
        .get('spaces', {searchParams: {keys: spaceKey, limit: 1}})
        .json<any>()
        .then((data) => (data.results?.[0]?.id ? String(data.results[0].id) : undefined))
      this.spaceIds.set(spaceKey, id)
    }
    return id
  }

  /** Clé de l'espace d'identifiant v2 `spaceId` (mise en cache), undefined si illisible. */
  private spaceKey(spaceId: unknown): Promise<string | undefined> {
    if (spaceId === undefined || spaceId === null) return Promise.resolve(undefined)
    const id = String(spaceId)
    let key = this.spaceKeys.get(id)
    if (!key) {
      key = this.http.v2
        .get(`spaces/${id}`)
        .json<any>()
        .then((data) => (data?.key ? String(data.key) : undefined))
        .catch(() => undefined)
      this.spaceKeys.set(id, key)
    }
    return key
  }
}

function toConfluencePage(data: any, spaceKey?: string): ConfluencePage {
  const storageXml = data.body?.storage?.value ?? ''
  const properties: Array<{key?: string; value?: unknown}> = data.properties?.results ?? []
  const property = (key: string) => properties.find((p) => p.key === key)?.value
  const appearance = property(APPEARANCE_KEYS[0])
  const titleEmoji = property(TITLE_EMOJI_KEYS[0])

  return {
    id: String(data.id),
    title: data.title,
    storageXml,
    parentId: data.parentId ? String(data.parentId) : undefined,
    hasImages: /ri:attachment/i.test(storageXml) || /ri:url/i.test(storageXml),
    version: typeof data.version?.number === 'number' ? data.version.number : undefined,
    appearance: typeof appearance === 'string' ? appearance : undefined,
    ...(typeof titleEmoji === 'string' && titleEmoji ? {titleEmoji} : {}),
    ...(spaceKey ? {spaceKey} : {}),
  }
}
