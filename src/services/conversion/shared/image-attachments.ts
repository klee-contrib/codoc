import {createHash} from "node:crypto";

import {escapeAttr, decodeHtmlEntities, unescapeXml} from "./xml-escaping.js";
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
  const href = localAttachmentHref(filename, imgRelPath);
  const title = escapeAttr(formatPageHref(page));
  return `<img src="${escapeAttr(href)}" alt="${escapeAttr(display.alt || filename)}" title="${title}"${htmlImageAttrs(display)}>`;
}

// XML Storage Format → noms d'attachments embarqués ou liés (dédupliqués, décodés).
export function embeddedAttachmentFilenames(storageXml: string): string[] {
  const raw = [...EMBEDDED_ATTACHMENT_PATTERNS, ATTACHMENT_LINK_PATTERN].flatMap((pattern) => [...storageXml.matchAll(pattern)].map((m) => m[1]));
  return [...new Set(raw.map(decodeAttachmentFilename))];
}

const CONTROL_CHARS = Array.from({length: 32}, (_, i) => String.fromCharCode(i)).join("");
const ILLEGAL_FILENAME_CHARS = new RegExp(`[<>:"/\\\\|?*${CONTROL_CHARS}]`, "g");
const MAX_FILENAME_LENGTH = 120;

// Nom utilisable localement (Windows + POSIX) : neutralise les caractères interdits, puis
// raccourcit avec un suffixe de hash stable pour éviter les collisions après troncature
// (certains noms "media card" sont en réalité une URL CDN tronquée à 255 car. côté Confluence).
// Ex. `sanitizeAttachmentFilename("cdn?allowAnimated=true&name=foo.png")` → `"cdn_allowAnimated=true&name=foo.png"`
export function sanitizeAttachmentFilename(filename: string): string {
  const safe = filename.replace(ILLEGAL_FILENAME_CHARS, "_");
  if (safe.length <= MAX_FILENAME_LENGTH) return safe;
  const hash = createHash("sha1").update(filename).digest("hex").slice(0, 8);
  return `${safe.slice(0, MAX_FILENAME_LENGTH)}-${hash}`;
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
): string {
  // Décodage PUIS assainissement, dans cet ordre et avec les mêmes règles que le téléchargement
  // (render-remote-page.ts) - sinon le nom diffère et le lien pointe vers un fichier différent.
  const filename = decodeAttachmentFilename(rawFilename);
  const href = localAttachmentHref(filename, imgRelPath);
  const kind = classifyAttachment(filename);
  if (kind === "video") return `<video src="${href}" controls${htmlImageAttrs(display)}>${filename}</video>`;
  if (kind === "other") return `<a href="${href}">${filename}</a>`;
  return `<img src="${href}" alt="${escapeAttr(display.alt || filename)}"${htmlImageAttrs(display)}>`;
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

function localAttachmentHref(filename: string, imgRelPath: string | undefined): string {
  const localFilename = sanitizeAttachmentFilename(filename);
  return imgRelPath ? `${imgRelPath}/${localFilename}` : localFilename;
}

// `<ac:link>` vers une pièce jointe → `<a>` vers le fichier local, libellé conservé (nom du fichier à défaut).
// Ex. `("Spec v2.pdf", "la spec", "img")` → `<a href="img/Spec v2.pdf">la spec</a>`
export function renderAttachmentLink(rawFilename: string, labelHtml: string | undefined, imgRelPath: string | undefined): string {
  const filename = decodeAttachmentFilename(rawFilename);
  return `<a href="${localAttachmentHref(filename, imgRelPath)}">${labelHtml?.trim() || filename}</a>`;
}
