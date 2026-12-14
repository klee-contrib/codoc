import {createHash} from "node:crypto";

import {escapeAttr, escapeXml, decodeHtmlEntities, unescapeXml} from "./xml-escaping.js";
import {formatPageHref, PageLinkRef} from "./page-link-ref.js";

// Extraction + assainissement des noms de fichiers d'images/pièces jointes en Storage Format.
// Source unique partagée par preprocess.ts (lien markdown) et render-remote-page.ts (téléchargement) - même nom des deux côtés, sinon lien mort.

// `ri:filename` est XML-échappé (`&amp;`) ; sans décodage, la recherche de la pièce jointe (titre réel, décodé) échoue à tort.
// Ex. `decodeAttachmentFilename("a&amp;b.png")` → `"a&b.png"`
export function decodeAttachmentFilename(rawFilename: string): string {
  return unescapeXml(rawFilename);
}

// Deux conteneurs Confluence embarquent un `<ri:attachment>` inline : `<ac:image>` (images/vidéos)
// et la macro `view-file` (prévisualisation PDF/Office). Extraction par contexte, pas par extension.
// Sans franchir `</ac:image>` : une image par URL qui précède n'est pas englobée jusqu'à la pièce jointe suivante.
export const EMBEDDED_ATTACHMENT_PATTERNS: readonly RegExp[] = [
  /<ac:image[^>]*>(?:(?!<\/ac:image>)[\s\S])*?<ri:attachment[^>]*ri:filename="([^"]+)"[^>]*\/>[\s\S]*?<\/ac:image>/g,
  /<ac:structured-macro[^>]*ac:name="view-file"[^>]*>[\s\S]*?<ri:attachment[^>]*ri:filename="([^"]+)"[^>]*\/>[\s\S]*?<\/ac:structured-macro>/g,
];

// Lien vers une pièce jointe de la page, libellé texte (groupe 2), riche (groupe 3) ou absent.
// Ex. `<ac:link><ri:attachment ri:filename="a.pdf" /><ac:plain-text-link-body><![CDATA[la spec]]></ac:plain-text-link-body></ac:link>`
export const ATTACHMENT_LINK_PATTERN =
  /<ac:link[^>]*>\s*<ri:attachment[^>]*ri:filename="([^"]+)"[^>]*\/>\s*(?:<ac:plain-text-link-body><!\[CDATA\[([\s\S]*?)\]\]><\/ac:plain-text-link-body>|<ac:link-body>([\s\S]*?)<\/ac:link-body>)?\s*<\/ac:link>/g;

// Image jointe à une AUTRE page : `<ri:attachment>` non auto-fermant, contenant le `<ri:page>` source.
// Groupes : 1 = ri:filename, 2 = attributs du `<ri:page>`.
// Ex. `<ac:image><ri:attachment ri:filename="a.png"><ri:page ri:content-title="P" /></ri:attachment></ac:image>`
export const CROSS_PAGE_IMAGE_PATTERN =
  /<ac:image\b[^>]*>\s*<ri:attachment\b[^>]*?ri:filename="([^"]+)"[^>]*(?<!\/)>\s*<ri:page\b([^>]*?)\/?>(?:\s*<\/ri:page>)?\s*<\/ri:attachment>\s*<\/ac:image>/g;

const xmlAttr = (attrs: string, name: string): string | undefined => {
  const v = attrs.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];
  return v === undefined ? undefined : decodeHtmlEntities(v);
};

// Attributs d'un `<ri:page>` → référence (titre décodé, espace) ; undefined sans titre.
export function pageRefFromAttrs(pageAttrs: string): PageLinkRef | undefined {
  const title = xmlAttr(pageAttrs, "ri:content-title");
  if (!title) return undefined;
  const spaceKey = xmlAttr(pageAttrs, "ri:space-key");
  return spaceKey ? {title, spaceKey} : {title};
}

export interface CrossPageAttachment {
  filename: string;
  page: PageLinkRef;
}

// XML Storage Format → images jointes à d'autres pages (dédupliquées par page + nom, décodées).
export function crossPageAttachments(storageXml: string): CrossPageAttachment[] {
  const found = new Map<string, CrossPageAttachment>();
  for (const m of storageXml.matchAll(CROSS_PAGE_IMAGE_PATTERN)) {
    const page = pageRefFromAttrs(m[2]);
    if (!page) continue;
    const filename = decodeAttachmentFilename(m[1]);
    found.set(`${formatPageHref(page)}\n${filename}`, {filename, page});
  }
  return [...found.values()];
}

// Image d'une autre page → `<img>` local dont le `title` porte la page source (`confluence-page:`), relu au publish.
// Ex. `("a.png", {title: "P"}, "img")` → `<img src="img/a.png" alt="a.png" title="confluence-page:P">`
export function renderCrossPageImage(
  rawFilename: string,
  page: PageLinkRef,
  imgRelPath: string | undefined,
  display: ImageDisplay = {},
): string {
  const filename = decodeAttachmentFilename(rawFilename);
  const href = localAttachmentHref(filename, imgRelPath, true);
  const title = escapeAttr(formatPageHref(page));
  return `<img src="${escapeAttr(href)}" alt="${escapeAttr(display.alt || filename)}" title="${title}"${htmlImageAttrs(display)}>`;
}

// XML Storage Format → noms d'attachments embarqués ou liés (dédupliqués, décodés).
export function embeddedAttachmentFilenames(storageXml: string): string[] {
  return [...new Set(embeddedAttachments(storageXml).map((a) => a.filename))];
}

// XML Storage Format → pièces jointes embarquées ou liées, avec leur nom local (dédupliquées par nom local).
// Ex. `<ac:image><ri:attachment ri:filename="cdn?x=1" /></ac:image>` → `[{filename: "cdn?x=1", localFilename: "media-<hash>.png"}]`
export function embeddedAttachments(storageXml: string): Array<{filename: string; localFilename: string}> {
  const found = new Map<string, string>();
  for (const pattern of [...EMBEDDED_ATTACHMENT_PATTERNS, ATTACHMENT_LINK_PATTERN]) {
    for (const m of storageXml.matchAll(pattern)) {
      const filename = decodeAttachmentFilename(m[1]);
      found.set(localAttachmentFilename(filename, m[0].startsWith("<ac:image")), filename);
    }
  }
  return [...found].map(([localFilename, filename]) => ({filename, localFilename}));
}

const CONTROL_CHARS = Array.from({length: 32}, (_, i) => String.fromCharCode(i)).join("");
const ILLEGAL_FILENAME_CHARS = new RegExp(`[<>:"/\\\\|?*${CONTROL_CHARS}]`, "g");
// Git for Windows (sans `core.longpaths`) refuse les chemins complets de plus de 259 caractères (MAX_PATH = 260,
// NUL compris) : "Filename too long". Le dossier des images en consomme déjà une bonne part (racine du clone +
// arborescence des pages), d'où un nom de pièce jointe court. 80 car. laissent aussi de la marge aux suffixes
// ajoutés ensuite (`.png` des media cards, `.confluence` des copies en conflit) et restent sous les 255 octets
// par nom des systèmes de fichiers (même en UTF-8 accentué).
export const GIT_MAX_PATH = 259;
const MAX_FILENAME_LENGTH = 80;
const HASH_LENGTH = 8;
// Ancienne limite (noms déjà présents dans les dépôts) : encore reconnue au publish, cf. localAttachmentNames.
const LEGACY_MAX_FILENAME_LENGTH = 120;

const shortHash = (filename: string): string => createHash("sha1").update(filename).digest("hex").slice(0, HASH_LENGTH);

// Media card : le nom de pièce jointe est une URL du CDN Confluence (`cdn?allowAnimated=…&token=…`, jusqu'à 255 car.),
// sans rien de lisible : nom local réduit à un hash stable.
const MEDIA_CARD_NAME = /^cdn\?/i;

// Nom utilisable localement (Windows + POSIX) : neutralise les caractères interdits, puis raccourcit à
// MAX_FILENAME_LENGTH avec un suffixe de hash stable (pas de collision après troncature), extension conservée.
// Ex. `sanitizeAttachmentFilename("cdn?allowAnimated=true&client=…")` → `"media-1a2b3c4d"`
// Ex. `sanitizeAttachmentFilename("<100 × a>.png")` → `"aaa…a-1a2b3c4d.png"` (80 car.)
export function sanitizeAttachmentFilename(filename: string): string {
  if (MEDIA_CARD_NAME.test(filename)) return `media-${shortHash(filename)}`;
  return truncatedAttachmentFilename(filename);
}

// Ancien nom des media cards (avant MEDIA_CARD_NAME) et nom de toutes les autres pièces jointes.
function truncatedAttachmentFilename(filename: string): string {
  const safe = filename.replace(ILLEGAL_FILENAME_CHARS, "_");
  if (safe.length <= MAX_FILENAME_LENGTH) return safe;
  const ext = /\.[a-z0-9]{1,10}$/i.exec(safe)?.[0] ?? "";
  const keep = MAX_FILENAME_LENGTH - HASH_LENGTH - 1 - ext.length;
  return `${safe.slice(0, keep)}-${shortHash(filename)}${ext}`;
}

function legacySanitizeAttachmentFilename(filename: string): string {
  const safe = filename.replace(ILLEGAL_FILENAME_CHARS, "_");
  return safe.length <= LEGACY_MAX_FILENAME_LENGTH ? safe : `${safe.slice(0, LEGACY_MAX_FILENAME_LENGTH)}-${shortHash(filename)}`;
}

// Tous les noms locaux possibles d'une pièce jointe (actuels puis anciens, avec ou sans `.png` de media card) :
// un fichier tiré avec l'ancienne limite doit toujours être retrouvé et republié sous son nom d'origine.
export function localAttachmentNames(filename: string): string[] {
  const media = classifyAttachment(filename) === "other";
  const names = [
    sanitizeAttachmentFilename(filename),
    truncatedAttachmentFilename(filename),
    legacySanitizeAttachmentFilename(filename),
  ];
  return [...new Set(names.flatMap((n) => (media ? [n, `${n}.png`] : [n])))];
}

// Nom local d'une pièce jointe. Media card (affichée en image, `inImage`, mais nom sans extension image/vidéo : URL
// CDN `cdn?…&token=…`) : suffixe `.png` pour qu'elle s'affiche hors Confluence (les visionneuses lisent le contenu
// réel, PNG ou JPEG) ; le nom d'origine reste dans l'alt et redevient le nom de pièce jointe au publish.
// Ex. `localAttachmentFilename("cdn?x=1", true)` → `"media-<hash>.png"`
export function localAttachmentFilename(filename: string, inImage = false): string {
  const local = sanitizeAttachmentFilename(filename);
  return inImage && classifyAttachment(filename) === "other" ? `${local}.png` : local;
}

/** Alt par défaut d'une image locale : son nom de fichier (non écrit au pull, repris au publish). Ex. `("img/a.png", "a.png")` → true */
export function isDefaultImageAlt(src: string, alt: string): boolean {
  return !/^https?:\/\//i.test(src) && alt === src.split("/").pop();
}

// Inverse au publish : nom de pièce jointe d'une image locale. L'alt (écrit au pull) porte le nom d'origine quand le
// nom local en dérive (caractères interdits remplacés, troncature, `.png` des media cards).
// Ex. `attachmentNameForImage("media-<hash>.png", "cdn?x=1")` → `"cdn?x=1"` ; `("a.png", "Schéma")` → `"a.png"`
export function attachmentNameForImage(localFilename: string, alt: string | undefined): string {
  if (!alt || alt === localFilename) return localFilename;
  return localAttachmentNames(alt).includes(localFilename) ? alt : localFilename;
}

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "svg", "webp", "bmp"]);
const VIDEO_EXTENSIONS = new Set(["mp4", "mov", "webm", "avi", "mkv", "m4v"]);

export type AttachmentKind = "image" | "video" | "other";

function extensionOf(filename: string): string | undefined {
  return /\.([a-z0-9]+)$/i.exec(filename)?.[1]?.toLowerCase();
}

// Classe par extension du nom réel : `image` → `<img>`, `video` → `<video>`, `other` (pdf, docx…
// ou nom sans extension reconnaissable, ex. media card CDN tronquée) → lien simple.
// Ex. `classifyAttachment("demo.mp4")` → `"video"`
export function classifyAttachment(filename: string): AttachmentKind {
  const ext = extensionOf(filename);
  if (ext && IMAGE_EXTENSIONS.has(ext)) return "image";
  if (ext && VIDEO_EXTENSIONS.has(ext)) return "video";
  return "other";
}

// `ri:filename` brut → balise HTML (`<img>`/`<video>`/`<a>`). Source unique partagée entre
// `<ac:image>` et la macro `view-file` (preprocess.ts) - seul le conteneur XML diffère.
export function renderAttachmentTag(
  rawFilename: string,
  imgRelPath: string | undefined,
  display: ImageDisplay = {},
  /** Pièce jointe affichée par `<ac:image>` (pas la macro view-file) : image même sans extension (media card). */
  inImage = false,
): string {
  // Décodage PUIS assainissement, dans cet ordre et avec les mêmes règles que le téléchargement
  // (render-remote-page.ts) - sinon le nom diffère et le lien pointe vers un fichier différent.
  const filename = decodeAttachmentFilename(rawFilename);
  const href = localAttachmentHref(filename, imgRelPath, inImage);
  const kind = classifyAttachment(filename) === "other" && inImage ? "image" : classifyAttachment(filename);
  const src = escapeAttr(href);
  if (kind === "video") return `<video src="${src}" controls${htmlImageAttrs(display)}>${escapeXml(filename)}</video>`;
  if (kind === "other") return `<a href="${src}">${escapeXml(filename)}</a>`;
  const title = display.caption ? ` title="${escapeAttr(display.caption)}"` : "";
  return `<img src="${src}" alt="${escapeAttr(display.alt || filename)}"${title}${htmlImageAttrs(display)}>`;
}

/** Affichage d'une image Confluence conservé dans le markdown : texte alternatif, largeur, mise en page. */
export interface ImageDisplay {
  alt?: string;
  /** Largeur d'affichage (px). */
  width?: string;
  /** Mise en page d'une image bloc (`center`, `full-width`, `align-start`…) ; absente pour une image dans le texte. */
  layout?: string;
  /** Image dans le flux du texte (`ac:inline`). */
  inline?: boolean;
  /** Légende (`<ac:caption>`), portée par le titre de l'image en markdown (mise en forme en balises HTML, cf. captionFromImage). */
  caption?: string;
}

// Mise en forme gardée dans une légende, en balises HTML dans le titre markdown (b/i/del normalisés).
const CAPTION_TAGS: Record<string, string> = {
  u: "u", code: "code", strong: "strong", b: "strong", em: "em", i: "em", s: "s", del: "s", sub: "sub", sup: "sup",
};
const CAPTION_TAG_RE = /<(\/?)([a-z][\w:-]*)\b[^>]*>/gi;
const KEPT_CAPTION_TAG_RE = /(<\/?(?:u|code|strong|em|s|sub|sup)>)/;

/**
 * Légende d'une image Confluence : texte, mise en forme (souligné, code, gras…) gardée en balises HTML.
 * Ex. `captionFromImage('<ac:image>…<ac:caption><p>Vue <b>lot</b> &lt;1&gt;</p></ac:caption></ac:image>')` → `"Vue <strong>lot</strong> <1>"`
 */
export function captionFromImage(imageXml: string): string | undefined {
  const inner = imageXml.match(/<ac:caption\b[^>]*>([\s\S]*?)<\/ac:caption>/)?.[1];
  if (inner === undefined) return undefined;
  const text = inner
    .replace(/<\/p>\s*<p\b[^>]*>/g, " ")
    .split(CAPTION_TAG_RE)
    .map((part, i, parts) => {
      // split à 2 groupes : [texte, "/"|"", balise, texte, …]
      if (i % 3 === 0) return decodeHtmlEntities(part);
      if (i % 3 === 1) return "";
      const norm = CAPTION_TAGS[part.toLowerCase()];
      return norm ? `<${parts[i - 1]}${norm}>` : "";
    })
    .join("")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/<(\w+)>\s*<\/\1>/g, "");
  return text || undefined;
}

// Ex. `captionXml("Vue <u>lot</u> <1>")` → `<ac:caption><p>Vue <u>lot</u> &lt;1&gt;</p></ac:caption>`
export function captionXml(caption?: string): string {
  if (!caption) return "";
  const body = caption.split(KEPT_CAPTION_TAG_RE).map((part, i) => (i % 2 ? part : escapeXml(part))).join("");
  return `<ac:caption><p>${body}</p></ac:caption>`;
}

/**
 * Attributs d'affichage d'une balise `<ac:image …>`. `ac:align` et `ac:custom-width` se déduisent de la mise en page
 * et de la largeur (cf. acImageOpenTag) ; `ac:original-width/height` (taille native, densité de pixels comprise) sont
 * recalculés par Confluence à partir du fichier.
 * Ex. `imageDisplayFromTag('<ac:image ac:align="center" ac:alt="a.png" ac:custom-width="true" ac:layout="center" ac:width="400">')`
 * → `{alt: "a.png", width: "400", layout: "center", inline: false}`
 */
export function imageDisplayFromTag(openTag: string): ImageDisplay {
  return {
    alt: xmlAttr(openTag, "ac:alt"),
    width: xmlAttr(openTag, "ac:width") || undefined,
    layout: xmlAttr(openTag, "ac:layout") || undefined,
    inline: xmlAttr(openTag, "ac:inline") === "true",
  };
}

// Attributs HTML de l'`<img>` tiré (relus par turndown, puis par le publish). Ex. `{width: "400", layout: "center"}` → ` width="400" data-layout="center"`
export function htmlImageAttrs({width, layout}: ImageDisplay): string {
  return `${width ? ` width="${escapeAttr(width)}"` : ""}${layout ? ` data-layout="${escapeAttr(layout)}"` : ""}`;
}

const LAYOUT_ALIGN: Record<string, string> = {"align-start": "left", "wrap-left": "left", "align-end": "right", "wrap-right": "right"};

/**
 * Balise ouvrante `<ac:image>` publiée. Image bloc (`layout`) : alignement déduit de la mise en page, largeur
 * personnalisée ; sinon `ac:inline` pour une image dans le texte, largeur simple (ancien éditeur).
 * Ex. `acImageOpenTag({alt: "a.png", width: "400", layout: "center"})`
 * → `<ac:image ac:align="center" ac:alt="a.png" ac:custom-width="true" ac:layout="center" ac:width="400">`
 */
export function acImageOpenTag(d: ImageDisplay): string {
  const attrs: Array<[string, string | undefined]> = d.layout
    ? [
        ["ac:align", LAYOUT_ALIGN[d.layout] ?? "center"],
        ["ac:alt", d.alt],
        ["ac:custom-width", d.width ? "true" : undefined],
        ["ac:layout", d.layout],
        ["ac:width", d.width],
      ]
    : [
        ["ac:alt", d.alt],
        ["ac:inline", d.inline ? "true" : undefined],
        ["ac:width", d.width],
      ];
  return `<ac:image${attrs.map(([k, v]) => (v ? ` ${k}="${escapeAttr(v)}"` : "")).join("")}>`;
}

function localAttachmentHref(filename: string, imgRelPath: string | undefined, inImage = false): string {
  const localFilename = localAttachmentFilename(filename, inImage);
  return imgRelPath ? `${imgRelPath}/${localFilename}` : localFilename;
}

// `<ac:link>` vers une pièce jointe → `<a>` vers le fichier local, libellé conservé (nom du fichier à défaut).
// Ex. `("Spec v2.pdf", "la spec", "img")` → `<a href="img/Spec v2.pdf">la spec</a>`
export function renderAttachmentLink(rawFilename: string, labelHtml: string | undefined, imgRelPath: string | undefined): string {
  const filename = decodeAttachmentFilename(rawFilename);
  // `labelHtml` est déjà du HTML (corps du lien) ; le nom de fichier, lui, est du texte brut.
  return `<a href="${escapeAttr(localAttachmentHref(filename, imgRelPath))}">${labelHtml?.trim() || escapeXml(filename)}</a>`;
}
