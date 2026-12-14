import {ConfluenceConfig} from '../../../types/codoc-types.js'
import {ConfluenceHttp} from '../confluence-client.js'
import {titleVariants} from '../utils/confluence-url.js'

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

const PAGE_EXPAND = [
  'body.storage,ancestors,version,space',
  `metadata.properties.${APPEARANCE_KEYS[0]}`,
  `metadata.properties.${TITLE_EMOJI_KEYS[0]}`,
].join(',')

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

export class ConfluencePagesClient {
  /** Dernière version écrite par ce processus, par page : la relecture juste après un PUT peut être en retard. */
  private readonly written = new Map<string, number>()

  constructor(
    private readonly http: ConfluenceHttp,
    private readonly configuration: ConfluenceConfig,
  ) {}

  async exists(id: string): Promise<boolean> {
    try {
      await this.http.v1.get(`content/${id}`).json()
      return true
    } catch {
      return false
    }
  }

  async testConnection(): Promise<boolean> {
    try {
      await this.http.v1.get('content', {
        searchParams: {
          limit: 1,
        },
      })

      return true
    } catch {
      return false
    }
  }

  async fetchPage(pageId: string): Promise<ConfluencePage> {
    const data = await this.http.v1
      .get(`content/${pageId}`, {
        searchParams: {
          expand: PAGE_EXPAND,
        },
      })
      .json<any>()

    return toConfluencePage(data)
  }

  /** Contenu d'une version passée de la page (base du merge 3-way du `sync`). */
  async fetchPageVersion(pageId: string, version: number): Promise<ConfluencePage> {
    const data = await this.http.v1
      .get(`content/${pageId}`, {
        searchParams: {status: 'historical', version, expand: 'body.storage,ancestors,version'},
      })
      .json<any>()

    return toConfluencePage(data)
  }

  /** Numéro de version courant de la page. */
  async getVersionNumber(pageId: string): Promise<number> {
    return Math.max((await this.getVersion(pageId)).version.number, this.written.get(pageId) ?? 0)
  }

  /** Historique des versions (numéro + date ISO), plus récente en premier. */
  async listVersions(pageId: string): Promise<Array<{number: number; when: string}>> {
    const results: Array<{number: number; when: string}> = []
    const limit = 200
    let start = 0

    for (let page = 0; page < 100; page++) {
      const data = await this.http.v1.get(`content/${pageId}/version`, {searchParams: {start, limit}}).json<any>()

      const batch = data.results ?? []
      results.push(...batch.map((v: any) => ({number: Number(v.number), when: String(v.when)})))

      if (batch.length < limit) break
      start += limit
    }

    return results.sort((a, b) => b.number - a.number)
  }

  async fetchAncestors(pageId: string): Promise<Array<{id: string; title: string}>> {
    const data = await this.http.v1
      .get(`content/${pageId}`, {
        searchParams: {
          expand: 'ancestors',
        },
      })
      .json<any>()

    const ancestors = (data.ancestors ?? []).map((a: any) => ({
      id: String(a.id),
      title: a.title ?? String(a.id),
    }))

    return [
      ...ancestors,
      {
        id: String(data.id),
        title: data.title,
      },
    ]
  }

  /** Suit la pagination `start`/`limit` de l'API v1 - sinon les dossiers de plus de 200 pages étaient tronqués silencieusement. */
  async fetchChildren(pageId: string): Promise<Array<{id: string; title: string}>> {
    const results: Array<{id: string; title: string}> = []
    const limit = 200
    let start = 0

    for (let page = 0; page < 1000; page++) {
      const data = await this.http.v1
        .get(`content/${pageId}/child/page`, {
          searchParams: {start, limit, expand: 'version'},
        })
        .json<any>()

      const batch = data.results ?? []
      results.push(...batch.map((p: any) => ({id: String(p.id), title: p.title})))

      if (batch.length < limit) break
      start += limit
    }

    return results
  }

  /** Titre et espace de la page `pageId`, ou undefined si elle est introuvable ou inaccessible. */
  async fetchPageRef(pageId: string): Promise<{title: string; spaceKey: string} | undefined> {
    try {
      const data = await this.http.v1.get(`content/${pageId}`, {searchParams: {expand: 'space'}}).json<any>()
      return data?.title && data.space?.key ? {title: data.title, spaceKey: data.space.key} : undefined
    } catch {
      return undefined
    }
  }

  /** Page de titre `title` dans l'espace `spaceKey` (par défaut celui de la configuration). */
  async findByTitle(title: string, spaceKey: string = this.configuration.spaceKey) {
    for (const variant of titleVariants(title)) {
      const data = await this.http.v1
        .get('content', {
          searchParams: {
            title: variant,
            spaceKey,
            expand: 'version',
          },
        })
        .json<any>()

      if (data.results?.[0]) {
        return data.results[0]
      }
    }

    return undefined
  }

  private async getVersion(pageId: string): Promise<ConfluenceVersionResponse> {
    return this.http.v1
      .get(`content/${pageId}`, {
        searchParams: {
          expand: 'version',
        },
      })
      .json<ConfluenceVersionResponse>()
  }

  /** Fixe la largeur de la page (propriétés publiée et brouillon), sans réécrire celles déjà à jour. */
  async setAppearance(pageId: string, appearance: string): Promise<void> {
    await this.setProperties(pageId, APPEARANCE_KEYS, appearance)
  }

  /** Fixe l'emoji du titre (identifiant Confluence, ex. `1f7e2`), sans réécrire les propriétés déjà à jour. */
  async setTitleEmoji(pageId: string, emoji: string): Promise<void> {
    await this.setProperties(pageId, TITLE_EMOJI_KEYS, emoji)
  }

  private async setProperties(pageId: string, keys: readonly string[], value: string): Promise<void> {
    for (const key of keys) {
      const current = await this.http.v1
        .get(`content/${pageId}/property/${key}`)
        .json<{value: unknown; version: {number: number}}>()
        .catch((error: any) => {
          if (error.response?.status === 404) return undefined
          throw error
        })
      if (current?.value === value) continue
      await (current
        ? this.http.v1.put(`content/${pageId}/property/${key}`, {
            json: {key, value, version: {number: current.version.number + 1, minorEdit: true}},
          })
        : this.http.v1.post(`content/${pageId}/property`, {json: {key, value}}))
    }
  }

  async delete(pageId: string): Promise<void> {
    await this.http.v1.delete(`content/${pageId}`)
  }

  /** Ajoute des labels à une page (n'écrase ni ne retire les existants - API additive). */
  async addLabels(pageId: string, labels: string[]): Promise<void> {
    if (!labels.length) return
    await this.http.v1.post(`content/${pageId}/label`, {
      json: labels.map((name) => ({prefix: 'global', name})),
    })
  }

  async create(title: string, storageContent: string, parentId?: number) {
    const effectiveParent = parentId ?? this.configuration.defaultParentPageId

    const payload: Record<string, unknown> = {
      type: 'page',
      title,
      space: {
        key: this.configuration.spaceKey,
      },
      body: {
        storage: {
          value: storageContent,
          representation: 'storage',
        },
      },
    }

    if (effectiveParent) {
      payload.ancestors = [
        {
          id: String(effectiveParent),
        },
      ]
    }

    return this.http.v1
      .post('content', {
        json: payload,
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

  private async put(pageId: string, title: string, storageContent: string, parentId?: number) {
    const current = await this.getVersionNumber(pageId)

    const effectiveParent = parentId ?? this.configuration.defaultParentPageId

    const payload: Record<string, unknown> = {
      id: pageId,
      type: 'page',
      title,
      version: {
        number: current + 1,
      },
      body: {
        storage: {
          value: storageContent,
          representation: 'storage',
        },
      },
    }

    if (effectiveParent) {
      payload.ancestors = [
        {
          id: String(effectiveParent),
        },
      ]
    }

    return this.http.v1
      .put(`content/${pageId}`, {
        json: payload,
      })
      .json<any>()
  }

  async updateContent(pageId: string, storageContent: string) {
    const page = await this.getVersion(pageId)

    return this.update(pageId, page.title, storageContent)
  }
}

function toConfluencePage(data: any): ConfluencePage {
  const storageXml = data.body?.storage?.value ?? ''
  const parent = data.ancestors?.[data.ancestors.length - 1]
  const appearance = data.metadata?.properties?.[APPEARANCE_KEYS[0]]?.value
  const titleEmoji = data.metadata?.properties?.[TITLE_EMOJI_KEYS[0]]?.value

  return {
    id: String(data.id),
    title: data.title,
    storageXml,
    parentId: parent?.id ? parent.id : undefined,
    hasImages: /ri:attachment/i.test(storageXml) || /ri:url/i.test(storageXml),
    version: typeof data.version?.number === 'number' ? data.version.number : undefined,
    appearance: typeof appearance === 'string' ? appearance : undefined,
    ...(typeof titleEmoji === 'string' && titleEmoji ? {titleEmoji} : {}),
    ...(data.space?.key ? {spaceKey: String(data.space.key)} : {}),
  }
}
