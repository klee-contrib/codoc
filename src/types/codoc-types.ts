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
}

/** Sous-ensemble utilisé par codoc (macro Jira dans les pages Confluence) - un seul jeu de valeurs, partagé par tous les environnements. Le reste de la config Jira (transitions, roster, BL…) est hors périmètre de codoc. */
export interface JiraLinkConfig {
  serverId?: string
  server?: string
}

/** Accès à Jira Cloud pour l'import des tickets (`codoc jira pull`). */
export interface JiraConfig {
  /** URL de l'instance Jira Cloud, sans chemin ni `/` final. */
  baseUrl: string
  username: string
  apiToken: string
  /** Lots de tickets importés, dans l'ordre de codoc.yaml. */
  issues: JiraIssuesEntryConfig[]
  /** Nom logique → id de champ Jira (ex. `storyPoints` → `customfield_10016`), pour les champs personnalisés. */
  fields: Record<string, string>
}

export interface JiraIssuesEntryConfig {
  codocId?: string
  jql: string
  /** Dossier racine : chaque ticket est écrit dans `<path>/<PROJET>/<CLÉ>.md`. */
  path: string
  /** Télécharge les pièces jointes dans `attachments/<CLÉ>/`. */
  attachments: boolean
  /** Taille maximale (octets) d'une pièce jointe téléchargée ; au-delà, seul un lien vers Jira est écrit. */
  maxAttachmentBytes: number
  /** Réduction des images téléchargées (WebP, largeur bornée) ; `undefined` : fichiers d'origine. */
  images?: ImageCompression
}

export interface ImageCompression {
  /** Largeur maximale en pixels (les images plus étroites ne sont pas agrandies). */
  maxWidth: number
  /** Qualité WebP, de 1 à 100. */
  quality: number
}

export interface GitLabConfig {
  baseUrl?: string
  defaultBranch?: string
}

export interface AppConfig {
  atlassian: {environments: ConfluenceConfig[]}
  gitlab: GitLabConfig
  docs: DocEntryConfig[]
}
