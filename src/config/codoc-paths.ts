import os from "node:os";
import path from "node:path";

export const PROJECT_ROOT = process.cwd();

export const CONFIG_PATH = path.join(PROJECT_ROOT, "codoc.yaml");

export const STATE_FILE = path.join(PROJECT_ROOT, "codoc.lock");

export const ENV_FILE = path.join(PROJECT_ROOT, ".env");

export const CODOC_ENV_FILE = path.join(PROJECT_ROOT, ".env-codoc");

export const USER_ENV_FILE = path.join(os.homedir(), ".env-codoc");

/** Index pour les agents IA (doc, tickets), relatif à la racine : hors des dossiers de doc, entièrement possédé par codoc. */
export const INDEX_DIR_REL = ".codoc/index";

/** Fichiers de travail des conflits de merge du sync (un dossier par doc), retirés une fois les conflits résolus. */
export const MERGE_CONFLICTS_DIR = path.join(PROJECT_ROOT, ".codoc", "merge-conflicts");
