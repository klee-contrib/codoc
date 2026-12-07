import {findLockedUrls, type PublishState} from '../lock/lock-file.js'
import type {AppConfig, DocEntryConfig} from '../../types/codoc-types.js'

const cleanPath = (p: string): string => p.replace(/\/\*\*?$/, '').replace(/\/$/, '')

/** URLs Confluence connues dans le lock pour un fichier/dossier local (une par environnement publié). */
function confluenceUrls(lock: PublishState | undefined, sourceFile: string): string[] {
  return lock ? findLockedUrls(lock, sourceFile).map((u) => u.confluenceUrl) : []
}

function docLine(path: string, topics: string[], lock: PublishState | undefined, master?: string): string {
  const urls = confluenceUrls(lock, path)
  const remote = urls.length ? ` - Confluence : ${urls.join(', ')}` : ''
  const tag = master ? ` (${master})` : ''
  return `\`${path}\`${tag}${remote}\n  À lire pour : ${topics.join(', ')}`
}

function docLines(d: DocEntryConfig, lock: PublishState | undefined): string[] {
  const path = cleanPath(d.path)
  const topics = d.keywords?.length ? d.keywords : [d.confluence.title ?? path]
  const master = d.maintainedIn === 'confluence' ? 'Confluence fait foi' : undefined
  const overrides = (d.keywordOverrides ?? []).map((o) => docLine(cleanPath(o.path), o.keywords, lock))
  return [...overrides, docLine(path, topics, lock, master)].map((l) => `- ${l}`)
}

/** Lot de tickets importé par `codoc jira pull` (jira.issues de codoc.yaml). */
export interface JiraIssuesSummary {
  path: string
  jql: string
}

/** Section « Tickets Jira » ; vide sans lot importé. Commence par une ligne vide. */
function jiraSection(issues: JiraIssuesSummary[]): string {
  if (!issues.length) return ''
  const lines = issues.map((e) => `- \`${cleanPath(e.path)}\` - JQL : \`${e.jql}\``).join('\n')
  return `
## Tickets Jira

Tickets importés depuis Jira par \`codoc jira pull\` : un fichier par ticket, \`<dossier>/<PROJET>/<CLÉ>.md\`, avec en front matter le statut, le responsable, le sprint, les étiquettes… Pour une question sur un ticket (ex. \`ABC-123\`) ou une fonctionnalité en cours ou à venir, cherche dans ces dossiers. Ces fichiers sont en lecture seule : Jira fait foi, ne les modifie pas.

${lines}
`
}

export function agentMdContent(config: AppConfig, lock?: PublishState, jiraIssues: JiraIssuesSummary[] = []): string {
  const docs = config.docs.length
    ? config.docs.flatMap((d) => docLines(d, lock)).join('\n')
    : '_Aucune documentation indexée._'

  return `# Documentation du projet

Avant de répondre sur un sujet listé ci-dessous, lis le fichier local correspondant et appuie-toi dessus plutôt que sur ta mémoire. Si plusieurs entrées correspondent, prends la plus spécifique. Si aucune ne correspond, cherche dans les fichiers de doc avant de lire le code.

${docs}
${jiraSection(jiraIssues)}
## Réponse

- Donne la réponse d'abord, en quelques lignes, sans préambule ni récapitulatif. Développe seulement si on te le demande ou si le sujet l'exige.
- Si l'information manque dans la doc et le code, dis-le au lieu de supposer.
- Si tu as lu de la doc pour répondre, termine par une ligne \`Sources :\` avec les chemins des fichiers locaux réellement ouverts et, le cas échéant, l'URL Confluence associée ci-dessus (pour un ticket Jira, son URL \`jira.url\` du front matter). Pas de numéros de ligne. Sans doc lue, omets cette ligne.
- Ne cite jamais un fichier non ouvert ni une URL absente de cette liste.
`
}
