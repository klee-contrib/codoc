// Description de codoc.yaml (champs, types, rôle, défaut, exemple) : source unique de l'aide à la saisie des
// extensions VS Code / Kiro (complétion, survol, diagnostics) et du schéma JSON du plugin IntelliJ. Chaque `props`
// est vérifié contre `RawCodocConfig` (codoc-config-raw.ts) : un champ ajouté ou retiré d'un côté seulement fait
// échouer le typecheck.

import type {
  RawAtlassianEnv,
  RawCodocConfig,
  RawDocEntry,
  RawGitLab,
  RawJira,
  RawJiraIssuesEntry,
  RawKeywordOverride,
} from "./codoc-config-raw.js";
import { MAINTAINED_IN, type MaintainedIn } from "../types/codoc-types.js";

export type ConfigValueType = "string" | "number" | "boolean" | "id" | "url" | "stringList";

export interface ConfigField {
  /** Explication affichée au survol et dans la complétion (markdown) : à quoi sert le champ. */
  doc: string;
  /** Feuille : type de la valeur. */
  type?: ConfigValueType;
  /** Objet : sous-champs connus. */
  props?: Record<string, ConfigField>;
  /** Dictionnaire à clés libres (ex. `environments.<clé>`) : forme de chaque valeur. */
  values?: ConfigField;
  /** Libellé de la clé libre, pour la doc (ex. `<clé>`). */
  valuesKey?: string;
  /** Liste : forme de chaque élément. */
  items?: ConfigField;
  required?: boolean;
  /** Comportement quand le champ est absent (markdown). */
  default?: string;
  /** Exemple YAML, champ compris (affiché en bloc de code). */
  example?: string;
  /** Valeurs proposées ; `strictEnum` : toute autre valeur est une erreur. */
  enum?: Array<{ value: string; doc: string }>;
  strictEnum?: boolean;
  /** Clés inconnues tolérées (section partagée avec d'autres outils). */
  open?: boolean;
  /** Squelette inséré par la complétion (après `clé:`), au format snippet VS Code. */
  snippet?: string;
}

/** Un champ documenté par clé de `T`, ni plus ni moins. */
type PropsOf<T> = { [K in keyof Required<T>]: ConfigField };

const MAINTAINED_IN_DOC: Record<MaintainedIn, string> = {
  both: "Modifiable dans le code **et** dans Confluence ; `codoc sync` fusionne les deux côtés (merge 3-way, conflits résolus dans l'éditeur de merge).",
  code: "Le `.md` du dépôt fait foi : `codoc sync` le publie sur Confluence (une modification faite dans Confluence est écrasée).",
  confluence: "La page Confluence fait foi : `codoc sync` la rapatrie en `.md` (une modification locale est écrasée).",
};

const KEYWORDS_DOC =
  "Mots-clés de routage : sujets, questions ou termes métier traités par ce document. Ils alimentent " +
  "`codoc-agent.md` (`codoc init`), qui oriente l'agent IA vers la bonne doc. Sans effet sur la page Confluence.";

const DOC_ENTRY: ConfigField = {
  doc: "Document synchronisé entre le dépôt (fichier `.md`, ou dossier de `.md`) et une page Confluence.",
  example: "- codocId: a1b2c3d4\n  path: doc/guide.md\n  maintainedIn: code\n  keywords: [\"installation\", \"configuration\"]",
  props: {
    codocId: {
      type: "id",
      required: true,
      doc:
        "Identifiant stable et **unique** qui relie l'entrée à sa page dans `codoc.lock`. Généré par codoc à l'ajout " +
        "d'une doc ; ne jamais le modifier ni le réutiliser (codoc perdrait le lien avec la page publiée).",
      example: "codocId: a1b2c3d4",
    },
    path: {
      type: "string",
      required: true,
      doc:
        "Chemin du `.md` depuis la racine du projet. Un dossier ou un glob terminé par `/*` (fichiers du dossier) ou " +
        "`/**` (sous-dossiers compris) publie une page par fichier, en reproduisant l'arborescence.",
      example: "path: doc/architecture/**",
    },
    maintainedIn: {
      type: "string",
      doc: "Côté qui fait foi pour `codoc sync` : où la doc est modifiée.",
      default: "`both`",
      strictEnum: true,
      enum: MAINTAINED_IN.map((value) => ({ value, doc: MAINTAINED_IN_DOC[value] })),
    },
    env: {
      type: "string",
      doc: "Clé de l'environnement Atlassian cible, déclarée sous `atlassian.environments`.",
      default: "l'unique environnement déclaré ; **obligatoire** s'il y en a plusieurs",
      example: "env: prod",
    },
    imagesDir: {
      type: "string",
      doc:
        "Dossier, depuis la racine du projet, où `pull` / `sync` déposent les images et pièces jointes de la page " +
        "(et les PNG des diagrammes draw.io).",
      default: "aucun : les images de la page ne sont pas téléchargées",
      example: "imagesDir: doc/img",
    },
    keywords: { type: "stringList", doc: KEYWORDS_DOC, example: "keywords: [\"déploiement\", \"comment livrer en recette\"]" },
    keywordOverrides: {
      doc:
        "Pour une entrée dossier/glob : mots-clés propres à un sous-chemin (fichier ou sous-dossier). Les `keywords` " +
        "de l'entrée restent le repli pour le reste du dossier.",
      example: "keywordOverrides:\n  - path: doc/api/clients\n    keywords: [\"clients\", \"API clients\"]",
      items: {
        doc: "Mots-clés d'un sous-chemin.",
        props: {
          path: { type: "string", required: true, doc: "Sous-chemin concerné (fichier ou dossier), depuis la racine du projet." },
          keywords: { type: "stringList", required: true, doc: KEYWORDS_DOC },
        } satisfies PropsOf<RawKeywordOverride>,
      },
      snippet: "\n  - path: ${1:doc/sous-dossier}\n    keywords: [\"${2:mot-clé}\"]",
    },
    confluence: {
      doc: "Réglages de la page Confluence publiée.",
      example: "confluence:\n  title: Guide d'installation\n  parentPageId: \"123456\"",
      props: {
        title: {
          type: "string",
          doc: "Titre de la page. Le `# Titre` en tête du `.md` prime : ce champ ne sert que si le fichier n'en a pas.",
          default: "le `# Titre` en tête du `.md`",
        },
        parentPageId: {
          type: "id",
          doc: "ID de la page Confluence sous laquelle la page est créée (le nombre de l'URL `…/pages/<ID>/…`).",
          default: "`defaultParentPageId` de l'environnement",
          example: "parentPageId: \"123456\"",
        },
        titlePrefix: {
          type: "string",
          doc: "Préfixe ajouté devant le titre publié (devant celui de chaque page pour un dossier). Penser aux guillemets pour garder l'espace final.",
          default: "aucun",
          example: "titlePrefix: \"[DRAFT] \"",
        },
      } satisfies PropsOf<NonNullable<RawDocEntry["confluence"]>>,
      snippet: "\n  title: ${1:Titre de la page}",
    },
  } satisfies PropsOf<RawDocEntry>,
};

const JIRA_ISSUES_ENTRY: ConfigField = {
  doc: "Lot de tickets Jira importés : résultat d'une requête JQL, un `.md` par ticket dans `<path>/<PROJET>/<CLÉ>.md`.",
  example: "- codocId: f3a9c1d2\n  jql: project = DEP AND updated >= -365d\n  path: jira",
  props: {
    codocId: {
      type: "id",
      doc: "Identifiant stable et unique du lot, qui le relie à son état d'import dans `codoc.lock`. Ne pas le modifier.",
      example: "codocId: f3a9c1d2",
    },
    jql: {
      type: "string",
      required: true,
      doc: "Requête JQL qui sélectionne les tickets à importer (même syntaxe que la recherche avancée Jira).",
      example: "jql: project = DEP AND updated >= -365d",
    },
    path: {
      type: "string",
      required: true,
      doc: "Dossier de destination depuis la racine du projet ; un sous-dossier par projet Jira.",
      example: "path: jira",
    },
    attachments: {
      type: "boolean",
      doc: "Télécharge les pièces jointes à côté du ticket (`attachments/<CLÉ>/`). Sinon, seuls des liens vers Jira sont écrits.",
      default: "`true`",
      example: "attachments: false",
    },
    maxAttachmentSize: {
      type: "string",
      doc: "Taille maximale d'une pièce jointe téléchargée (octets, ou `500KB`, `5MB`, `1GB`), mesurée avant compression. Au-delà, un lien vers Jira la remplace. Les fichiers sensibles (`.keystore`, `.jks`, `.p12`, `.pem`, `.key`, `.env`…) ne sont jamais téléchargés.",
      default: "`10MB`",
      example: "maxAttachmentSize: 5MB",
    },
    compressImages: {
      type: "boolean",
      doc: "Réduit les images téléchargées (PNG, JPEG, BMP, TIFF, WebP) : largeur bornée à `imageMaxWidth`, conversion en WebP. Une image que la conversion n'allège pas reste telle quelle ; GIF et SVG ne sont jamais convertis. Nécessite le module optionnel `sharp`, installé avec codoc ; sans lui, les fichiers d'origine sont gardés.",
      default: "`true`",
      example: "compressImages: false",
    },
    imageMaxWidth: {
      type: "number",
      doc: "Largeur maximale (pixels) des images réduites par `compressImages`. Les images plus étroites ne sont pas agrandies.",
      default: "`1920`",
      example: "imageMaxWidth: 1280",
    },
    imageQuality: {
      type: "number",
      doc: "Qualité WebP (1 à 100) des images réduites par `compressImages`. 80 garde des captures d'écran parfaitement lisibles.",
      default: "`80`",
      example: "imageQuality: 70",
    },
  } satisfies PropsOf<RawJiraIssuesEntry>,
};

export const CODOC_CONFIG_SCHEMA: ConfigField = {
  doc: "Configuration codoc : instances Atlassian cibles et documents synchronisés avec Confluence.",
  props: {
    atlassian: {
      required: true,
      doc: "Instances Atlassian (Confluence/Jira) cibles.",
      props: {
        environments: {
          required: true,
          valuesKey: "<clé>",
          doc:
            "Environnements Confluence, au moins un, chacun désigné par une clé libre (ex. `prod`, `recette`). " +
            "Identifiants dans `.env-codoc` : `CONFLUENCE_<CLÉ>_USERNAME` et `CONFLUENCE_<CLÉ>_API_TOKEN` (clé en majuscules).",
          example: "environments:\n  prod:\n    baseUrl: https://exemple.atlassian.net\n    spaceKey: DA",
          values: {
            doc: "Environnement Atlassian, désigné par sa clé dans `docs[].env` et dans l'option `--env` des commandes.",
            props: {
              baseUrl: {
                type: "url",
                required: true,
                doc: "URL de l'instance Confluence Cloud, sans chemin.",
                example: "baseUrl: https://exemple.atlassian.net",
              },
              spaceKey: {
                type: "string",
                required: true,
                doc: "Clé de l'espace Confluence où les pages sont publiées (visible dans l'URL `…/spaces/<CLÉ>/…`).",
                example: "spaceKey: DA",
              },
              defaultParentPageId: {
                type: "id",
                doc: "ID de la page parente des nouvelles pages de cet environnement (surchargeable par doc : `confluence.parentPageId`).",
                default: "demandé à la première publication",
                example: "defaultParentPageId: \"123456\"",
              },
            } satisfies PropsOf<RawAtlassianEnv>,
          },
          snippet: "\n  ${1:default}:\n    baseUrl: https://${2:exemple}.atlassian.net\n    spaceKey: ${3:CLE}",
        },
      },
      snippet: "\n  environments:\n    ${1:default}:\n      baseUrl: https://${2:exemple}.atlassian.net\n      spaceKey: ${3:CLE}",
    },
    docs: {
      required: true,
      doc: "Documents synchronisés : une entrée par `.md` (ou par dossier de `.md`) relié à Confluence.",
      items: DOC_ENTRY,
      snippet: "\n  - codocId: ${1:mon-doc}\n    path: ${2:doc/mon-doc.md}",
    },
    jira: {
      open: true,
      doc:
        "Jira : liens de tickets rendus en macro Jira native (statut, titre) dans les pages publiées, et import des " +
        "tickets en `.md` versionnés (`codoc jira pull`). Optionnel ; les autres clés de cette section, utilisées par " +
        "d'autres outils, sont ignorées par codoc.",
      example: "jira:\n  serverId: 1a2b3c4d-…\n  server: System Jira",
      props: {
        serverId: { type: "id", doc: "ID du lien d'application Confluence → Jira (Administration Confluence › Liens d'application)." },
        server: { type: "string", doc: "Nom du serveur Jira lié, tel qu'affiché dans Confluence.", example: "server: System Jira" },
        baseUrl: {
          type: "url",
          doc:
            "URL de l'instance Jira Cloud, sans chemin. Identifiants dans `.env-codoc` : `JIRA_USERNAME` et " +
            "`JIRA_API_TOKEN`, sinon ceux d'un environnement Confluence du même domaine.",
          default: "l'URL de l'environnement Atlassian s'il n'y en a qu'un",
          example: "baseUrl: https://exemple.atlassian.net",
        },
        issues: {
          doc: "Lots de tickets importés en lecture seule par `codoc jira pull` : un `.md` par ticket, régénéré depuis Jira.",
          items: JIRA_ISSUES_ENTRY,
          snippet: "\n  - codocId: ${1:tickets}\n    jql: ${2:project = CLE ORDER BY key}\n    path: ${3:jira}",
        },
        fields: {
          valuesKey: "<nom>",
          doc:
            "Champs personnalisés repris dans l'en-tête des tickets importés : nom choisi → id du champ Jira " +
            "(`customfield_…`, visible dans Paramètres › Tickets › Champs personnalisés).",
          example: "fields:\n  storyPoints: customfield_10016",
          values: { type: "string", doc: "Id du champ Jira (ex. `customfield_10016`)." },
        },
      } satisfies PropsOf<RawJira>,
    },
    gitlab: {
      doc: "Réécrit les liens relatifs vers du code (`../src/app.ts`) en URLs GitLab dans les pages publiées. Optionnel.",
      example: "gitlab:\n  baseUrl: https://gitlab.exemple.fr/groupe/repo\n  defaultBranch: main",
      props: {
        baseUrl: { type: "url", doc: "URL du dépôt GitLab.", example: "baseUrl: https://gitlab.exemple.fr/groupe/repo" },
        defaultBranch: {
          type: "string",
          doc: "Branche visée par les liens.",
          default: "`CI_DEFAULT_BRANCH`, sinon la branche par défaut de `origin`, sinon `main`",
        },
      } satisfies PropsOf<RawGitLab>,
    },
    autoUpdate: {
      type: "boolean",
      doc: "Vérifie au lancement des commandes interactives si une version plus récente de codoc existe et propose de l'installer (jamais en CI).",
      default: "`true`",
      example: "autoUpdate: false",
    },
  } satisfies PropsOf<RawCodocConfig>,
};
