import { log } from "../../log/logger.js";
import { userAccountIds } from "../shared/user-mentions.js";
import { convertDrawioBlocksToImages, DrawioAttachmentFetcher } from "./diagrams/drawio-diagrams.js";
import { preprocessStorage } from "./preprocess/preprocess.js";
import { buildTurndown, resolveLineStartEscapes } from "./turndown.js";

export { preprocessStorage } from "./preprocess/preprocess.js";

// Une ligne par `<tr>`. Les lignes ajoutées reprennent le préfixe de la ligne du `<table>` : `> ` d'une citation
// (panneau, bloc dépliable), retrait d'un élément de liste. Sans lui, la citation se fermerait au milieu du tableau.
// Ex. `"> <table><tr><td>a</td></tr></table>"` → `"> <table>\n> <tr><td>a</td></tr>\n> </table>"`
function formatTableBlocks(md: string): string {
  return md.replace(/<table[\s\S]*?<\/table>/g, (table: string, offset: number) => {
    const lead = md.slice(md.lastIndexOf("\n", offset - 1) + 1, offset);
    const m = lead.match(/^([ \t>]*)((?:[-*+]|\d+[.)])[ \t]+)?$/);
    const prefix = m ? m[1] + " ".repeat(m[2]?.length ?? 0) : "";
    // Lignes intérieures déjà préfixées (panneau dans une cellule) : préfixe retiré, puis remis sur toutes les lignes.
    const blank = prefix.trimEnd();
    const bare = prefix
      ? table
          .split("\n")
          .map((line, i) => (i === 0 ? line : line.startsWith(prefix) ? line.slice(prefix.length) : line === blank ? "" : line))
          .join("\n")
      : table;
    const formatted = bare
      .replace(/(<table[^>]*>)\s*(<colgroup>|<thead>|<tbody>|<tr>)/g, "$1\n$2")
      .replace(/<\/colgroup>\s*(<thead>|<tbody>|<tr>)/g, "</colgroup>\n$1")
      .replace(/(<thead>|<tbody>)\s*<tr>/g, "$1\n<tr>")
      .replace(/<\/tr>\s*<tr>/g, "</tr>\n<tr>")
      .replace(/<\/tr>\s*(<\/thead>|<\/tbody>|<\/table>)/g, "</tr>\n$1")
      .replace(/<\/thead>\s*<tbody>/g, "</thead>\n<tbody>")
      .replace(/<\/(thead|tbody)>\s*<\/table>/g, "</$1>\n</table>");
    return prefix ? formatted.replace(/\n(.?)/g, (_, c: string) => `\n${c ? prefix : blank}${c}`) : formatted;
  });
}

// Lignes faites seulement d'espaces (ou des `>` d'une citation), laissées par Turndown dans les listes aérées :
// vidées, car un publish → pull ne les reproduit pas. Blocs de code délimités épargnés.
// Ex. `"-   un\n    \n    suite"` → `"-   un\n\n    suite"`
function trimBlankLines(md: string): string {
  let fence: string | undefined;
  return md
    .split("\n")
    .map((line) => {
      const marker = line.match(/^[\s>]*(`{3,}|~{3,})(.*)$/);
      if (marker && !fence) fence = marker[1];
      else if (marker && marker[1][0] === fence?.[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = undefined;
      else if (!fence && /^[\s>]*$/.test(line)) return line.trimEnd();
      return line;
    })
    .join("\n");
}

/**
 * @param userNames accountId → nom affiché des mentions utilisateur. Id absent : libellé « Utilisateur inconnu ».
 */
export function confluenceStorageToMarkdown(
  storageXml: string,
  imgRelPath?: string,
  baseUrl?: string,
  userNames?: ReadonlyMap<string, string>,
): string {
  const html = preprocessStorage(storageXml, imgRelPath, baseUrl, userNames); // Etape 1 : Storage Format → HTML (prétraitement des macros, etc.)
  return formatTableBlocks(trimBlankLines(resolveLineStartEscapes(buildTurndown().turndown(html)).trim())); // Etape 2 : HTML → Markdown (Turndown + règles Confluence)
}

/** Résout le nom affiché d'un utilisateur Confluence (I/O réseau injectée). `undefined` : inconnu. */
export type UserNameFetcher = (accountId: string) => Promise<string | undefined>;

export interface MarkdownPageOptions {
  /** Télécharge le contenu texte d'une pièce jointe .drawio (I/O réseau injectée). */
  fetchAttachment: DrawioAttachmentFetcher;
  /** Résout les noms des mentions utilisateur. Sans valeur : toutes les mentions sont « Utilisateur inconnu ». */
  fetchUserName?: UserNameFetcher;
  /** Dossier d'images (chemin absolu) où enregistrer les diagrammes draw.io rendus en PNG. Sans valeur : diagrammes non convertis (préservés tels quels). */
  imagesDir?: string;
  /** Chemin relatif vers le dossier d'images, vu depuis le .md. */
  imgRelPath?: string;
  /** Domaine Confluence (sert à reconstruire les liens Jira). */
  baseUrl?: string;
}

// Un appel par accountId distinct, en parallèle. Un échec n'interrompt pas le pull : avertissement + id omis.
async function resolveUserNames(
  storageXml: string,
  fetchUserName: UserNameFetcher | undefined,
): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  if (!fetchUserName) return names;
  const ids = userAccountIds(storageXml);
  const results = await Promise.allSettled(ids.map((id) => fetchUserName(id)));
  results.forEach((result, i) => {
    const name = result.status === "fulfilled" ? result.value?.trim() : undefined;
    if (name) names.set(ids[i], name);
    else {
      const reason = result.status === "rejected" ? ` (${String(result.reason?.message ?? result.reason)})` : "";
      log.warning4(`Mention utilisateur ${ids[i]} : nom introuvable${reason}, rendue « Utilisateur inconnu ».`);
    }
  });
  return names;
}

/** Sens pull : page Confluence (Storage Format + pièces jointes) → Markdown. */
export async function renderMarkdown(
  storageXml: string,
  options: MarkdownPageOptions,
): Promise<string> {
  const [withImages, userNames] = await Promise.all([
    convertDrawioBlocksToImages(storageXml, options.fetchAttachment, options.imagesDir, options.imgRelPath),
    resolveUserNames(storageXml, options.fetchUserName),
  ]);
  return confluenceStorageToMarkdown(withImages, options.imgRelPath, options.baseUrl, userNames);
}
