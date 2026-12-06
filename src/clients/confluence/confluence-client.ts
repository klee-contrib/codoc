import { ConfluenceAttachmentsClient } from './clients/attachments-client.js'
import { ConfluenceFoldersClient } from './clients/folders-client.js'
import { ConfluencePagesClient } from './clients/pages-client.js'
import { ConfluenceUsersClient } from './clients/users-client.js'
import { ConfluenceConfig } from '../../types/codoc-types.js'
import ky, { KyInstance } from 'ky'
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

export function createConfluenceHttp(conf: ConfluenceConfig): ConfluenceHttp {
  return {
    baseUrl: conf.baseUrl,

    v1: ky.create({
      prefixUrl: `${wikiBase(conf.baseUrl)}/rest/api`,
      ...HTTP_OPTIONS,
      headers: {
        Authorization: basicAuth(conf.username, conf.apiToken),
        Accept: 'application/json',
      },
    }),

    v2: ky.create({
      prefixUrl: `${wikiBase(conf.baseUrl)}/api/v2`,
      ...HTTP_OPTIONS,
      headers: {
        Authorization: basicAuth(conf.username, conf.apiToken),
        Accept: 'application/json',
      },
    }),
  }
}
