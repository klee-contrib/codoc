/** Source de vérité d'une doc pour `sync` : `code` (le .md écrase Confluence), `confluence` (la page
 * écrase le .md) ou `both` (défaut, `maintainedIn` absent du yaml) : merge 3-way des deux côtés. */
export const MAINTAINED_IN = ['both', 'code', 'confluence'] as const
export type MaintainedIn = (typeof MAINTAINED_IN)[number]

export interface KeywordOverride {
  path: string
  keywords: string[]
}

export interface DocEntryConfig {
  codocId?: string
  path: string
  maintainedIn: MaintainedIn
  env?: string
  imagesDir?: string
  keywords?: string[]
  keywordOverrides?: KeywordOverride[]
  confluence: {
    title?: string
    parentPageId?: string
    titlePrefix?: string
  }
}

export interface ConfluenceConfig {
  key: string
  baseUrl: string
  username: string
  apiToken: string
  spaceKey: string
  defaultParentPageId?: string
  jira: JiraLinkConfig
  drawio: DrawioConfig
}

/** Sous-ensemble utilisé par codoc (macro Jira dans les pages Confluence) - un seul jeu de valeurs, partagé par tous les environnements. Le reste de la config Jira (transitions, roster, BL…) est hors périmètre de codoc. */
export interface JiraLinkConfig {
  serverId?: string
  server?: string
}

export interface GitLabConfig {
  baseUrl?: string
  defaultBranch?: string
}

export interface DrawioConfig {
  macroName: string
  width?: number
}

export interface AppConfig {
  atlassian: {environments: ConfluenceConfig[]}
  gitlab: GitLabConfig
  docs: DocEntryConfig[]
  /** Outil de merge des conflits du sync (`mergeTool` yaml, surchargé par `CODOC_MERGE_TOOL`). */
  mergeTool?: string
}
