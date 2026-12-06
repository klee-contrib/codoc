// Description de codoc.yaml (champs, types, rôle) : source unique de l'aide à la saisie de l'extension
// VS Code (complétion, survol, diagnostics). Chaque `props` est vérifié contre `RawCodocConfig`
// (codoc-config-raw.ts) : un champ ajouté ou retiré d'un côté seulement fait échouer le typecheck.

import type {
  RawAtlassianEnv,
  RawCodocConfig,
  RawDocEntry,
  RawDrawio,
  RawGitLab,
  RawJira,
  RawKeywordOverride,
} from "./codoc-config-raw.js";
import { MAINTAINED_IN, type MaintainedIn } from "../types/codoc-types.js";

export type ConfigValueType = "string" | "number" | "boolean" | "id" | "url" | "stringList";

export interface ConfigField {
  /** Explication affichée au survol et dans la complétion (markdown). */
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
  both: "Modifiable dans le code **et** dans Confluence ; `codoc sync` fusionne les deux côtés.",
  code: "Source dans le dépôt : le `.md` est publié sur Confluence.",
  confluence: "Source dans Confluence : la page est rapatriée en `.md`.",
};

const KEYWORDS_DOC = "Mots-clés de routage (chaîne ou liste) : alimentent `codoc-agent.md` pour orienter l'agent vers ce document.";

const DOC_ENTRY: ConfigField = {
  doc: "Document synchronisé entre le dépôt et une page Confluence.",
  props: {
    codocId: {
      type: "id",
      required: true,
      doc: "Identifiant stable et **unique** qui relie l'entrée à `codoc.lock`. Ne jamais le réutiliser ni le modifier.",
    },
    path: {
      type: "string",
      required: true,
      doc: "Chemin du `.md` depuis la racine du projet, ou dossier/glob terminé par `/*` ou `/**` (une page par fichier).",
    },
    maintainedIn: {
      type: "string",
      doc: "Où la doc est modifiée. Absent = `both`.",
      strictEnum: true,
      enum: MAINTAINED_IN.map((value) => ({ value, doc: MAINTAINED_IN_DOC[value] })),
    },
    env: {
      type: "string",
      doc: "Clé de l'environnement Atlassian cible (`atlassian.environments.<clé>`). Obligatoire s'il y en a plusieurs.",
    },
    imagesDir: { type: "string", doc: "Dossier des images de la page, relatif au `.md`. Défaut : `img`." },
    keywords: { type: "stringList", doc: KEYWORDS_DOC },
    keywordOverrides: {
      doc: "Pour une entrée dossier/glob : mots-clés propres à un sous-chemin ; `keywords` reste le repli.",
      items: {
        doc: "Mots-clés d'un sous-chemin.",
        props: {
          path: { type: "string", required: true, doc: "Sous-chemin concerné (fichier ou dossier)." },
          keywords: { type: "stringList", required: true, doc: KEYWORDS_DOC },
        } satisfies PropsOf<RawKeywordOverride>,
      },
      snippet: "\n  - path: ${1:doc/sous-dossier}\n    keywords: [\"${2:mot-clé}\"]",
    },
    confluence: {
      doc: "Réglages de la page Confluence.",
      props: {
        title: { type: "string", doc: "Titre de la page si le `.md` n'a pas de `# Titre` en tête (le H1 de tête prime)." },
        parentPageId: { type: "id", doc: "ID de la page parente ; surcharge `defaultParentPageId` de l'environnement." },
        titlePrefix: { type: "string", doc: "Préfixe ajouté au titre publié (ex. `\"[DRAFT] \"`)." },
      } satisfies PropsOf<NonNullable<RawDocEntry["confluence"]>>,
      snippet: "\n  title: ${1:Titre de la page}",
    },
  } satisfies PropsOf<RawDocEntry>,
};

export const CODOC_CONFIG_SCHEMA: ConfigField = {
  doc: "Configuration codoc.",
  props: {
    atlassian: {
      required: true,
      doc: "Instances Atlassian (Confluence/Jira) cibles.",
      props: {
        environments: {
          required: true,
          valuesKey: "<clé>",
          doc:
            "Environnements, au moins un. Identifiants dans `.env-codoc` : `CONFLUENCE_<CLÉ>_USERNAME` et " +
            "`CONFLUENCE_<CLÉ>_API_TOKEN` (clé en majuscules).",
          values: {
            doc: "Environnement Atlassian, désigné par sa clé dans `docs[].env`.",
            props: {
              baseUrl: { type: "url", required: true, doc: "URL de l'instance Confluence Cloud (ex. `https://exemple.atlassian.net`)." },
              spaceKey: { type: "string", required: true, doc: "Clé de l'espace Confluence cible (ex. `DA`)." },
              defaultParentPageId: { type: "id", doc: "ID de la page parente par défaut des nouvelles pages." },
            } satisfies PropsOf<RawAtlassianEnv>,
          },
          snippet: "\n  ${1:default}:\n    baseUrl: https://${2:exemple}.atlassian.net\n    spaceKey: ${3:CLE}",
        },
      },
      snippet: "\n  environments:\n    ${1:default}:\n      baseUrl: https://${2:exemple}.atlassian.net\n      spaceKey: ${3:CLE}",
    },
    docs: {
      required: true,
      doc: "Documents synchronisés.",
      items: DOC_ENTRY,
      snippet: "\n  - codocId: ${1:mon-doc}\n    path: ${2:doc/mon-doc.md}",
    },
    jira: {
      open: true,
      doc: "Liens de tickets Jira rendus en macro Jira native dans les pages publiées (optionnel). Les autres clés de cette section sont ignorées par codoc.",
      props: {
        serverId: { type: "id", doc: "ID du serveur Jira lié à Confluence (application link)." },
        server: { type: "string", doc: "Nom du serveur Jira (ex. `System Jira`)." },
      } satisfies PropsOf<RawJira>,
    },
    drawio: {
      doc: "Diagrammes draw.io générés depuis les blocs ```` ```mermaid ```` (optionnel).",
      props: {
        macroName: { type: "string", doc: "Nom de la macro draw.io. Défaut : `drawio`." },
        width: { type: "number", doc: "Largeur des diagrammes, en pixels." },
      } satisfies PropsOf<RawDrawio>,
    },
    gitlab: {
      doc: "Réécrit les liens vers du code en URLs GitLab dans les pages publiées (optionnel).",
      props: {
        baseUrl: { type: "url", doc: "URL du dépôt GitLab (ex. `https://gitlab.exemple.fr/groupe/repo`)." },
        defaultBranch: { type: "string", doc: "Branche cible des liens. Ex. `main`." },
      } satisfies PropsOf<RawGitLab>,
    },
    autoUpdate: {
      type: "boolean",
      doc: "`false` désactive la vérification d'une nouvelle version de codoc au lancement des commandes.",
    },
    mergeTool: {
      type: "string",
      doc:
        "Outil de résolution des conflits du `sync` (docs `both`) : `vscode`, `kiro`, `idea`, `none` ou commande avec " +
        "`$BASE $LOCAL $REMOTE $MERGED`. Surchargé par `CODOC_MERGE_TOOL`. Par défaut : l'IDE dont le terminal lance codoc.",
      enum: [
        { value: "vscode", doc: "Éditeur de merge de VS Code (`code --merge`), aperçu codoc via l'extension." },
        { value: "kiro", doc: "Éditeur de merge de Kiro (`kiro --merge`), aperçu codoc via l'extension." },
        { value: "idea", doc: "Outil de merge d'IntelliJ IDEA." },
        { value: "none", doc: "Édition manuelle des marqueurs de conflit." },
      ],
    },
  } satisfies PropsOf<RawCodocConfig>,
};
