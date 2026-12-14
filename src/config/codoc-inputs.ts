import {ConfirmInput, InputSpec} from '../services/resolve-inputs.js'
import {parsePageUrl} from '../use-cases/shared/parse-page-url.js'
import {confluenceEnvVarNames} from './codoc-config-atlassian.js'
import {RawAtlassianEnv} from './codoc-config-raw.js'

const ATLASSIAN_TOKEN_URL = 'https://id.atlassian.com/manage-profile/security/api-tokens'
const KADOC_REQUEST_URL = 'https://kleegroup.atlassian.net/servicedesk/customer/portal/27/group/230'
const ATLASSIAN_TOKEN_STEPS = `Pour les membres de KleeGroup : ${KADOC_REQUEST_URL} -> Demande d'utilisation clé API -> ${ATLASSIAN_TOKEN_URL} -> Créer un jeton d'API`
const SYNC_CONFIRM_FIX = '--confirm ou --no-confirm'

function checkUrl(raw: string): string {
  if (!URL.canParse(raw)) throw new Error(`URL invalide : "${raw}".`)
  return raw
}

function checkPageUrl(raw: string): string {
  parsePageUrl(raw)
  return raw
}

export const INPUTS = {
  docPath: {
    kind: 'text',
    label: 'Chemin local de la doc',
    message: 'Chemin local de la doc (.md) ou du dossier :',
    fix: 'codoc publish <chemin>',
  },
  pageUrl: {
    kind: 'text',
    label: 'URL de la page Confluence',
    message: 'URL de la page Confluence :',
    fix: 'codoc pull <url>',
    parse: checkPageUrl,
  },
  adHocBaseUrl: {
    kind: 'text',
    label: 'URL de base Confluence',
    message: 'URL de base Confluence cible (ex. https://votreorg.atlassian.net) :',
    fix: '--parent-page <url>, ou atlassian.environments dans codoc.yaml',
    parse: checkUrl,
  },
  parentPage: {
    kind: 'text',
    label: 'Page parente',
    message: 'URL de la page Confluence parente (vide pour aucun parent) :',
    fix: '--parent-page <url>',
    parse: checkPageUrl,
  },
  targetEnv: {
    kind: 'select',
    label: 'Environnement Confluence cible',
    message: 'Environnement Confluence cible :',
    fix: '--parent-page <url>',
  },
  keepExisting: {
    kind: 'confirm',
    label: 'Config existante',
    message: 'Garder la config existante (les valeurs ci-dessous serviront de défaut) ?',
    fix: '--keep-existing ou --no-keep-existing',
  },
  asFolder: {
    kind: 'confirm',
    label: 'Import du dossier',
    message: 'Importer tout le dossier (toutes les sous-pages/sous-dossiers) ?',
    fix: '--as-folder ou --no-as-folder',
  },
  title: {
    kind: 'text',
    label: 'Titre de la page Confluence',
    message: 'Titre de la page Confluence :',
    fix: '--title <titre>',
  },
  prefix: {
    kind: 'text',
    label: 'Préfixe du titre',
    message: 'Préfixe du titre de la page Confluence (optionnel) :',
    fix: '--prefix <préfixe>',
    keepSpaces: true,
  },
  maintainedIn: {
    kind: 'select',
    label: 'maintainedIn',
    message: 'Où la doc est-elle maintenue pour les prochains sync ?',
    fix: '--maintained-in <both|code|confluence>',
    choices: [
      {name: 'both - modifiable des deux côtés (merge 3-way au sync)', value: 'both'},
      {name: 'code - le .md local fait foi', value: 'code'},
      {name: 'confluence - la page Confluence fait foi', value: 'confluence'},
    ],
  },
  localPath: {
    kind: 'text',
    label: 'Chemin local du fichier .md',
    message: 'Chemin local du fichier .md :',
    fix: '--local-path <chemin>',
  },
  localFolder: {
    kind: 'text',
    label: 'Dossier local de destination',
    message: 'Dossier local de destination :',
    fix: '--local-path <dossier>',
  },
  parentPageId: {
    kind: 'text',
    label: 'parentPageId',
    message: 'parentPageId Confluence :',
    fix: 'à saisir en console',
  },
  folderParentPageId: {
    kind: 'text',
    label: 'parentPageId',
    message: 'parentPageId Confluence (page parente du dossier) :',
    fix: 'à saisir en console',
  },
  imagesDir: {
    kind: 'text',
    label: 'Dossier des images',
    message: 'Dossier local pour les images (vide pour ignorer) :',
    fix: '--images-dir <chemin>',
  },
  agentTargets: {
    kind: 'checklist',
    label: 'Cible(s)',
    message: 'Générer le contexte agent pour quelle(s) cible(s) ?',
    fix: '--target <clé>',
  },
} satisfies Record<string, InputSpec>

function credentialInputs(envKey: string, userHint: string, tokenHint: string) {
  const {userVar, tokenVar} = confluenceEnvVarNames(envKey)
  return {
    username: {kind: 'text', label: userVar, env: [userVar], hint: userHint, fix: '.env-codoc ou ~/.env-codoc'},
    apiToken: {
      kind: 'secret',
      label: tokenVar,
      env: [tokenVar],
      hint: tokenHint,
      generateUrl: ATLASSIAN_TOKEN_STEPS,
      fix: '.env-codoc ou ~/.env-codoc',
    },
  } satisfies Record<string, InputSpec>
}

export function confluenceInputs(envKey: string) {
  const envPath = ['atlassian', 'environments', envKey]
  return {
    baseUrl: {
      kind: 'text',
      label: `atlassian.environments.${envKey}.baseUrl`,
      config: [...envPath, 'baseUrl'],
      hint: `URL du site Confluence de l'environnement "${envKey}", ex. https://votreorg.atlassian.net`,
      fix: 'codoc.yaml',
    },
    spaceKey: {
      kind: 'text',
      label: `atlassian.environments.${envKey}.spaceKey`,
      config: [...envPath, 'spaceKey'],
      hint: `Clé de l'espace Confluence de l'environnement "${envKey}".`,
      fix: 'codoc.yaml',
    },
    ...credentialInputs(
      envKey,
      `Identifiant Atlassian (email) pour l'environnement Confluence "${envKey}".`,
      `Token API Atlassian pour l'environnement Confluence "${envKey}".`,
    ),
  } satisfies Record<string, InputSpec>
}

export function confluenceAccessInputs(envs: Record<string, RawAtlassianEnv> | undefined): Record<string, InputSpec> {
  return Object.fromEntries(
    Object.keys(envs ?? {}).flatMap((envKey) =>
      Object.entries(confluenceInputs(envKey)).map(([id, spec]) => [`${envKey}.${id}`, spec]),
    ),
  )
}

export function unknownEnvInputs(envKey: string, baseUrl: string) {
  const spaceKeyFix = '--parent-page au format https://…/wiki/spaces/<clé>/pages/<id>'
  return {
    addEnv: {
      kind: 'confirm',
      label: `atlassian.environments.${envKey}`,
      message: `Ajouter l'environnement "${envKey}" (${baseUrl}) à codoc.yaml ? (Non : commande ponctuelle, rien n'est enregistré)`,
      fix: 'codoc.yaml',
    },
    spaceKey: {
      kind: 'text',
      label: 'spaceKey',
      message: "Clé de l'espace Confluence cible (spaceKey) :",
      fix: spaceKeyFix,
    },
    isolatedSpaceKey: {
      kind: 'text',
      label: 'spaceKey',
      message: "Clé de l'espace Confluence (spaceKey) - optionnel pour un import, Entrée pour ignorer :",
      fix: spaceKeyFix,
    },
    ...credentialInputs(
      envKey,
      `Identifiant Atlassian (email) pour "${baseUrl}".`,
      `Token API Atlassian pour "${baseUrl}".`,
    ),
  } satisfies Record<string, InputSpec>
}

/** Identifiants par défaut des commandes ponctuelles (domaine absent de codoc.yaml). */
export const DEFAULT_CONFLUENCE_USER_VAR = 'CONFLUENCE_USERNAME'
export const DEFAULT_CONFLUENCE_TOKEN_VAR = 'CONFLUENCE_API_KEY'

export function defaultCredentialInputs(baseUrl: string, username = '') {
  return {
    useDefaults: {
      kind: 'confirm',
      label: `${DEFAULT_CONFLUENCE_USER_VAR} / ${DEFAULT_CONFLUENCE_TOKEN_VAR}`,
      message: `Utiliser les identifiants par défaut (${DEFAULT_CONFLUENCE_USER_VAR} = ${username}) pour ${baseUrl} ?`,
      fix: '.env-codoc ou ~/.env-codoc',
    },
    username: {
      kind: 'text',
      label: DEFAULT_CONFLUENCE_USER_VAR,
      env: [DEFAULT_CONFLUENCE_USER_VAR],
      hint: `Identifiant Atlassian (email) par défaut des commandes ponctuelles, ici pour "${baseUrl}".`,
      fix: '.env-codoc ou ~/.env-codoc',
    },
    apiToken: {
      kind: 'secret',
      label: DEFAULT_CONFLUENCE_TOKEN_VAR,
      env: [DEFAULT_CONFLUENCE_TOKEN_VAR],
      hint: `Token API Atlassian par défaut des commandes ponctuelles, ici pour "${baseUrl}".`,
      generateUrl: ATLASSIAN_TOKEN_STEPS,
      fix: '.env-codoc ou ~/.env-codoc',
    },
  } satisfies Record<string, InputSpec>
}

export function inConfigInputs(target: 'page' | 'replacement' | 'folder') {
  const messages = {
    page: "Ajouter cette doc à codoc.yaml (pour qu'elle soit synchronisée par `codoc sync`) ?",
    replacement: 'Mettre à jour la config codoc.yaml existante pour cette doc ?',
    folder: "Ajouter ce dossier à codoc.yaml (pour qu'il soit synchronisé par `codoc sync`) ?",
  }
  return {
    inConfig: {
      kind: 'confirm',
      label: 'Entrée codoc.yaml',
      message: messages[target],
      fix: '--in-config ou --no-in-config',
    },
  } satisfies Record<string, InputSpec>
}

export const syncDecisions = {
  deleteLocalDoc: (title: string, sourceFile: string): ConfirmInput => ({
    kind: 'confirm',
    label: `Suppression de ${sourceFile}`,
    message: `⚠️  "${title}" : page Confluence introuvable ET retirée de la config. Supprimer la doc locale "${sourceFile}" ? (perte définitive possible)`,
    fix: SYNC_CONFIRM_FIX,
  }),
  deleteRemotePage: (title: string, localMissing: boolean): ConfirmInput => ({
    kind: 'confirm',
    label: `Suppression de la page "${title}"`,
    message: `[DELETE] "${title}" retirée de la config. Supprimer la page Confluence distante${localMissing ? ' (doc locale absente - perte définitive possible)' : ''} ?`,
    fix: SYNC_CONFIRM_FIX,
  }),
  adoptPage: (title: string, url: string): ConfirmInput => ({
    kind: 'confirm',
    label: `Adoption de la page "${title}"`,
    message:
      `⚠️  Une page "${title}" existe déjà (hors de l'arborescence suivie dans codoc.lock) : ${url}\n` +
      `   L'adopter et écraser son contenu par celui généré localement ?`,
    fix: SYNC_CONFIRM_FIX,
  }),
  /** Pas de page au titre exact, mais une page au titre proche (préfixe, espaces, casse) sous le même parent. */
  adoptLookalike: (title: string, foundTitle: string, url: string): ConfirmInput => ({
    kind: 'confirm',
    label: `Adoption de la page "${foundTitle}"`,
    message:
      `⚠️  Une page au titre proche de "${title}" existe déjà sous le même parent : "${foundTitle}" ${url}\n` +
      `   L'adopter (renommée en "${title}") et écraser son contenu par celui généré localement ?`,
    fix: SYNC_CONFIRM_FIX,
  }),
  /** maintainedIn both : la page a disparu de Confluence mais le .md local existe encore. */
  bothRemoteDeleted: (title: string, sourceFile: string): ConfirmInput => ({
    kind: 'confirm',
    label: `Page "${title}" supprimée de Confluence`,
    message: `⚠️  "${title}" a été supprimée de Confluence. Supprimer aussi la doc locale "${sourceFile}" ? (non → la page sera recréée)`,
    fix: SYNC_CONFIRM_FIX,
  }),
  /** maintainedIn both : le .md local a disparu mais la page Confluence existe encore. */
  bothLocalDeleted: (title: string, sourceFile: string): ConfirmInput => ({
    kind: 'confirm',
    label: `Doc locale "${sourceFile}" supprimée`,
    message: `⚠️  "${sourceFile}" a été supprimée localement. Supprimer aussi la page Confluence "${title}" ? (non → la doc locale sera régénérée)`,
    fix: SYNC_CONFIRM_FIX,
  }),
}

/** Confirmations de `codoc jira pull` (réponse automatique : `--confirm` / `--no-confirm`). */
export const jiraDecisions = {
  /** Tickets importés qui ne sortent plus de la requête de leur lot (supprimés, déplacés, filtrés). */
  deleteGoneIssues: (entry: string, keys: string[]): ConfirmInput => ({
    kind: 'confirm',
    label: `Tickets sortis du lot "${entry}"`,
    message:
      `⚠️  ${keys.length} ticket(s) ne sortent plus de la requête du lot "${entry}" : ${keys.join(', ')}. ` +
      'Supprimer leurs fichiers locaux ? (non → gardés tels quels, redemandé au prochain import)',
    fix: SYNC_CONFIRM_FIX,
  }),
}
