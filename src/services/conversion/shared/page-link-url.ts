// Liens vers des pages Confluence ⇄ URL classiques.
// Pull : `<ac:link><ri:page>` → `<a href="https://…/wiki/spaces/EP/pages/123#ancre">` ; le .md garde un lien ordinaire,
// qui reste valable même si la page cible est dans un espace inaccessible.
// Publish : seules les URL du même site Atlassian dont la page est résolue (donc accessible) redeviennent des
// `<ac:link>` (lien de page avec aperçu) ; les autres restent des liens classiques.
import { PAGE_LINK_RE, pageLinkXml, PageLinkRef, xmlAttr } from "./page-link-ref.js";
import { decodeHtmlEntities, escapeAttr, escapeXml } from "./xml-escaping.js";

/** Cible d'une URL de page du site : par id, ou par espace + titre (`/display/…`) ; ancre brute éventuelle. */
export type PageUrlTarget = ({ pageId: string } | { spaceKey: string; title: string }) & { anchor?: string };

/** Page résolue (titre et espace réels), ou undefined si introuvable / inaccessible. */
export type PageResolver = (target: PageUrlTarget) => Promise<{ title: string; spaceKey: string } | undefined>;

// Caractères qui casseraient un lien markdown ; seuls ceux-ci sont encodés dans l'ancre (et décodés au publish).
const encodeUrlPart = (s: string): string => s.replace(/[ ()]/g, (c) => ({ " ": "%20", "(": "%28", ")": "%29" })[c]!);
const decodeUrlPart = (s: string): string => s.replace(/%20|%28|%29/gi, (c) => ({ "%20": " ", "%28": "(", "%29": ")" })[c.toUpperCase()]!);

/** URL de repli d'une page non résolue. Ex. `displayUrl("https://x.net", "EP", "A (b)")` → `https://x.net/wiki/display/EP/A%20%28b%29` */
export function displayUrl(baseUrl: string, spaceKey: string, title: string): string {
  return `${baseUrl.replace(/\/$/, "")}/wiki/display/${encodeURIComponent(spaceKey)}/${encodeURIComponent(title).replace(/[()]/g, (c) => (c === "(" ? "%28" : "%29"))}`;
}

/**
 * Pull : remplace chaque `<ac:link><ri:page>` par un `<a href>` vers l'URL de la page (`urlFor`, espace par défaut
 * `pageSpaceKey`). Carte (`ac:card-appearance`) → `<a data-card-appearance="inline">URL</a>` (autolien `<URL>`) ;
 * lien sans libellé → libellé = titre (ce qu'affiche Confluence).
 */
export async function pageLinksToUrls(
  xml: string,
  pageSpaceKey: string,
  urlFor: (ref: { title: string; spaceKey: string }) => Promise<string>,
): Promise<string> {
  const matches = [...xml.matchAll(PAGE_LINK_RE)];
  if (!matches.length) return xml;
  const cache = new Map<string, Promise<string>>();
  const replacements = await Promise.all(
    matches.map(async ([full, linkAttrs, pageAttrs, richBody, plainBody]) => {
      const title = xmlAttr(pageAttrs, "ri:content-title");
      if (!title) return full;
      const spaceKey = xmlAttr(pageAttrs, "ri:space-key") || pageSpaceKey;
      const key = `${spaceKey}\n${title}`;
      if (!cache.has(key)) cache.set(key, urlFor({ title, spaceKey }));
      const anchor = xmlAttr(linkAttrs, "ac:anchor");
      const url = `${await cache.get(key)!}${anchor ? `#${encodeUrlPart(anchor)}` : ""}`;
      if (xmlAttr(linkAttrs, "ac:card-appearance")) {
        return `<a href="${escapeAttr(url)}" data-card-appearance="inline">${escapeXml(url)}</a>`;
      }
      const body = plainBody !== undefined ? escapeXml(plainBody) : (richBody ?? "");
      return `<a href="${escapeAttr(url)}">${body.trim() ? body : escapeXml(title)}</a>`;
    }),
  );
  let i = 0;
  return xml.replace(PAGE_LINK_RE, () => replacements[i++]);
}

/**
 * URL d'une page du site `baseUrl` → cible, undefined pour toute autre URL.
 * Formes reconnues : `/wiki/spaces/KEY/pages/ID[/…]`, `/wiki/pages/viewpage.action?pageId=ID`, `/wiki/display/KEY/Titre`.
 * Ex. `parsePageUrl("https://x.net/wiki/spaces/EP/pages/42/Titre#A", "https://x.net")` → `{pageId: "42", anchor: "A"}`
 */
export function parsePageUrl(href: string, baseUrl: string): PageUrlTarget | undefined {
  const wiki = `${baseUrl.replace(/\/$/, "")}/wiki/`;
  if (!href.toLowerCase().startsWith(wiki.toLowerCase())) return undefined;
  const [pathAndQuery, fragment] = splitOnce(href.slice(wiki.length), "#");
  const [rest, query] = splitOnce(pathAndQuery, "?");
  const anchor = fragment ? { anchor: decodeUrlPart(fragment) } : {};
  const byId = rest.match(/^spaces\/[^/]+\/pages\/(\d+)(?:\/[^/]*)?\/?$/)?.[1] ??
    (/^pages\/viewpage\.action$/.test(rest) ? query?.match(/(?:^|&)pageId=(\d+)(?:&|$)/)?.[1] : undefined);
  if (byId) return { pageId: byId, ...anchor };
  const display = rest.match(/^display\/([^/]+)\/([^/]+)\/?$/);
  if (!display) return undefined;
  try {
    const decode = (s: string) => decodeURIComponent(s.replace(/\+/g, " "));
    return { spaceKey: decode(display[1]), title: decode(display[2]), ...anchor };
  } catch {
    return undefined;
  }
}

function splitOnce(s: string, sep: string): [string, string | undefined] {
  const i = s.indexOf(sep);
  return i < 0 ? [s, undefined] : [s.slice(0, i), s.slice(i + 1)];
}

const ANCHOR_RE = /<a\b([^>]*)>([\s\S]*?)<\/a>/g;

/** Lien `<a>` réécrivable en lien de page : sans apparence de carte, ou carte inline. */
interface PageAnchor {
  full: string;
  href: string;
  body: string;
  /** Texte vide ou égal à l'URL (autolien, carte inline) : publié en carte. */
  isCard: boolean;
}

/** Applique `rewrite` à chaque `<a href>` réécrivable de `xml`, hors sections CDATA. */
function rewriteAnchors(xml: string, rewrite: (anchor: PageAnchor) => string): string {
  const parts = xml.split(/(<!\[CDATA\[[\s\S]*?\]\]>)/);
  for (let p = 0; p < parts.length; p += 2) {
    parts[p] = parts[p].replace(ANCHOR_RE, (full, attrs: string, body: string) => {
      const href = xmlAttr(attrs, "href");
      const appearance = xmlAttr(attrs, "data-card-appearance");
      if (!href || (appearance && appearance !== "inline")) return full;
      const text = decodeHtmlEntities(body.replace(/<[^>]*>/g, "")).trim();
      return rewrite({ full, href, body, isCard: !text || text === href });
    });
  }
  return parts.join("");
}

const pageLink = (ref: PageLinkRef, a: PageAnchor): string =>
  a.isCard ? pageLinkXml({ ...ref, card: "inline" }, "") : pageLinkXml(ref, a.body);

/**
 * Publish : `<a href>` vers une page du site `baseUrl` résolue par `resolve` → `<ac:link>` (hors sections CDATA).
 * Lien dont le texte est l'URL (autolien, carte inline) ou vide → carte inline ; sinon lien avec son libellé.
 * Page non résolue (supprimée, espace inaccessible) ou carte bloc/intégrée → lien laissé tel quel.
 */
export async function urlsToPageLinks(xml: string, baseUrl: string, resolve: PageResolver): Promise<string> {
  const keyOf = (t: NonNullable<ReturnType<typeof parsePageUrl>>) => ("pageId" in t ? t.pageId : `${t.spaceKey}\n${t.title}`);
  const pending = new Map<string, ReturnType<PageResolver>>();
  rewriteAnchors(xml, (a) => {
    const target = parsePageUrl(a.href, baseUrl);
    if (target && !pending.has(keyOf(target))) pending.set(keyOf(target), resolve(target).catch(() => undefined));
    return a.full;
  });
  if (!pending.size) return xml;
  const pages = new Map(await Promise.all([...pending].map(async ([key, page]) => [key, await page] as const)));
  return rewriteAnchors(xml, (a) => {
    const target = parsePageUrl(a.href, baseUrl);
    const page = target && pages.get(keyOf(target));
    if (!target || !page) return a.full;
    return pageLink({ title: page.title, spaceKey: page.spaceKey, ...(target.anchor ? { anchor: target.anchor } : {}) }, a);
  });
}

/** Nouvelle cible d'une URL de page : autre URL (ancre comprise) ou page désignée par espace + titre. */
export type PageRelocation = { url: string } | { ref: PageLinkRef };

/**
 * Publish : `<a href>` dont `relocate` donne une nouvelle cible (ex. page du même lot publiée sur un autre
 * environnement ou sous un autre préfixe) → lien vers celle-ci ; les autres liens restent tels quels (hors CDATA).
 * Lien dont le texte est l'URL (autolien, carte inline) ou vide → carte ; sinon le libellé est gardé.
 * Ex. `relocatePageUrls('<a href="https://a.net/wiki/spaces/A/pages/1">x</a>', () => ({ref: {title: "T", spaceKey: "B"}}))`
 * → `<ac:link><ri:page ri:space-key="B" ri:content-title="T" /><ac:link-body>x</ac:link-body></ac:link>`
 */
export function relocatePageUrls(xml: string, relocate: (href: string) => PageRelocation | undefined): string {
  return rewriteAnchors(xml, (a) => {
    const target = relocate(a.href);
    if (!target) return a.full;
    if ("ref" in target) return pageLink(target.ref, a);
    const card = a.isCard ? ` data-card-appearance="inline"` : "";
    return `<a href="${escapeAttr(target.url)}"${card}>${a.isCard ? escapeXml(target.url) : a.body}</a>`;
  });
}
