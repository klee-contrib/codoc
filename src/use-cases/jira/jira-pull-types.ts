// Types partagés de `codoc jira pull` : options, dépendances injectables, rapport et ticket repéré.

import type {JiraIssuesClient} from '../../clients/jira/jira-client.js'
import type {ImageCompressor} from '../../services/jira/attachment-media.js'
import type {JiraIssueState} from '../../services/lock/lock-file.js'
import type {ConfirmInput} from '../../services/resolve-inputs.js'
import type {JiraConfig, JiraIssuesEntryConfig} from '../../types/codoc-types.js'

export interface JiraPullOptions {
  /** Ne traite que ce lot (codocId ou path). Par défaut : tous. */
  entry?: string
  /** Régénère tous les tickets, même inchangés. */
  full?: boolean
  /** Affiche ce qui serait fait, sans rien écrire. */
  dryRun?: boolean
  /** Réponse automatique aux suppressions : true = accepte, false = refuse, undefined = demande. */
  confirm?: boolean
}

export type JiraPullClient = Pick<
  JiraIssuesClient,
  | 'baseUrl'
  | 'browseUrl'
  | 'searchIssues'
  | 'getAllComments'
  | 'getRemoteLinks'
  | 'findSprintFieldId'
  | 'downloadAttachment'
>

export interface JiraPullDeps {
  config: JiraConfig
  client: JiraPullClient
  /** Racine du projet : chemins `path` et `sourceFile` relatifs à elle. */
  root: string
  /** Tickets du lock (modifié sur place). */
  lock: Record<string, JiraIssueState>
  /** Enregistre le lock (appelé après chaque ticket : une interruption ne perd rien). */
  save: (lock: Record<string, JiraIssueState>) => void
  confirm: (decision: ConfirmInput) => Promise<boolean>
  /** Réduction des images (lots où elle est activée) ; absent : fichiers d'origine. */
  compressImage?: ImageCompressor
}

export interface JiraPullReport {
  /** Tickets écrits (ou à écrire en --dry-run). */
  written: string[]
  unchanged: number
  /** Tickets supprimés (ou à supprimer en --dry-run). */
  deleted: string[]
  /** Tickets sortis de leur lot, gardés sur refus. */
  kept: string[]
  /** Pièces jointes non téléchargées (désactivées ou trop lourdes), liées vers Jira. */
  linkedAttachments: number
  /** Pièces jointes sensibles (clés, certificats, `.env`…), jamais téléchargées, liées vers Jira. */
  sensitiveAttachments: number
  /** Octets économisés par la réduction des images écrites. */
  savedBytes: number
  /** Commentaires à visibilité restreinte, non importés. */
  restrictedComments: number
}

/** Ticket repéré par le passage léger. */
export interface Found {
  key: string
  updated: string
  entryId: string
  entry: JiraIssuesEntryConfig
  sourceFile: string
}
