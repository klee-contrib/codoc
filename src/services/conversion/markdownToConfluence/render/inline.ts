import { Token, Tokens } from "marked";

import { escapeXml, escapeAttr } from "../../shared/xml-escaping.js";
import { crossPageImageXml, parsePageHref } from "../../shared/page-link-ref.js";
import { acImageOpenTag, attachmentNameForImage, captionXml } from "../../shared/image-attachments.js";
import { emitConfluenceLink } from "../links.js";
import { sanitizeRawHtml } from "../raw-html/raw-html.js";
import { log } from "../../../log/logger.js";

/** Décode les entités produites par marked. */
function decodeMarked(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
}

/** Décode les entités produites par marked puis ré-échappe pour le XML Confluence. */
export function fromMarked(text: string): string {
  return escapeXml(decodeMarked(text));
}

export function renderInline(tokens: readonly Token[] | undefined): string {
  return tokens ? tokens.map(renderInlineToken).join("") : "";
}

export function renderInlineToken(token: Token): string {
  switch (token.type) {
    case "text": {
      const t = token as Tokens.Text;
      return t.tokens?.length ? renderInline(t.tokens) : fromMarked(t.text);
    }
    case "escape":
      return fromMarked((token as Tokens.Escape).text);
    case "codespan":
      return `<code>${fromMarked((token as Tokens.Codespan).text)}</code>`;
    case "html":
      return sanitizeRawHtml((token as Tokens.HTML).text);
    case "br":
      return "<br/>";
    case "strong":
      return `<strong>${renderInline((token as Tokens.Strong).tokens)}</strong>`;
    case "em":
      return `<em>${renderInline((token as Tokens.Em).tokens)}</em>`;
    case "del":
      return `<del>${renderInline((token as Tokens.Del).tokens)}</del>`;
    case "link":
      return renderLink(token as Tokens.Link);
    case "image":
      return renderInlineImage(token as Tokens.Image);
    default:
      log.warning0(`Unsupported inline token: ${token.type}`);
      return "";
  }
}

function renderLink(token: Tokens.Link): string {
  const labelHtml = token.tokens ? renderInline(token.tokens) : fromMarked(token.text);
  // Autolien `<…>` ou URL nue : href et texte déjà échappés par marked (`&` → `&amp;`), décodés pour ne pas l'être deux fois.
  // Ex. `<https://x.io/?a=1&b=2>` → href `https://x.io/?a=1&b=2`
  const auto = !token.raw.startsWith("[");
  const [href, text] = auto ? [decodeMarked(token.href), decodeMarked(token.text)] : [token.href, token.text];
  // Autolien `<https://…>` (pas une URL nue) : carte dans le texte, comme au pull (cf. règle turndown inline-card).
  const card = token.raw.startsWith("<") && text === href && /^https?:\/\//.test(href);
  return emitConfluenceLink(href, text, labelHtml, token.title, card);
}

/**
 * Image markdown → `<ac:image>`. Image bloc (seule dans son paragraphe) : centrée ; sinon dans le texte (`ac:inline`).
 * Ex. `![a.png](img/a.png)` en bloc → `<ac:image ac:align="center" ac:alt="a.png" ac:layout="center"><ri:attachment ri:filename="a.png" /></ac:image>`
 */
export function renderInlineImage(token: Tokens.Image, block = false): string {
  const href = token.href;
  const alt = decodeMarked(token.text ?? "");
  const open = acImageOpenTag(block ? { alt, layout: "center" } : { alt, inline: true });
  // Titre : image d'une autre page (`confluence-page:…`, écrit au pull) ou légende.
  const title = token.title ? decodeMarked(token.title) : undefined;
  const sourcePage = title ? parsePageHref(title) : undefined;
  const caption = sourcePage ? "" : captionXml(title);
  if (href.startsWith("http://") || href.startsWith("https://")) {
    return `${open}<ri:url ri:value="${escapeAttr(href)}" />${caption}</ac:image>`;
  }
  // Nom d'origine porté par l'alt quand le nom local en dérive (media card `cdn?…` → `media-<hash>.png`).
  const filename = attachmentNameForImage(href.split("/").pop() ?? href, alt);
  // Image d'une autre page : référencée là-bas, pas téléversée ici.
  if (sourcePage) return crossPageImageXml(filename, sourcePage, open);
  return `${open}<ri:attachment ri:filename="${escapeAttr(filename)}" />${caption}</ac:image>`;
}

const isBlankInline = (t: Token): boolean => t.type === "br" || (t.type === "text" && !(t as Tokens.Text).text.trim());

/**
 * Contenu (paragraphe, cellule, item de liste) fait seulement d'images : chacune en image bloc, sans `<p>` ;
 * undefined s'il contient autre chose.
 */
export function renderImagesOnly(tokens: readonly Token[] | undefined): string | undefined {
  if (!tokens?.some((t) => t.type === "image") || !tokens.every((t) => t.type === "image" || isBlankInline(t))) {
    return undefined;
  }
  return tokens
    .filter((t) => t.type === "image")
    .map((t) => renderInlineImage(t as Tokens.Image, true))
    .join("");
}
