import { ConfluenceAttachmentsClient } from './clients/attachments-client.js'
import { ConfluenceFoldersClient } from './clients/folders-client.js'
import { ConfluencePagesClient } from './clients/pages-client.js'
import { ConfluenceUsersClient } from './clients/users-client.js'
import { ConfluenceConfig } from '../../types/codoc-types.js'
import ky, { HTTPError, KyInstance } from 'ky'
import { HTTP_OPTIONS } from './utils/http-options.js'
import { wikiBase } from './utils/confluence-url.js'

export type ConfluenceClient = ReturnType<typeof createConfluenceClient>

export function createConfluenceClient(
  configuration: ConfluenceConfig
) {
  const http = createConfluenceHttp(configuration)

  const attachments = new ConfluenceAttachmentsClient(http)
  const pages = new ConfluencePagesClient(http, configuration)
  const folders = new ConfluenceFoldersClient(http)
  const users = new ConfluenceUsersClient(http)

  return {
    pages,
    folders,
    attachments,
    users,
    configuration,
    foldersV2Unavailable: false
  }
}

export interface ConfluenceHttp {
  readonly baseUrl: string

  readonly v1: KyInstance

  readonly v2: KyInstance
}

function basicAuth(username: string, apiToken: string): string {
  return `Basic ${Buffer.from(`${username}:${apiToken}`).toString('base64')}`
}

/** Ajoute au message d'une erreur HTTP la raison donnée par Confluence (corps cloné : reste lisible par l'appelant). */
async function withConfluenceReason(error: HTTPError): Promise<HTTPError> {
  const text = await error.response.clone().text().catch(() => '')
  let reason = text
  try {
    const body = JSON.parse(text)
    reason = body.errors?.map((e: any) => e.detail ?? e.title).join(' ; ') || body.message || text
  } catch {}
  if (reason) error.message += ` - ${String(reason).slice(0, 500)}`
  return error
}

export function createConfluenceHttp(conf: ConfluenceConfig): ConfluenceHttp {
  return {
    baseUrl: conf.baseUrl,

    v1: ky.create({
      prefixUrl: `${wikiBase(conf.baseUrl)}/rest/api`,
      ...HTTP_OPTIONS,
      hooks: {beforeError: [withConfluenceReason]},
      headers: {
        Authorization: basicAuth(conf.username, conf.apiToken),
        Accept: 'application/json',
      },
    }),

    v2: ky.create({
      prefixUrl: `${wikiBase(conf.baseUrl)}/api/v2`,
      ...HTTP_OPTIONS,
      hooks: {beforeError: [withConfluenceReason]},
      headers: {
        Authorization: basicAuth(conf.username, conf.apiToken),
        Accept: 'application/json',
      },
    }),
  }
}
