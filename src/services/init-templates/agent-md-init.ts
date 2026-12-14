// Contexte agent IA (CLAUDE.md, copilot-instructions, steering Kiro…) : chargé à chaque échange, il reste court.
// Il aiguille vers la bonne source (doc, code, tickets) et ne donne que le point d'entrée de chacune : la liste des
// docs est dans son index, lu seulement si l'agent choisit la doc ; les tickets se cherchent par grep.


/** Tickets importés par `codoc jira pull` (section `jira` de codoc.yaml). */
export interface JiraContext {
  /** URL de l'instance Jira. Ex. `https://acme.atlassian.net` */
  baseUrl?: string
  /** Dossiers des tickets. Ex. `["doc/jira/DEP"]`, ou `["doc/jira/<PROJET>"]` avant le premier import. */
  dirs: string[]
}

export interface AgentContextInput {
  /** Index de la doc, relatif au projet (ex. `.codoc/index/doc.md`) ; absent sans doc déclarée. */
  docIndex?: string
  jira?: JiraContext
}

const code = (s: string): string => `\`${s}\``

function docRoute(docIndex?: string): string {
  const target = docIndex ? ` : commence par ${code(docIndex)}` : ' (aucune doc indexée par codoc)'
  return `- Règle métier, fonctionnement attendu, architecture, procédure, glossaire → **documentation**${target}.`
}

function ticketRoute(jira: JiraContext): string {
  const files = jira.dirs.map((d) => code(`${d}/<CLÉ>.md`)).join(' ou ')
  const source = jira.baseUrl ? `du Jira ${jira.baseUrl}` : 'Jira'
  return (
    `- Statut, responsable, sprint, version, historique ou raison d'une décision, fonctionnalité en cours ou à venir, ticket cité (ex. \`ABC-123\`) → **tickets** ${source} : un fichier par ticket, ${files}. ` +
    'Cherche par grep : le sujet dans le contenu, ou un champ du front matter `jira:` (`status:`, `sprints:`, `assignee:`, `parent:`, `fixVersions:`). ' +
    'Code lié : `git log --all --grep=<CLÉ>`. Copie en lecture seule, ne la modifie pas ; Jira fait foi (`jira.url`).'
  )
}

export function agentMdContent({docIndex, jira}: AgentContextInput = {}): string {
  const withJira = Boolean(jira?.dirs.length)
  const routes = [
    docRoute(docIndex),
    '- Implémentation, comportement réel, bug, impact d\'une modification → **code** (le code dit ce qui est fait, la doc ce qui est voulu).',
    ...(withJira ? [ticketRoute(jira!)] : []),
    '- Question mixte : commence par la source la plus probable, n\'ouvre la suivante que s\'il manque une information.',
  ]
  const read = withJira ? 'de la doc ou des tickets' : 'de la doc'
  const urls = withJira
    ? 'leur URL (doc : URL Confluence de son entrée dans l\'index ; ticket : `jira.url` du front matter)'
    : 'leur URL Confluence (celle de leur entrée dans l\'index)'

  return `# Contexte du projet

## Où chercher

Choisis la source d'après la nature de la question, puis commence par son point d'entrée :

${routes.join('\n')}

Lis le minimum : cherche (grep) avant d'ouvrir un fichier, puis n'en lis que la partie utile.

## Réponse

- Donne la réponse d'abord, en quelques lignes, sans préambule ni récapitulatif. Développe seulement si on te le demande ou si le sujet l'exige.
- Si l'information manque${withJira ? ' dans la doc, le code et les tickets' : ' dans la doc et le code'}, dis-le au lieu de supposer.
- Si tu as lu ${read} pour répondre, termine par une ligne \`Sources :\` avec les fichiers locaux réellement ouverts et ${urls}. Pas de numéros de ligne. Sinon, omets cette ligne.
- Ne cite jamais un fichier que tu n'as pas ouvert ni une URL que tu n'as pas lue.
`
}
