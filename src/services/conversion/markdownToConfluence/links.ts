import path from "node:path";

import { escapeXml, escapeAttr, escapeCdata } from "../shared/xml-escaping.js";
import { structuredMacro } from "../shared/confluence-macro-builder.js";
import { classifyAttachment, localAttachmentNames } from "../shared/image-attachments.js";
import { JIRA_KEY_RE } from "../shared/jira.js";
import { toGitlabFileUrl } from "../shared/gitlab-url.js";
import { resolveConfluencePageLink } from "../shared/confluence-page-link.js";
import { pageLinkXml, parsePageHref } from "../shared/page-link-ref.js";
import { conversionOptions } from "./conversion-state.js";

// Résout un href de lien Markdown : un .md local publié gagne (page Confluence cible), sinon URL
// GitLab - dérive aussi #Lxx depuis un title `"L42"` (uniquement pertinent pour le repli GitLab).
function resolveHref(href: string, title?: string | null): string {
  if (/^https?:\/\/|^mailto:|^#/.test(href)) return href;

  const sourceFile = conversionOptions().sourceFile;
  if (!sourceFile) return href;

  const mdUrl = resolveConfluencePageLink(href, sourceFile, conversionOptions().resolveMdLink);
  if (mdUrl) return mdUrl;

  // Ajoute le fragment #Lxx dérivé du title si l'href n'en a pas déjà un.
  let withFragment = href;
  if (!href.includes("#") && title) {
    const lineMatch = title.match(/^L(\d+)$/);
    if (lineMatch) withFragment = `${href}#L${lineMatch[1]}`;
  }

  return toGitlabFileUrl(withFragment, sourceFile, conversionOptions().gitlab);
}

// Lien vers un fichier non-image du dossier d'images (forme écrite au pull par renderAttachmentTag) → pièce jointe.
// Le libellé porte le nom d'origine quand le nom local en est la version assainie (media cards `cdn?…`, noms tronqués).
// Libellé distinct du nom (forme écrite au pull par renderAttachmentLink) → lien `<ac:link>` vers la pièce jointe.
// Ex. `[doc.pdf](../img/doc.pdf)` → macro view-file ; `[3f2a…](../img/3f2a…)` (media card sans extension) → `<ac:image>` ;
// `[la spec](../img/doc.pdf)` → `<ac:link><ri:attachment ri:filename="doc.pdf" /><ac:plain-text-link-body>…`
function attachmentLink(href: string, text: string, labelHtml: string): string | undefined {
  const dir = conversionOptions().imgRelPath;
  if (dir === undefined || /^[a-z][\w+.-]*:|^[#/]/i.test(href)) return undefined;
  const slash = href.lastIndexOf("/");
  // Dossier d'images ou l'un de ses sous-dossiers (le pull d'un dossier y range les pièces jointes par page).
  const hrefDir = path.posix.normalize(href.slice(0, slash + 1) || "./");
  const imgDir = path.posix.normalize(`${dir || "."}/`);
  if (!(imgDir === "./" ? !hrefDir.startsWith("../") : hrefDir.startsWith(imgDir))) return undefined;
  const local = href.slice(slash + 1);
  const label = text.replace(/\\([!-/:-@[-`{-~])/g, "$1").trim();
  const filename = label && localAttachmentNames(label).includes(local) ? label : local;
  if (/\.md$/i.test(filename) || classifyAttachment(filename) !== "other") return undefined;
  const ref = `<ri:attachment ri:filename="${escapeAttr(filename)}" />`;
  if (label && label !== filename) {
    const body = /</.test(labelHtml)
      ? `<ac:link-body>${labelHtml}</ac:link-body>`
      : `<ac:plain-text-link-body><![CDATA[${escapeCdata(label)}]]></ac:plain-text-link-body>`;
    return `<ac:link>${ref}${body}</ac:link>`;
  }
  if (!/\.[a-z0-9]{1,5}$/i.test(filename)) return `<ac:image>${ref}</ac:image>`;
  return `<ac:structured-macro ac:name="view-file" ac:schema-version="1"><ac:parameter ac:name="name">${ref}</ac:parameter></ac:structured-macro>`;
}

// Ticket Jira → macro jira (sans config serverId/server, repli sur un lien HTML simple).
// Ticket d'un autre site Atlassian (ex. publié sur un autre environnement) : carte Confluence sur l'URL gardée telle
// quelle, sinon la macro (clé seule) pointerait vers le Jira du site cible.
export function buildJiraMacro(key: string, href: string): string {
  const jira = conversionOptions().jira;
  if (!isSameSite(href, conversionOptions().siteUrl)) {
    return `<a href="${escapeAttr(href)}" data-card-appearance="inline">${escapeXml(key)}</a>`;
  }
  if (!jira?.serverId && !jira?.server) {
    return `<a href="${escapeAttr(href)}">${escapeXml(key)}</a>`;
  }
  const params: Array<[string, string]> = [["key", escapeXml(key)]];
  if (jira.serverId) params.push(["serverId", escapeXml(jira.serverId)]);
  if (jira.server) params.push(["server", escapeXml(jira.server)]);
  return structuredMacro("jira", { schemaVersion: true, params });
}

// `user:<accountId>` → mention Confluence Cloud (cf. `resolveStaticRoleMentions` /
// `resolveTicketRoleMentions`, qui génèrent ce lien pour matérialiser un membre référent -
// ex. `[@Jean Dupont](user:5b10ac8d82e05b22cc7d4ef5)`). Cloud identifie les comptes par un
// accountId opaque, pas par un username (retiré côté Atlassian pour des raisons RGPD).
const USER_MENTION_SCHEME = "user:";

/** Mention Confluence Cloud (le libellé est ignoré : Confluence affiche le nom courant du compte). */
export function buildUserMention(accountId: string): string {
  return `<ac:link><ri:user ri:account-id="${escapeAttr(accountId)}" /></ac:link>`;
}

// Lien Markdown → forme Storage Format adaptée : carte Jira, macro jira, mention utilisateur, ou ancre simple.
export function emitConfluenceLink(
  rawHref: string,
  detectText: string,
  labelHtml: string,
  title?: string | null,
  /** Lien externe affiché en carte dans le texte (smart link, autolien `<url>` au pull). */
  card = false,
): string {
  if (detectText.includes("Tableau Jira")) {
    return `<a href="${escapeAttr(resolveHref(rawHref, title))}" data-card-appearance="block"></a>`;
  }
  if (JIRA_KEY_RE.test(detectText.trim()) && /\/browse\//i.test(rawHref)) {
    return buildJiraMacro(detectText.trim(), rawHref);
  }
  if (rawHref.toLowerCase().startsWith(USER_MENTION_SCHEME)) {
    return buildUserMention(rawHref.slice(USER_MENTION_SCHEME.length));
  }
  const page = parsePageHref(rawHref);
  if (page) return pageLinkXml(page, labelHtml);
  const attachment = attachmentLink(rawHref, detectText, labelHtml);
  if (attachment) return attachment;
  const cardAttr = card ? ` data-card-appearance="inline"` : "";
  return `<a href="${escapeAttr(resolveHref(rawHref, title))}"${cardAttr}>${labelHtml}</a>`;
}

/** `href` sur le site `siteUrl` (même hôte) ; vrai si le site cible est inconnu. Ex. `("https://a.net/browse/X", "https://b.net")` → false */
function isSameSite(href: string, siteUrl?: string): boolean {
  if (!siteUrl) return true;
  try {
    return new URL(href).host.toLowerCase() === new URL(siteUrl).host.toLowerCase();
  } catch {
    return true;
  }
}
