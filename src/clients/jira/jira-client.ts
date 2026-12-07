// Client Jira Cloud (API REST v3), en lecture seule : recherche JQL, commentaires, liens distants, champs et
// pièces jointes. Uniquement des GET, donc tous rejoués sur erreur passagère (cf. HTTP_OPTIONS).

import ky, {KyInstance} from 'ky'

import {JiraConfig} from '../../types/codoc-types.js'
import {HTTP_OPTIONS} from '../confluence/utils/http-options.js'
import {
  JiraComment,
  JiraCommentPage,
  JiraField,
  JiraIssue,
  JiraRemoteLink,
  JiraSearchPage,
} from './jira-types.js'

/** Champs standards demandés pour chaque ticket. */
export const JIRA_STANDARD_FIELDS: readonly string[] = [
  'summary',
  'description',
  'issuetype',
  'status',
  'priority',
  'resolution',
  'assignee',
  'reporter',
  'creator',
  'labels',
  'components',
  'fixVersions',
  'versions',
  'created',
  'updated',
  'resolutiondate',
  'duedate',
  'parent',
  'subtasks',
  'issuelinks',
  'attachment',
  'comment',
  'project',
]

/** Type de champ du sprint (Jira Software), identique sur toutes les instances Cloud ; seul son id varie. */
export const SPRINT_FIELD_TYPE = 'com.pyxis.greenhopper.jira:gh-sprint'

/** Tickets par page de recherche (maximum accepté par Jira Cloud pour `search/jql` avec ces champs). */
const SEARCH_PAGE_SIZE = 100
const COMMENT_PAGE_SIZE = 100

/** Sous-ensemble de ky utilisé : remplaçable par un double en test. */
export type JiraHttp = Pick<KyInstance, 'get'>

export type JiraClient = ReturnType<typeof createJiraClient>

function basicAuth(username: string, apiToken: string): string {
  return `Basic ${Buffer.from(`${username}:${apiToken}`).toString('base64')}`
}

export function createJiraHttp(conf: Pick<JiraConfig, 'baseUrl' | 'username' | 'apiToken'>): JiraHttp {
  return ky.create({
    prefixUrl: `${conf.baseUrl}/rest/api/3`,
    ...HTTP_OPTIONS,
    headers: {Authorization: basicAuth(conf.username, conf.apiToken), Accept: 'application/json'},
  })
}

export function createJiraClient(conf: Pick<JiraConfig, 'baseUrl' | 'username' | 'apiToken'>) {
  return new JiraIssuesClient(createJiraHttp(conf), conf.baseUrl)
}

export class JiraIssuesClient {
  private fields?: Promise<JiraField[]>

  constructor(
    private readonly http: JiraHttp,
    readonly baseUrl: string,
  ) {}

  /** URL de consultation d'un ticket. Ex. `browseUrl("DEP-918")` → `https://x.atlassian.net/browse/DEP-918` */
  browseUrl(key: string): string {
    return `${this.baseUrl}/browse/${encodeURIComponent(key)}`
  }

  /**
   * Tickets correspondant à `jql`, page par page (jeton `nextPageToken` jusqu'à `isLast` ou son absence).
   * `fields` : ids des champs à renvoyer (standards et personnalisés).
   */
  async *searchIssues(jql: string, fields: readonly string[] = JIRA_STANDARD_FIELDS): AsyncGenerator<JiraIssue> {
    let nextPageToken: string | undefined
    do {
      const searchParams: Record<string, string | number> = {jql, fields: fields.join(','), maxResults: SEARCH_PAGE_SIZE}
      if (nextPageToken) searchParams.nextPageToken = nextPageToken
      const page = await this.http.get('search/jql', {searchParams}).json<JiraSearchPage>()
      yield* page.issues ?? []
      nextPageToken = page.isLast ? undefined : page.nextPageToken
    } while (nextPageToken)
  }

  /**
   * Tous les commentaires d'un ticket, du plus ancien au plus récent. La recherche n'en renvoie qu'une partie
   * (`fields.comment`) : la suite n'est demandée que si elle est incomplète.
   */
  async getAllComments(issue: JiraIssue): Promise<JiraComment[]> {
    const embedded = issue.fields.comment
    if (embedded && embedded.comments.length >= embedded.total) return embedded.comments

    const comments: JiraComment[] = []
    let startAt = 0
    for (;;) {
      const page = await this.http
        .get(`issue/${encodeURIComponent(issue.key)}/comment`, {
          searchParams: {startAt, maxResults: COMMENT_PAGE_SIZE, orderBy: 'created'},
        })
        .json<JiraCommentPage>()
      comments.push(...page.comments)
      startAt += page.comments.length
      if (!page.comments.length || startAt >= page.total) return comments
    }
  }

  /** Liens distants d'un ticket (pages Confluence, URL externes). */
  getRemoteLinks(key: string): Promise<JiraRemoteLink[]> {
    return this.http.get(`issue/${encodeURIComponent(key)}/remotelink`).json<JiraRemoteLink[]>()
  }

  /** Tous les champs de l'instance, mémoïsés (une seule requête par client). */
  listFields(): Promise<JiraField[]> {
    this.fields ??= this.http.get('field').json<JiraField[]>()
    return this.fields
  }

  /** Id du champ sprint (`customfield_…`), `undefined` sans Jira Software. */
  async findSprintFieldId(): Promise<string | undefined> {
    return (await this.listFields()).find((f) => f.schema?.custom === SPRINT_FIELD_TYPE)?.id
  }

  /** Contenu binaire d'une pièce jointe. */
  async downloadAttachment(id: string): Promise<Uint8Array> {
    return new Uint8Array(await this.http.get(`attachment/content/${encodeURIComponent(id)}`).arrayBuffer())
  }
}
