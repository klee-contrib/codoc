import ky from 'ky'
import {HTTP_OPTIONS, uploadTimeout} from '../utils/http-options.js'

import {ConfluenceHttp} from '../confluence-client.js'
import {wikiLink} from '../utils/confluence-url.js'

export interface AttachmentMetadata {
  id: string
  filename: string
  downloadPath: string
}

export class ConfluenceAttachmentsClient {
  constructor(private readonly http: ConfluenceHttp) {}

  /**
   * Recherche une pièce jointe par son nom.
   */
  async find(pageId: string, filename: string): Promise<AttachmentMetadata | undefined> {
    const data = await this.http.v1
      .get(`content/${pageId}/child/attachment`, {
        searchParams: {
          filename,
          expand: 'version',
        },
      })
      .json<any>()

    const hit = data.results?.[0]

    if (!hit) {
      return undefined
    }

    if (!hit._links?.download) {
      return undefined
    }

    return {
      id: String(hit.id),
      filename,
      downloadPath: hit._links.download,
    }
  }

  /**
   * Numéro de version de chaque pièce jointe de la page (nom → version), en une requête par tranche de 200 :
   * permet de ne retélécharger que les pièces jointes modifiées depuis le dernier sync.
   */
  async versions(pageId: string): Promise<Map<string, number>> {
    const versions = new Map<string, number>()
    const limit = 200
    for (let start = 0; ; start += limit) {
      const data = await this.http.v1
        .get(`content/${pageId}/child/attachment`, {searchParams: {expand: 'version', limit, start}})
        .json<{results?: Array<{title?: string; version?: {number?: number}}>; size?: number}>()
      const results = data.results ?? []
      for (const r of results) {
        if (r.title && r.version?.number !== undefined) versions.set(r.title, r.version.number)
      }
      if (results.length < limit) return versions
    }
  }

  /**
   * Télécharge directement via _links.download (API v1).
   */
  async downloadV1(downloadPath: string): Promise<ArrayBuffer> {
    return this.http.v1
      .get(wikiLink(this.http.baseUrl, downloadPath), {
        prefixUrl: '',
        headers: {
          Accept: '*/*',
        },
      })
      .arrayBuffer()
  }

  /**
   * Retourne le downloadLink signé (API v2).
   */
  async getDownloadLink(attachmentId: string): Promise<string | undefined> {
    const data = await this.http.v2.get(`attachments/${attachmentId}`).json<{
      downloadLink?: string
    }>()

    return data.downloadLink
  }

  /**
   * Télécharge un attachment via un downloadLink v2 (absolu OU relatif au wiki).
   * Le lien étant déjà pré-signé, on n'envoie pas d'en-tête d'authentification.
   */
  async downloadV2(signedUrl: string): Promise<ArrayBuffer> {
    const url = signedUrl.startsWith('http') ? signedUrl : wikiLink(this.http.baseUrl, signedUrl)
    return ky
      .get(url, {
        ...HTTP_OPTIONS,
        headers: {
          Accept: '*/*',
        },
      })
      .arrayBuffer()
  }

  /**
   * Upload ou remplace une pièce jointe (même nom → nouvelle version).
   * `PUT …/child/attachment` crée ou met à jour en un appel : `POST …/{id}/data` renvoie parfois un 500
   * « Method Not Allowed » sur Confluence Cloud. PUT étant idempotent, il est aussi rejoué en cas d'erreur réseau.
   */
  async upload(pageId: string, filename: string, blob: Blob): Promise<number | undefined> {
    const form = new FormData()
    form.append('file', blob, filename)

    const response = await this.http.v1.put(`content/${pageId}/child/attachment`, {
      body: form,
      timeout: uploadTimeout(blob.size),
      headers: {
        'X-Atlassian-Token': 'no-check',
      },
    })
    // Version de la pièce jointe après upload (référencée par la macro draw.io : paramètre `revision`).
    const data = (await response.json().catch(() => undefined)) as
      | {results?: Array<{version?: {number?: number}}>}
      | undefined
    return data?.results?.[0]?.version?.number
  }

  /**
   * Télécharge directement le texte d'un attachment.
   */
  async downloadTextV1(downloadPath: string): Promise<string> {
    return this.http.v1
      .get(wikiLink(this.http.baseUrl, downloadPath), {
        prefixUrl: '',
        headers: {
          Accept: '*/*',
        },
      })
      .text()
  }
}
