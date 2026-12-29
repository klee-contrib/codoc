import { decodeHtmlEntities, escapeAttr, escapeXml, unescapeAttr } from "../../shared/xml-escaping.js";
import { JIRA_KEY_PATTERN } from "../../shared/jira.js";
import { ADF_PANEL_MARKERS, RICH_BODY_MARKERS_PATTERN, macroForMarker } from "../../shared/macro-types.js";
import { adfPanelXml } from "../../shared/adf-panel.js";
import { CUSTOM_PANEL_MARKER, customPanelParams, parseCustomPanelLook } from "../../shared/custom-panel.js";
import { findDivEnd, findElementEnd } from "../../shared/read-storage-format.js";
import { taskListDivToXml } from "./task-lists.js";
import { buildJiraMacro, buildUserMention } from "../links.js";
import { crossPageImageXml, pageLinkXml, parsePageHref } from "../../shared/page-link-ref.js";
import { acImageOpenTag, attachmentNameForImage, captionXml } from "../../shared/image-attachments.js";
import { confluenceLanguage } from "../../shared/languages.js";
import { parseOpenapiOptions, swaggerExtensionXml } from "../../shared/openapi-extension.js";
import { parseBlockWidthAttr } from "../../shared/block-width.js";
import { preserveAsSentinel } from "../../shared/preserved-macros.js";

const RAW_JIRA_LINK_RE = new RegExp(`<a\\s+href="([^"]*/browse/(${JIRA_KEY_PATTERN})[^"]*)"[^>]*>([^<]*)</a>`, "gi");
const RAW_BLOCKQUOTE_MACRO_START_RE = new RegExp(`<blockquote[^>]*data-macro-type="(?:${RICH_BODY_MARKERS_PATTERN})"[^>]*>`, "gi");
const RAW_BLOCKQUOTE_MACRO_RE = new RegExp(
  `^<blockquote([^>]*)data-macro-type="(${RICH_BODY_MARKERS_PATTERN})"([^>]*)>([\\s\\S]*)</blockquote>$`,
  "i",
);

// <div data-ac-task-list> → <ac:task-list>.
// Ex. `<div data-ac-task-list="1"><div data-ac-task="1" data-status="complete">Faire X</div></div>` → `<ac:task-list><ac:task>...</ac:task></ac:task-list>`
function expandTaskListDivs(html: string): string {
  if (!html.includes("data-ac-task-list")) return html;
  const parts: string[] = [];
  let pos = 0;
  while (pos < html.length) {
    const idx = html.indexOf("<div data-ac-task-list", pos);
    if (idx === -1) { parts.push(html.slice(pos)); break; }
    parts.push(html.slice(pos, idx));
    const end = findDivEnd(html, idx);
    parts.push(taskListDivToXml(html.slice(idx, end)));
    pos = end;
  }
  return parts.join("");
}

// Restaure le XML d'origine depuis la sentinelle (2 formats : base64 écrit sur disque, ou XML échappé en mémoire).
// `keep` reçoit le XML restauré et renvoie ce qui le remplace (le XML lui-même par défaut).
// Ex. `<div data-confluence-macro="PGFjOnN0cnVjdHVyZWQtbWFjcm8vPg==">...</div>` → `<ac:structured-macro/>`
function restorePreservedMacros(html: string, keep: (xml: string) => string = (xml) => xml): string {
  let s = html;
  if (s.includes("data-confluence-macro=")) {
    s = s.replace(
      /<div[^>]*\sdata-confluence-macro="([^"]*)"[^>]*>\s*<\/div>/gi,
      (_, b64: string) => keep(Buffer.from(b64, "base64").toString("utf-8")),
    );
  }
  if (s.includes("data-confluence-macro-preserved")) {
    s = s.replace(
      /<div[^>]*data-confluence-macro-preserved[^>]*>([\s\S]*?)<\/div>/gi,
      (_, escaped: string) => keep(unescapeAttr(escaped)),
    );
  }
  return s;
}

const stripHtmlComments = (s: string): string => s.replace(/<!--[\s\S]*?-->/g, "");

// <blockquote data-macro-type> (marqueur de panneau) → <ac:structured-macro> ou extension ADF (tables HTML brutes).
// Ex. `<blockquote data-macro-type="warning">Attention</blockquote>` → `<ac:structured-macro ac:name="note"><ac:rich-text-body>Attention</ac:rich-text-body></ac:structured-macro>`
// Citations imbriquées (expand contenant info) : de la dernière à la première, donc les internes d'abord.
function rawBlockquotesToMacros(s: string): string {
  const starts = [...s.matchAll(RAW_BLOCKQUOTE_MACRO_START_RE)].map((m) => m.index);
  for (const start of starts.reverse()) {
    const end = findElementEnd(s, start, "blockquote");
    const macro = s.slice(start, end).replace(RAW_BLOCKQUOTE_MACRO_RE, (_, before: string, marker: string, after: string, content: string) => {
      if (ADF_PANEL_MARKERS.includes(marker.toLowerCase())) return adfPanelXml(marker.toLowerCase(), content);
      const title = (before + after).match(/data-macro-title="([^"]*)"/i)?.[1]?.trim() ?? "";
      if (marker.toLowerCase() === CUSTOM_PANEL_MARKER) {
        const params = customPanelParams(parseCustomPanelLook(title)).map(([k, v]) => `  <ac:parameter ac:name="${k}">${escapeXml(v)}</ac:parameter>`);
        return [`<ac:structured-macro ac:name="${CUSTOM_PANEL_MARKER}">`, ...params, `  <ac:rich-text-body>${content}</ac:rich-text-body>`, `</ac:structured-macro>`].join("\n");
      }
      const lines = [`<ac:structured-macro ac:name="${macroForMarker(marker) ?? "info"}">`];
      if (title) lines.push(`  <ac:parameter ac:name="title">${escapeXml(title)}</ac:parameter>`);
      lines.push(`  <ac:rich-text-body>${content}</ac:rich-text-body>`);
      lines.push(`</ac:structured-macro>`);
      return lines.join("\n");
    });
    s = s.slice(0, start) + macro + s.slice(end);
  }
  return s;
}

// <a href=".../browse/KEY">KEY</a> → macro jira (si le texte == la clé et Jira configuré).
// Ex. `<a href="https://x.atlassian.net/browse/DEP-123">DEP-123</a>` → `<ac:structured-macro ac:name="jira"><ac:parameter ac:name="key">DEP-123</ac:parameter></ac:structured-macro>`
function rawJiraLinksToMacros(s: string): string {
  return s.replace(
    RAW_JIRA_LINK_RE,
    (full, url: string, key: string, text: string) => (text.trim() === key ? buildJiraMacro(key, url) : full),
  );
}

// Mention utilisateur dans du HTML brut (ex. cellule de table) → <ri:user>, comme `[@Nom](user:…)` hors HTML.
// Ex. `<a href="user:712020:abc">@Jean Dupont</a>` → `<ac:link><ri:user ri:account-id="712020:abc" /></ac:link>`
const rawUserMentionsToMacros = (s: string): string =>
  s.replace(
    /<a\s[^>]*?\bhref="user:([^"]+)"[^>]*>[\s\S]*?<\/a>/gi,
    (_, accountId: string) => buildUserMention(unescapeAttr(accountId)),
  );

// Lien de page (forme écrite au pull, ex. dans un tableau) → `<ac:link>` + `<ri:page>`.
// Ex. `<a href="confluence-page://EP/T">T</a>` → `<ac:link><ri:page ri:space-key="EP" ri:content-title="T" /><ac:link-body>T</ac:link-body></ac:link>`
const rawPageLinksToAcLinks = (s: string): string =>
  s.replace(/<a\s[^>]*?href="(confluence-page:[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (full, href: string, body: string) => {
    const ref = parsePageHref(decodeHtmlEntities(href));
    return ref ? pageLinkXml(ref, body) : full;
  });

// Balise `<ac:image>` d'un `<img>` : texte alternatif, largeur et mise en page (`data-layout`) gardés au pull.
// Sans mise en page ni largeur : image dans le texte (`ac:inline`) ; largeur seule : image ancien éditeur.
// Ex. `<img src="img/a.png" alt="a" width="400" data-layout="center">` → `<ac:image ac:align="center" ac:alt="a" ac:custom-width="true" ac:layout="center" ac:width="400">`
function rawImageOpenTag(tag: string, alt = tagAttr(tag, "alt")): string {
  const layout = tagAttr(tag, "data-layout");
  const width = tagAttr(tag, "width");
  return acImageOpenTag({ alt, width, layout, inline: !layout && !width });
}

function tagAttr(tag: string, name: string): string | undefined {
  const v = tag.match(new RegExp(`\\s${name}="([^"]*)"`, "i"))?.[1];
  return v === undefined ? undefined : decodeHtmlEntities(v);
}

// Vidéo locale (écrite au pull) → pièce jointe affichée en lecteur par Confluence (`<ac:image>`), centrée par défaut.
// `</video>` resté seul (vidéo coupée en jetons HTML dans un paragraphe) retiré.
// Ex. `<video src="img/v.mp4" controls data-layout="center">\n</video>` → `<ac:image ac:align="center" ac:alt="v.mp4" ac:layout="center"><ri:attachment ri:filename="v.mp4" /></ac:image>`
function rawLocalVideosToAttachments(s: string): string {
  const out = s.replace(
    /<video\s[^>]*src="(?![a-z][\w+.-]*:|\/)([^"]+)"[^>]*>(?:\s*<\/video>)?/gi,
    (tag: string, src: string) => {
      const filename = src.split("/").pop() ?? src;
      const open = acImageOpenTag({
        alt: tagAttr(tag, "alt") ?? decodeHtmlEntities(filename),
        width: tagAttr(tag, "width"),
        layout: tagAttr(tag, "data-layout") ?? "center",
      });
      return `${open}<ri:attachment ri:filename="${filename}" /></ac:image>`;
    },
  );
  return /<video\b/i.test(out) ? out : out.replace(/<\/video>/gi, "");
}

// Ex. `<img src="img/photo.png">` → `<ac:image ac:alt="photo.png" ac:inline="true"><ri:attachment ri:filename="photo.png" /></ac:image>`
// `title="confluence-page:…"` (image d'une autre page, écrit au pull) → `<ri:attachment>` contenant le `<ri:page>` source.
function rawLocalImagesToAttachments(s: string): string {
  return s.replace(/<img\s[^>]*src="(?!https?:\/\/)([^"]+)"[^>]*\/?>/gi, (tag: string, src: string) => {
    const local = decodeHtmlEntities(src.split("/").pop() ?? src);
    const alt = tagAttr(tag, "alt") ?? local; // sans alt : nom du fichier (alt par défaut, non écrit au pull)
    const filename = attachmentNameForImage(local, alt);
    const title = tagAttr(tag, "title");
    const sourcePage = title ? parsePageHref(title) : undefined;
    const open = rawImageOpenTag(tag, alt);
    if (sourcePage) return crossPageImageXml(filename, sourcePage, open);
    return `${open}<ri:attachment ri:filename="${escapeAttr(filename)}" />${captionXml(title)}</ac:image>`;
  });
}

// Ex. `<img src="https://x.com/p.png">` → `<ac:image ac:inline="true"><ri:url ri:value="https://x.com/p.png" /></ac:image>`
const rawExternalImagesToUrls = (s: string): string =>
  s.replace(
    /<img\s[^>]*src="(https?:\/\/[^"]+)"[^>]*\/?>/gi,
    (tag: string, url: string) => `${rawImageOpenTag(tag)}<ri:url ri:value="${url}" />${captionXml(tagAttr(tag, "title"))}</ac:image>`,
  );

// Ex. `<pre><code class="language-js">const x = 1</code></pre>` → `<ac:structured-macro ac:name="code">...<![CDATA[const x = 1]]>...</ac:structured-macro>`
function rawCodeBlocksToMacros(s: string): string {
  return s.replace(
    /<pre><code(?:\s+class="language-([^"]+)")?>([\s\S]*?)<\/code><\/pre>/gi,
    (_, lang: string | undefined, code: string) => {
      const cfLang = confluenceLanguage(lang);
      const decoded = decodeHtmlEntities(code); // entités du HTML sérialisé au pull (`&lt;`, `&amp;`, `&nbsp;`…)
      const lines: string[] = [`<ac:structured-macro ac:name="code">`];
      if (cfLang && cfLang !== "none") lines.push(`  <ac:parameter ac:name="language">${cfLang}</ac:parameter>`);
      lines.push(`  <ac:plain-text-body><![CDATA[${decoded}]]></ac:plain-text-body>`);
      lines.push(`</ac:structured-macro>`);
      return lines.join("\n");
    },
  );
}

// Balises non supportées par le Fabric editor → retirées (contenu gardé).
// Ex. `<section>Texte</section>` → `Texte`
const stripUnsupportedTags = (s: string): string =>
  s.replace(
    /<\/?(div|section|article|aside|header|footer|main|nav|details|summary|figure|figcaption|template|time|mark|ruby|rp|rt)[^>]*>/gi,
    "",
  );

// <span> sans couleur ni statut → contenu seul (garde les <span style="color:…"> et <span data-confluence-status>,
// ce dernier écrit à la main sans `style`, converti ensuite en macro status).
// Ex. `<span class="foo">Texte</span>` → `Texte`
const stripNonColorSpans = (s: string): string =>
  s
    .replace(/<span(?![^>]*\b(?:color|data-confluence-status)\b)[^>]*>([\s\S]*?)<\/span>/gi, "$1")
    .replace(/<span(?![^>]*\b(?:color|data-confluence-status)\b)[^>]*>/gi, "");

// Attributs propriétaires retirés (whitelist : data-card-appearance, data-layout, data-table-width, data-confluence-status,
// data-highlight-colour / data-bg = couleur de fond d'une cellule, data-widths = largeurs de colonnes,
// data-fragment(-name) = source d'un graphique ; cf. table-compact.ts).
// Ex. `<p local-id="abc" data-foo="x">Texte</p>` → `<p>Texte</p>`
const stripProprietaryAttributes = (s: string): string =>
  s.replace(
    /\s+(?:local-id|ac:local-id|data-(?!(?:card-appearance|layout|table-width|confluence-status|highlight-colour|bg|widths|fragment)\b)[\w-]+)="[^"]*"/gi,
    "",
  );

// Balises vides fermées (le Storage Format est du XHTML). Ex. `<col style="width: 10px;">` → `<col style="width: 10px;" />`
const closeVoidTags = (s: string): string => s.replace(/<(br|hr|col|wbr)\b((?:\s+[^\s>/]+(?:="[^"]*")?)*)\s*\/?>/gi, "<$1$2 />");

// Reconversion en XML du HTML produit au pull (citations typées, images, code, liens Jira).
const RAW_HTML_CONVERSIONS: Array<(s: string) => string> = [
  rawBlockquotesToMacros,
  rawJiraLinksToMacros,
  rawUserMentionsToMacros,
  rawPageLinksToAcLinks,
  rawLocalImagesToAttachments,
  rawLocalVideosToAttachments,
  rawExternalImagesToUrls,
  rawCodeBlocksToMacros,
];
const convertRawHtml = (s: string): string => RAW_HTML_CONVERSIONS.reduce((acc, step) => step(acc), s);

const RAW_HTML_CLEANUPS: Array<(s: string) => string> = [
  stripUnsupportedTags,
  stripNonColorSpans,
  stripProprietaryAttributes,
  closeVoidTags,
];

// Image locale relative (forme des anciens pulls) ; les `src` absolus ou à schéma du XML Confluence d'origine restent.
const rawRelativeImagesToAttachments = (s: string): string =>
  s.replace(/<img\s[^>]*src="(?![a-z][\w+.-]*:|\/)([^"]+)"[^>]*\/?>/gi, (_, src: string) =>
    `<ac:image><ri:attachment ri:filename="${src.split("/").pop() ?? src}" /></ac:image>`);

// XML d'une macro préservée : restauré tel quel, ni nettoyé ni reconverti (ses <img>, liens et <div> sont ceux de Confluence).
// Seules les formes sans ambiguïté laissées par les anciens pulls (contenu converti avant la préservation) sont reconverties.
const restorePreservedXml = (xml: string): string =>
  rawRelativeImagesToAttachments(rawBlockquotesToMacros(expandTaskListDivs(restorePreservedMacros(xml))));

// Bloc `openapi` en HTML (cellule de tableau) → extension swagger, mise de côté comme une macro préservée.
// Ex. `<pre data-openapi="doc-expansion=list"><code class="language-openapi">openapi: 3.0.3</code></pre>`
// → `<div data-confluence-macro-preserved="1">&lt;ac:adf-extension&gt;…</div>`
const rawOpenapiBlocksToExtensions = (s: string): string =>
  s.replace(
    /<pre((?:\s[^>]*)?)>\s*<code\s+class="language-(?:openapi|swagger)"[^>]*>([\s\S]*?)<\/code>\s*<\/pre>/gi,
    (_, attrs: string, code: string) =>
      preserveAsSentinel(swaggerExtensionXml({
        content: decodeHtmlEntities(code),
        options: parseOpenapiOptions(tagAttr(`<pre${attrs}>`, "data-openapi") ?? ""),
        width: parseBlockWidthAttr(tagAttr(`<pre${attrs}>`, "data-block-width")),
      })),
  );

export function sanitizeRawHtml(html: string): string {
  // Expansion des task-lists AVANT le stripping des div.
  let processed = rawOpenapiBlocksToExtensions(stripHtmlComments(expandTaskListDivs(html)));
  // Macros préservées mises de côté pendant le nettoyage, puis réinjectées.
  const preserved: string[] = [];
  processed = restorePreservedMacros(processed, (xml) => `\uE002${preserved.push(restorePreservedXml(xml)) - 1}\uE002`);
  processed = RAW_HTML_CLEANUPS.reduce((acc, step) => step(acc), convertRawHtml(processed));
  return processed.replace(/\uE002(\d+)\uE002/g, (_, i: string) => preserved[Number(i)]).trim();
}
