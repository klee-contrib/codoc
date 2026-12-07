// Formes (partielles) des réponses de l'API REST v3 de Jira Cloud utilisées par codoc.
// Contrat de forme, pas une validation : champs optionnels là où Jira peut les omettre ou les masquer.

/** Nœud ADF (Atlassian Document Format) : description, commentaires, champs texte riche. */
export interface AdfNode {
  type: string
  attrs?: Record<string, any>
  content?: AdfNode[]
  text?: string
  marks?: Array<{type: string; attrs?: Record<string, any>}>
}

export interface JiraUser {
  accountId: string
  displayName?: string
  emailAddress?: string
}

export interface JiraNamed {
  id?: string
  name: string
}

export interface JiraStatus extends JiraNamed {
  /** Catégorie de statut : `new` (à faire), `indeterminate` (en cours), `done` (terminé). */
  statusCategory?: {key: string; name?: string; colorName?: string}
}

export interface JiraIssueType extends JiraNamed {
  subtask?: boolean
  iconUrl?: string
}

/** Référence courte à un autre ticket (parent, sous-tâche, lien). */
export interface JiraIssueRef {
  id?: string
  key: string
  fields?: {summary?: string; status?: JiraStatus; issuetype?: JiraIssueType; priority?: JiraNamed}
}

export interface JiraIssueLink {
  id?: string
  type: {name: string; inward: string; outward: string}
  inwardIssue?: JiraIssueRef
  outwardIssue?: JiraIssueRef
}

export interface JiraAttachment {
  id: string
  filename: string
  mimeType?: string
  size: number
  created?: string
  author?: JiraUser
  /** URL absolue de téléchargement (`…/rest/api/3/attachment/content/<id>`). */
  content?: string
}

export interface JiraComment {
  id: string
  author?: JiraUser
  updateAuthor?: JiraUser
  body?: AdfNode
  created: string
  updated?: string
  /** Visibilité restreinte (rôle ou groupe) : le commentaire n'est pas public dans le projet. */
  visibility?: {type: string; value: string}
}

export interface JiraCommentPage {
  comments: JiraComment[]
  startAt: number
  maxResults: number
  total: number
}

export interface JiraSprint {
  id: number
  name: string
  state?: string
}

/** Champs standards demandés par codoc ; les champs personnalisés (`customfield_…`) restent accessibles par index. */
export interface JiraIssueFields {
  summary?: string
  description?: AdfNode | null
  issuetype?: JiraIssueType
  status?: JiraStatus
  priority?: JiraNamed | null
  resolution?: JiraNamed | null
  assignee?: JiraUser | null
  reporter?: JiraUser | null
  creator?: JiraUser | null
  labels?: string[]
  components?: JiraNamed[]
  fixVersions?: JiraNamed[]
  versions?: JiraNamed[]
  created?: string
  updated?: string
  resolutiondate?: string | null
  duedate?: string | null
  parent?: JiraIssueRef
  subtasks?: JiraIssueRef[]
  issuelinks?: JiraIssueLink[]
  attachment?: JiraAttachment[]
  comment?: JiraCommentPage
  project?: {key: string; name?: string}
  [customField: string]: unknown
}

export interface JiraIssue {
  id: string
  key: string
  self?: string
  fields: JiraIssueFields
}

/** Page de `GET /rest/api/3/search/jql` (pagination par jeton, sans total). */
export interface JiraSearchPage {
  issues: JiraIssue[]
  nextPageToken?: string
  isLast?: boolean
}

/** Lien distant (`GET issue/<clé>/remotelink`) : page Confluence, URL externe… */
export interface JiraRemoteLink {
  id: number
  relationship?: string
  object: {url: string; title?: string}
}

/** Description d'un champ (`GET field`) : sert à retrouver l'id d'un champ personnalisé (sprint, story points). */
export interface JiraField {
  id: string
  name: string
  custom: boolean
  schema?: {type?: string; custom?: string}
}
