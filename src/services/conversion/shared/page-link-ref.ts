// Lien vers une page Confluence (`<ac:link>` + `<ri:page>`) ⇄ href markdown `confluence-page:` porteur de sa cible.
// Forme : `confluence-page:[//<espace>/]<titre>[?card=<apparence>][#<ancre>]`, écrite entre `<…>` dans le .md
// (le titre contient souvent espaces et crochets). Ex. `[la spec](<confluence-page://EP/SOLU [DEP-7] Spec#Contexte>)`
import { decodeHtmlEntities, escapeAttr } from "./xml-escaping.js";

export const PAGE_LINK_SCHEME = "confluence-page:";

/** `<ac:link>` vers une page : attributs du lien, de `<ri:page>`, corps riche ou texte brut. */
export const PAGE_LINK_RE =
  /<ac:link\b([^>]*)>\s*<ri:page\b([^>]*?)\/?>(?:\s*<\/ri:page>)?\s*(?:<ac:link-body>([\s\S]*?)<\/ac:link-body>|<ac:plain-text-link-body><!\[CDATA\[([\s\S]*?)\]\]><\/ac:plain-text-link-body>)?\s*<\/ac:link>/g;
/** Valeur décodée de l'attribut `name` dans une liste d'attributs XML. */
export const xmlAttr = (attrs: string, name: string): string | undefined => {
  const v = attrs.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];
  return v === undefined ? undefined : decodeHtmlEntities(v);
};

export interface PageLinkRef {
  title: string;
  spaceKey?: string;
  /** Ancre telle que stockée par Confluence (déjà encodée, ex. `Modif-de-l'%C3%A9cran`) : jamais décodée. */
  anchor?: string;
  /** `ac:card-appearance` (ex. `inline`). */
  card?: string;
}

// Caractères du titre qui délimitent le href (ou le cassent dans `<…>`) ; l'ancre, en dernier, reste brute.
const TITLE_ESCAPES: Record<string, string> = { "%": "%25", "?": "%3F", "#": "%23", "<": "%3C", ">": "%3E", "\\": "%5C" };
// Toute séquence `%XX` du titre est décodée (`%` littéral écrit `%25`) : `[x](confluence-page:Mon%20titre)` marche aussi.
const decodePercents = (s: string): string =>
  s.replace(/(?:%[0-9a-f]{2})+/gi, (seq) => {
    try {
      return decodeURIComponent(seq);
    } catch {
      return seq;
    }
  });

/** Ex. `{title: "A ? B", spaceKey: "EP", anchor: "x"}` → `confluence-page://EP/A %3F B#x` */
export function formatPageHref(ref: PageLinkRef): string {
  const title = ref.title.replace(/[%?#<>\\]/g, (c) => TITLE_ESCAPES[c]);
  return `${PAGE_LINK_SCHEME}${ref.spaceKey ? `//${ref.spaceKey}/` : ""}${title}${ref.card ? `?card=${ref.card}` : ""}${ref.anchor ? `#${ref.anchor}` : ""}`;
}

/** Inverse de {@link formatPageHref} ; undefined si `href` n'est pas un lien de page. */
export function parsePageHref(href: string): PageLinkRef | undefined {
  const m = href.trim().match(/^confluence-page:(?:\/\/([^/?#]*)\/)?([^?#]*)(?:\?([^#]*))?(?:#(.*))?$/i);
  if (!m?.[2]) return undefined;
  const card = m[3]?.match(/(?:^|&)card=([^&]*)/)?.[1];
  return {
    title: decodePercents(m[2]),
    ...(m[1] ? { spaceKey: m[1] } : {}),
    ...(m[4] ? { anchor: m[4] } : {}),
    ...(card ? { card } : {}),
  };
}

/** `<ri:page>` désignant la page (espace omis : celui de la page qui la référence). */
export function pageRefXml(ref: PageLinkRef): string {
  const space = ref.spaceKey ? ` ri:space-key="${escapeAttr(ref.spaceKey)}"` : "";
  return `<ri:page${space} ri:content-title="${escapeAttr(ref.title)}" />`;
}

/** XML Storage Format du lien ; corps omis si le libellé est vide (Confluence affiche alors le titre). */
export function pageLinkXml(ref: PageLinkRef, bodyHtml: string): string {
  const linkAttrs = [
    ref.card ? ` ac:card-appearance="${escapeAttr(ref.card)}"` : "",
    ref.anchor ? ` ac:anchor="${escapeAttr(ref.anchor)}"` : "",
  ].join("");
  const body = bodyHtml.trim() ? `<ac:link-body>${bodyHtml}</ac:link-body>` : "";
  return `<ac:link${linkAttrs}>${pageRefXml(ref)}${body}</ac:link>`;
}

/**
 * Image jointe à une autre page : `<ri:attachment>` contenant le `<ri:page>` source (`src` = fichier local téléchargé).
 * Ex. `crossPageImageXml("a.png", {title: "P"})` → `<ac:image><ri:attachment ri:filename="a.png"><ri:page ri:content-title="P" /></ri:attachment></ac:image>`
 */
export function crossPageImageXml(filename: string, ref: PageLinkRef, openTag = "<ac:image>"): string {
  return `${openTag}<ri:attachment ri:filename="${escapeAttr(filename)}">${pageRefXml(ref)}</ri:attachment></ac:image>`;
}

/**
 * Redirige les liens `<ac:link>` de l'espace `spaceKey` (ou sans espace) dont le titre est dans `titles` vers le titre
 * publié (ex. préfixé au publish) : sinon la carte pointe vers l'ancien titre. Titres bruts (non échappés).
 * Ex. `retargetPageLinks('<ac:link><ri:page ri:content-title="A" /></ac:link>', new Map([["A", "[X] A"]]))`
 * → `<ac:link><ri:page ri:content-title="[X] A" /></ac:link>`
 */
export function retargetPageLinks(xml: string, titles: Map<string, string>, spaceKey?: string): string {
  if (!titles.size) return xml;
  return xml.replace(
    /(<ac:link\b[^>]*>\s*<ri:page\b(?: ri:space-key="([^"]*)")? ri:content-title=")([^"]*)"/g,
    (full, head: string, space: string | undefined, title: string) => {
      if (space !== undefined && decodeHtmlEntities(space) !== spaceKey) return full;
      const target = titles.get(decodeHtmlEntities(title));
      return target ? `${head}${escapeAttr(target)}"` : full;
    },
  );
}
