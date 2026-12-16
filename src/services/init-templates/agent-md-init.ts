// Contexte agent IA (CLAUDE.md, copilot-instructions, steering Kiro…) : chargé à chaque échange, il reste court.
// Il ne donne que ce que l'agent ne peut pas deviner : où est la doc et ce qu'elle couvre (index), quelles copies
// ne pas modifier, et la mise à jour de la doc avec le code. Aucune procédure de recherche ni format de réponse :
// mesuré sur banc, l'agent cherche aussi bien seul et les imposer n'a pas réduit le coût.

/** Marque d'une doc `maintainedIn: confluence` dans l'index, reprise par la règle de modification. */
export const CONFLUENCE_COPY = 'copie Confluence'

/** Tickets importés par `codoc jira pull` (section `jira` de codoc.yaml). */
export interface JiraContext {
  /** URL de l'instance Jira. Ex. `https://acme.atlassian.net` */
  baseUrl?: string
  /** Dossiers des tickets. Ex. `["doc/jira/DEP"]`, ou `["doc/jira/<PROJET>"]` avant le premier import. */
  dirs: string[]
}

export interface AgentContextInput {
  /** Index de la doc (liste Markdown, cf. `renderDocIndex`) ; vide ou absent sans doc déclarée. */
  docIndex?: string
  jira?: JiraContext
}

const code = (s: string): string => `\`${s}\``

function ticketsSection(jira: JiraContext): string {
  const files = jira.dirs.map((d) => code(`${d}/<CLÉ>.md`)).join(', ')
  const source = jira.baseUrl ? ` de ${jira.baseUrl}` : ''
  return `## Tickets Jira

- ${files} (copie Jira${source}) : un fichier par ticket, front matter \`jira:\` (\`status:\`, \`sprints:\`, \`assignee:\`, \`parent:\`, \`fixVersions:\`). Code lié : \`git log --all --grep=<CLÉ>\`.
`
}

export function agentMdContent({docIndex, jira}: AgentContextInput = {}): string {
  const withDoc = Boolean(docIndex?.trim())
  const withJira = Boolean(jira?.dirs.length)
  const copies = withJira ? `« ${CONFLUENCE_COPY} » ni un ticket` : `« ${CONFLUENCE_COPY} »`

  const sections = [
    `## Modifier

- Si tu modifies du code déjà documenté, mets à jour dans le même changement la doc qui le décrit. Ne modifie pas une doc marquée ${copies} : signale ce qui y devient faux.
`,
    withDoc
      ? `## Index de la doc

Sous-entrée : chemin relatif à l'entrée. Chemin cité dans un fichier : relatif au dossier de ce fichier.

${docIndex!.trim()}
`
      : 'Aucune doc déclarée dans `codoc.yaml`.\n',
    ...(withJira ? [ticketsSection(jira!)] : []),
  ]

  return `# Documentation du projet

${sections.join('\n')}`
}
