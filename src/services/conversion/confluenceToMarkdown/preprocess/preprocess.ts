import { decodeHtmlEntities, escapeAttr, escapeXml } from "../../shared/xml-escaping.js";
import { formatPageHref, PAGE_LINK_RE, xmlAttr } from "../../shared/page-link-ref.js";
import { RICH_BODY_MACRO_TYPES_PATTERN } from "../../shared/macro-types.js";
import { macroParam } from "../../shared/read-storage-format.js";
import { blockWidthAttr, macroBlockWidth } from "../../shared/block-width.js";
import { preserveRichContentAsSentinel } from "../../shared/preserved-macros.js";
import {
  ATTACHMENT_LINK_PATTERN,
  CROSS_PAGE_IMAGE_PATTERN,
  EMBEDDED_ATTACHMENT_PATTERNS,
  htmlImageAttrs,
  captionFromImage,
  imageDisplayFromTag,
  pageRefFromAttrs,
  renderAttachmentLink,
  renderAttachmentTag,
  renderCrossPageImage,
} from "../../shared/image-attachments.js";
import {
  convertAdfPanels,
  convertSwaggerExtensions,
  convertCustomPanels,
  isConvertibleCustomPanel,
  preserveDrawioMacros,
  convertJiraElements,
  richMacroToBlockquote,
  convertStatusMacros,
} from "./macro-converters.js";
import { findDivEnd, findElementEnd } from "../../shared/read-storage-format.js";
import { confluenceLanguage } from "../../shared/languages.js";
import { emoticonText } from "../../shared/emoticons.js";
import { formatLayoutSpec, isPlainSection } from "../../shared/layouts.js";
import { tocMarker } from "../../shared/toc.js";
import { markTableFragments } from "../../shared/table-compact.js";

// Cases à cocher → <div> porteurs.
// Ex. `<ac:task-list><ac:task>...</ac:task></ac:task-list>` → `<div data-ac-task-list="1">...</div>`
export function convertTaskLists(html: string): string {
  const convertInnermostLevel = (h: string): string =>
    h.replace(
      /<ac:task-list[^>]*>((?:(?!<ac:task-list)[\s\S])*?)<\/ac:task-list>/g,
      (_, content: string) => {
        interface TaskEntry { pos: number; kind: "task"; status: string; body: string; }
        interface SubEntry { pos: number; kind: "sub"; html: string; }
        type Entry = TaskEntry | SubEntry;
        const entries: Entry[] = [];

        const taskRe = /<ac:task[^>]*>([\s\S]*?)<\/ac:task>/g;
        let m: RegExpExecArray | null;
        while ((m = taskRe.exec(content)) !== null) {
          const inner = m[1];
          const status = inner.match(/<ac:task-status>(\w+)<\/ac:task-status>/)?.[1] ?? "incomplete";
          const rawBody = inner.match(/<ac:task-body>([\s\S]*?)<\/ac:task-body>/)?.[1] ?? "";
          // Retirer seulement les paragraphes : liens et mise en forme passent à turndown.
          const body = rawBody
            .replace(/<\/p>\s*<p\b[^>]*>/g, "<br/>")
            .replace(/<\/?p\b[^>]*>/g, "")
            .trim();
          entries.push({ pos: m.index, kind: "task", status, body });
        }

        let searchStart = 0;
        while (true) {
          const idx = content.indexOf("<div data-ac-task-list", searchStart);
          if (idx === -1) break;
          const closeEnd = findDivEnd(content, idx);
          entries.push({ pos: idx, kind: "sub", html: content.slice(idx, closeEnd) });
          searchStart = closeEnd;
        }

        entries.sort((a, b) => a.pos - b.pos);

        // Une sous-liste appartient au dernier <ac:task> qui la précède.
        const items: string[] = [];
        for (let i = 0; i < entries.length; i++) {
          const e = entries[i];
          if (e.kind !== "task") continue;
          let subHtml = "";
          if (i + 1 < entries.length && entries[i + 1].kind === "sub") {
            subHtml = (entries[i + 1] as SubEntry).html;
            i++;
          }
          items.push(`<div data-ac-task="1" data-status="${e.status}">${e.body}${subHtml}</div>`);
        }

        return `<div data-ac-task-list="1">\n${items.join("\n")}\n</div>`;
      },
    );

  let prev = "";
  let cur = html;
  while (prev !== cur) {
    prev = cur;
    cur = convertInnermostLevel(cur);
  }
  return cur;
}

// « é » tel quel ou en entité HTML (Confluence stocke `G&eacute;n&eacute;r&eacute;`).
const E_ACUTE = "(?:é|&eacute;|&#0*233;|&#x0*e9;)";
// Contenu d'une macro sans franchir sa balise fermante (évite d'avaler un autre panneau info qui précède).
const IN_MACRO = /(?:(?!<\/ac:structured-macro>)[\s\S])*?/.source;
const GENERATED_BANNER = new RegExp(
  `<ac:structured-macro[^>]*ac:name="info"[^>]*>${IN_MACRO}G${E_ACUTE}n${E_ACUTE}r${E_ACUTE} le${IN_MACRO}</ac:structured-macro>`,
  "gi",
);

// Bannière "Généré le…" des anciennes versions de codoc → supprimée.
// Ex. `<ac:structured-macro ac:name="info">…G&eacute;n&eacute;r&eacute; le…</ac:structured-macro>` → ``
function stripGeneratedBanner(html: string): string {
  return html.replace(GENERATED_BANNER, "");
}

// Paramètres valant la valeur par défaut de la macro : omis du marqueur Markdown.
const TOC_DEFAULTS: Record<string, string> = { printable: "true", minLevel: "1", type: "list", outline: "false", style: "disc", maxLevel: "7" };
const TOC_MACRO_RE =
  /<ac:structured-macro\b[^>]*ac:name="toc"[^>]*\/>|<ac:structured-macro\b[^>]*ac:name="toc"[^>]*>(?:(?!<\/ac:structured-macro>)[\s\S])*<\/ac:structured-macro>/g;

// Sommaire → div porteur des paramètres utiles (marqueur `<!-- toc … -->` au turndown).
// Ex. `<ac:structured-macro ac:name="toc"><ac:parameter ac:name="maxLevel">3</ac:parameter></ac:structured-macro>`
// → `<div data-codoc-toc="maxLevel=3">toc</div>`
function convertTocMacros(html: string): string {
  return html.replace(TOC_MACRO_RE, (macro) => {
    const params = [...macro.matchAll(/<ac:parameter\b[^>]*ac:name="([^"]+)"[^>]*>([\s\S]*?)<\/ac:parameter>/g)]
      .map(([, k, v]) => [k, decodeHtmlEntities(v).trim()] as [string, string])
      .filter(([k, v]) => v !== "" && TOC_DEFAULTS[k] !== v);
    return `<div data-codoc-toc="${escapeAttr(tocMarker(params))}">toc</div>`;
  });
}

// Dates → 📅 YYYY-MM-DD.
// Ex. `<time datetime="2026-01-22">...</time>` → `📅 2026-01-22`
function convertTimeElements(html: string): string {
  html = html.replace(/<time[^>]*datetime="([^"]+)"[^>]*>[\s\S]*?<\/time>/g, (_, dt: string) => `📅 ${dt}`);
  html = html.replace(/<time[^>]*datetime="([^"]+)"[^>]*\/>/g, (_, dt: string) => `📅 ${dt}`);
  html = html.replace(/<time[^>]*>[\s\S]*?<\/time>/g, "");
  return html.replace(/<time[^>]*\/>/g, "");
}

// info/note/warning/tip/expand → blockquote typé, de la plus interne à la plus externe (ex. expand contenant un info).
// Ex. `<ac:structured-macro ac:name="info">...</ac:structured-macro>` → `<blockquote data-macro-type="info">...</blockquote>`
const RICH_BODY_MACRO_START_RE = new RegExp(`<ac:structured-macro[^>]*ac:name="(?:${RICH_BODY_MACRO_TYPES_PATTERN})"[^>]*>`, "g");
const RICH_BODY_MACRO_RE = new RegExp(
  `^(<ac:structured-macro[^>]*ac:name="(${RICH_BODY_MACRO_TYPES_PATTERN})"[^>]*>)([\\s\\S]*)<\\/ac:structured-macro>$`,
);
function convertRichBodyMacros(html: string): string {
  const starts = [...html.matchAll(RICH_BODY_MACRO_START_RE)].map((m) => m.index);
  for (const start of starts.reverse()) {
    const end = findElementEnd(html, start, "ac:structured-macro");
    const macro = html.slice(start, end).replace(RICH_BODY_MACRO_RE, (_, open: string, type: string, inner: string) => richMacroToBlockquote(type, inner, open));
    html = html.slice(0, start) + macro + html.slice(end);
  }
  return html;
}

// Macro code → <pre><code>.
// Ex. `<ac:structured-macro ac:name="code">...<![CDATA[const x = 1]]>...</ac:structured-macro>` → `<pre><code class="language-js">const x = 1</code></pre>`
function convertCodeMacros(html: string): string {
  return html.replace(
    /<ac:structured-macro[^>]*ac:name="code"[^>]*>([\s\S]*?)<\/ac:structured-macro>/g,
    (_, inner: string) => {
      // Langage tel que le réémet le publish (`none` → bloc sans langage), sinon le .md change au pull suivant.
      const raw = macroParam(inner, "language");
      const lang = raw && confluenceLanguage(raw) !== "none" ? confluenceLanguage(raw) : "";
      const code = inner.match(/<!\[CDATA\[([\s\S]*?)\]\]>/)?.[1] ?? "";
      // Recolle un CDATA scindé par escapeCdata côté publish (`]]><![CDATA[>` → `]]>`).
      const unescaped = code.replace(/\]\]>\s*<!\[CDATA\[>/g, "]]>");
      const width = blockWidthAttr(macroBlockWidth(macroParam(inner, "breakoutMode"), macroParam(inner, "breakoutWidth")));
      const widthAttr = width ? ` data-block-width="${width}"` : "";
      return `<pre${widthAttr}><code${lang ? ` class="language-${lang}"` : ""}>${escapeXml(unescaped)}</code></pre>`;
    },
  );
}

// Attachment intégré → <img>/<video>/<a> selon le type.
// Ex. `<ac:image><ri:attachment ri:filename="photo.png"/></ac:image>` → `<img src="img/photo.png" alt="photo.png">`
// Image d'une autre page traitée en premier (sinon le motif d'image locale l'englobe jusqu'à l'image suivante).
// Taille, mise en page et texte alternatif de l'image, tirés de sa balise `<ac:image …>` (vide pour la macro view-file).
const displayOf = (full: string) => ({
  ...imageDisplayFromTag(full.match(/^<ac:image\b[^>]*>/)?.[0] ?? ""),
  caption: captionFromImage(full),
});

function convertImages(html: string, imgRelPath?: string): string {
  html = html.replace(CROSS_PAGE_IMAGE_PATTERN, (full, rawFilename: string, pageAttrs: string) => {
    const page = pageRefFromAttrs(pageAttrs);
    return page ? renderCrossPageImage(rawFilename, page, imgRelPath, displayOf(full)) : full;
  });
  html = html.replace(ATTACHMENT_LINK_PATTERN, (_, rawFilename: string, plainText?: string, richHtml?: string) =>
    renderAttachmentLink(rawFilename, plainText !== undefined ? escapeXml(plainText) : richHtml, imgRelPath));
  for (const pattern of EMBEDDED_ATTACHMENT_PATTERNS) {
    html = html.replace(pattern, (full: string, rawFilename: string) =>
      renderAttachmentTag(rawFilename, imgRelPath, displayOf(full), full.startsWith("<ac:image")));
  }
  return html.replace(
    /<ac:image[^>]*>(?:(?!<\/ac:image>)[\s\S])*?<ri:url[^>]*ri:value="([^"]+)"[^>]*\/>[\s\S]*?<\/ac:image>/g,
    (full: string, url: string) => {
      const {alt, caption, ...display} = displayOf(full);
      const title = caption ? ` title="${escapeAttr(caption)}"` : "";
      return `<img src="${url}" alt="${escapeAttr(alt ?? "")}"${title}${htmlImageAttrs(display)}>`;
    },
  );
}

// Lien vers une page Confluence → `<a href="confluence-page:…">` (titre, espace, ancre, apparence), libellé conservé.
// Ex. `<ac:link ac:anchor="x"><ri:page ri:space-key="EP" ri:content-title="T" /><ac:link-body>T</ac:link-body></ac:link>`
// → `<a href="confluence-page://EP/T#x">T</a>`
function convertPageLinks(html: string): string {
  return html.replace(PAGE_LINK_RE, (full, linkAttrs: string, pageAttrs: string, richBody?: string, plainBody?: string) => {
    const title = xmlAttr(pageAttrs, "ri:content-title");
    if (!title) return full;
    const href = formatPageHref({
      title,
      spaceKey: xmlAttr(pageAttrs, "ri:space-key"),
      anchor: xmlAttr(linkAttrs, "ac:anchor"),
      card: xmlAttr(linkAttrs, "ac:card-appearance"),
    });
    return `<a href="${escapeAttr(href)}">${plainBody !== undefined ? escapeXml(plainBody) : (richBody ?? "")}</a>`;
  });
}

// Un seul paragraphe (le contenu ne franchit aucune autre balise <p>/</p>).
const ONE_PARAGRAPH = /<p(?:\s[^>]*)?>((?:(?!<\/?p[\s>/])[\s\S])*?)<\/p>/.source;

// Blancs, `&nbsp;` et `<br>` en début / fin de bloc : invisibles, et retirés au publish (trim) → retirés dès le pull.
// Ex. `<p>&nbsp;Texte<br/><br/></p>` → `<p>Texte</p>`
const EDGE_SPACE = /(?:\s|&nbsp;|&#160;|&#xa0;|<br\s*\/?>)+/.source;
const EDGE_BLOCK = "p|li|td|th|h[1-6]";
function trimBlockEdges(html: string): string {
  return html
    .replace(new RegExp(`(<(?:${EDGE_BLOCK})(?:\\s[^>]*)?>)${EDGE_SPACE}`, "gi"), "$1")
    .replace(new RegExp(`${EDGE_SPACE}(<\\/(?:${EDGE_BLOCK})>)`, "gi"), "$1");
}

// Paragraphes vides : supprimés au publish → retirés dès le pull.
// Ex. `<td><p>1</p><p></p></td>` → `<td><p>1</p></td>`
const stripEmptyParagraphs = (html: string): string => html.replace(/<p(?:\s[^>]*)?(?:\/>|>\s*<\/p>)/gi, "");

// Listes de même type côte à côte : la seconde est marquée pour recevoir l'autre puce markdown (`*` / `1)`),
// sinon elles fusionneraient au publish.
// Ex. `<ul><li>a</li></ul><ul><li>b</li></ul>` → `<ul><li>a</li></ul><ul data-list-break><li>b</li></ul>`
const markAdjacentLists = (html: string): string => html.replace(/(<\/(ul|ol)>\s*)<\2(?=[\s>])/gi, "$1<$2 data-list-break");

const LIST_BLOCK = /<\/?(?:p|ul|ol|li|table|tr|td|th|div|blockquote|pre|h[1-6])\b/.source;

// Texte libre entre un paragraphe et une sous-liste (ou la fin de l'item) → paragraphe, comme le réémet le publish.
// Ex. `<li><p>Titre</p><img src="a.png"><ul>…` → `<li><p>Titre</p><p><img src="a.png"></p><ul>…`
function wrapLooseListItemText(html: string): string {
  return html.replace(
    new RegExp(`<\\/p>((?:(?!${LIST_BLOCK})[\\s\\S])+?)(?=<\\/li>|<[uo]l[\\s>])`, "gi"),
    (match, text: string) => (text.trim() ? `</p><p>${text}</p>` : match),
  );
}

// Cellule à <p> UNIQUE → contenu inline. Le contenu ne peut pas franchir un autre <p>/</p> (motif « tempéré ») :
// sinon `[\s\S]*?` s'étirait jusqu'au prochain `</p></td>`, fusionnant les paragraphes en HTML invalide,
// voire débordant sur les cellules suivantes (coût quadratique). `\b` : <pre>/<param> ne bloquent pas.
// Un <p> porteur d'attributs (hors local-id) est conservé : son info (alignement…) survit au round-trip.
// Ex. `<td><p>Contenu</p></td>` → `<td>Contenu</td>` ; `<td><p>A</p><p>B</p></td>` → inchangé
const SINGLE_PARAGRAPH_CELL_RE =
  /<(th|td)([^>]*)>\s*<p(\s[^>]*)?>((?:(?!<\/?p[\s>/])[\s\S])*?)<\/p>\s*<\/(th|td)>/gi;

function collapseSingleParagraphCells(html: string): string {
  return html.replace(
    SINGLE_PARAGRAPH_CELL_RE,
    (match, open: string, attrs: string, pAttrs: string | undefined, content: string, close: string) => {
      if (open.toLowerCase() !== close.toLowerCase()) return match;
      if ((pAttrs ?? "").replace(/\s+(?:ac:)?local-id="[^"]*"/g, "").trim()) return match;
      return `<${open}${attrs}>${content}</${close}>`;
    },
  );
}

// Item de liste à <p> unique (suivi ou non de sous-listes) → contenu inline, comme le réémet le publish.
// Sinon Turndown aère la liste et le .md change au pull suivant.
// Ex. `<li><p>Texte</p><ul>…</ul></li>` → `<li>Texte<ul>…</ul></li>`
function collapseSingleParagraphListItems(html: string): string {
  return html.replace(
    new RegExp(`<li(\\s[^>]*)?>\\s*${ONE_PARAGRAPH}\\s*(?=<\\/li>|<[uo]l[\\s>])`, "gi"),
    (_, attrs: string | undefined, content: string) => `<li${attrs ?? ""}>${content}`,
  );
}

const TABLE_TAG = /<\/?(?:table|colgroup|col|thead|tbody|tfoot|tr|th|td)\b[^>]*>/.source;

// Tableaux (toujours gardés en HTML, colgroup compris) : blancs entre balises de structure supprimés,
// la mise en forme est refaite par `formatTableBlocks`.
// Ex. `<table><colgroup>\n<col/></colgroup>\n<tbody>` → `<table><colgroup><col/></colgroup><tbody>`
function normalizeTables(html: string): string {
  return html.replace(new RegExp(`(${TABLE_TAG})\\s+(?=${TABLE_TAG})`, "gi"), "$1");
}

// Macros que le pull convertit (les autres sont préservées).
const KNOWN_MACRO_RE = new RegExp(`^<ac:structured-macro[^>]*ac:name="(?:status|jira|code|view-file|drawio|toc|${RICH_BODY_MACRO_TYPES_PATTERN})"`);

const EXCERPT_OPEN_RE = /^<ac:structured-macro[^>]*ac:name="excerpt"[^>]*>/;

// Extrait convertible en marqueurs `<!-- excerpt:nom -->` : seul paramètre `name` (republié tel quel), nom tenant
// dans un commentaire, hors tableau (gardé en HTML). Sinon (hidden…) l'extrait reste préservé tel quel.
// Ex. `<ac:structured-macro ac:name="excerpt"><ac:parameter ac:name="name">Diagramme</ac:parameter><ac:rich-text-body>…` → true
function isConvertibleExcerpt(html: string, start: number, tagEnd: number): boolean {
  const before = html.slice(0, start);
  if ((before.match(/<table\b/g)?.length ?? 0) > (before.match(/<\/table>/g)?.length ?? 0)) return false;
  const params = html.slice(tagEnd).match(/^((?:\s*<ac:parameter\b[^>]*>[^<]*<\/ac:parameter>)*)\s*<ac:rich-text-body>/)?.[1];
  if (params === undefined) return false;
  if ([...params.matchAll(/ac:name="([^"]*)"/g)].some((m) => m[1] !== "name")) return false;
  return !/-->|[\r\n]/.test(decodeHtmlEntities(macroParam(params, "name") ?? ""));
}

// Extrait (convertible, les autres sont déjà préservés) → div porteur du nom (marqueurs `<!-- excerpt -->` au turndown),
// contenu converti normalement (draw.io, images… compris).
// Ex. `<ac:structured-macro ac:name="excerpt"><ac:parameter ac:name="name">Sch&eacute;mas</ac:parameter><ac:rich-text-body><p>a</p></ac:rich-text-body></ac:structured-macro>`
// → `<div data-codoc-excerpt="Schémas"><p>a</p></div>`
function convertExcerptMacros(html: string): string {
  const starts = [...html.matchAll(/<ac:structured-macro[^>]*ac:name="excerpt"[^>]*>/g)].map((m) => m.index);
  for (const start of starts.reverse()) {
    const end = findElementEnd(html, start, "ac:structured-macro");
    const macro = html.slice(start, end);
    const bodyStart = macro.indexOf("<ac:rich-text-body>");
    const name = decodeHtmlEntities(macroParam(macro.slice(0, bodyStart), "name") ?? "");
    const body = macro.slice(bodyStart + "<ac:rich-text-body>".length).replace(/<\/ac:rich-text-body>\s*<\/ac:structured-macro>$/, "");
    html = `${html.slice(0, start)}<div data-codoc-excerpt="${escapeAttr(name)}">${body}</div>${html.slice(end)}`;
  }
  return html;
}

/** Plages [début, fin[ des macros inconnues les plus externes. Le contenu des macros connues est parcouru.
 *  Ex. `unknownMacroSpans('<ac:structured-macro ac:name="x"></ac:structured-macro>')` → `[[0, 54]]` */
export function unknownMacroSpans(html: string): Array<[number, number]> {
  const spans: Array<[number, number]> = [];
  let pos = 0;
  for (let start = html.indexOf("<ac:structured-macro", pos); start !== -1; start = html.indexOf("<ac:structured-macro", pos)) {
    const tagEnd = html.indexOf(">", start) + 1 || html.length;
    const open = html.slice(start, tagEnd);
    if (
      KNOWN_MACRO_RE.test(open) ||
      (EXCERPT_OPEN_RE.test(open) && isConvertibleExcerpt(html, start, tagEnd)) ||
      isConvertibleCustomPanel(open, html.slice(tagEnd))
    ) {
      pos = tagEnd; // macro connue : on descend dans son contenu
      continue;
    }
    pos = findElementEnd(html, start, "ac:structured-macro"); // macro entière, imbrications comprises
    spans.push([start, pos]);
  }
  return spans;
}

// Macro inconnue (whiteboard…) → sentinelle préservée. Faite avant toute conversion (drawio compris, cf.
// drawio-diagrams.ts) : le XML préservé reste celui de Confluence, restauré tel quel au publish.
// Ex. `<ac:structured-macro ac:name="whiteboard">...</ac:structured-macro>` → `<div data-confluence-macro="PGFjOnN0…"></div>`
function preserveUnknownMacros(html: string): string {
  const parts: string[] = [];
  let pos = 0;
  for (const [start, end] of unknownMacroSpans(html)) {
    parts.push(html.slice(pos, start), preserveRichContentAsSentinel(html.slice(start, end)));
    pos = end;
  }
  parts.push(html.slice(pos));
  return parts.join("");
}

// Emojis → texte : code court Atlassian (`:info:`) ou caractère Unicode (`📄`), republiés en emoji (cf. emoticons.ts).
// Ex. `<ac:emoticon ac:name="tick" ac:emoji-id="atlassian-check_mark" … />` → `:check_mark:`
function convertEmoticons(html: string): string {
  return html.replace(/<ac:emoticon\b([^>]*?)\/?>(?:\s*<\/ac:emoticon>)?/g, (_, attrs: string) => {
    const read = (name: string) => xmlAttr(attrs, name);
    const text = emoticonText({
      "ac:name": read("ac:name"),
      "ac:emoji-id": read("ac:emoji-id"),
      "ac:emoji-shortname": read("ac:emoji-shortname"),
      "ac:emoji-fallback": read("ac:emoji-fallback"),
    });
    return escapeXml(text);
  });
}

// Mises en page → `<div>` porteurs (écrits en commentaires `<!-- layout … -->` par turndown) ; section pleine largeur
// à une colonne déballée.
// Ex. `<ac:layout-section ac:type="two_equal" ac:breakout-mode="wide"><ac:layout-cell>a</ac:layout-cell>…`
// → `<div data-layout-section="two_equal wide"><div data-layout-cell="1">a</div>…`
function convertLayouts(html: string): string {
  html = html.replace(/<\/?ac:layout(?:\s[^>]*)?>/g, "");
  return html.replace(/<ac:layout-section\b([^>]*)>([\s\S]*?)<\/ac:layout-section>/g, (_, attrs: string, inner: string) => {
    const cells = [...inner.matchAll(/<ac:layout-cell\b[^>]*?(?:\/>|>([\s\S]*?)<\/ac:layout-cell>)/g)].map((m) => m[1] ?? "");
    const spec = {
      type: xmlAttr(attrs, "ac:type") ?? "fixed-width",
      mode: xmlAttr(attrs, "ac:breakout-mode") ?? "default",
      width: xmlAttr(attrs, "ac:breakout-width"),
    };
    if (isPlainSection(spec, cells.length)) return cells.join("");
    const columns = cells.map((c) => `<div data-layout-cell="1">${c}</div>`).join("");
    return `<div data-layout-section="${escapeAttr(formatLayoutSpec(spec))}">${columns}</div>`;
  });
}

/** Libellé d'une mention dont le nom n'a pas pu être résolu (compte supprimé, 404, réseau…). */
export const UNKNOWN_USER_LABEL = "Utilisateur inconnu";

// Mention utilisateur → lien `user:<accountId>` (schéma relu par le publish, cf. markdownToConfluence/links.ts).
// ri:local-id et le corps de lien éventuel sont abandonnés : Confluence régénère l'un et affiche le nom pour l'autre.
// Doit passer APRÈS preserveUnknownMacros : un <ri:user> dans une macro préservée (échappée) reste intact.
// Ex. `<ac:link><ri:user ri:account-id="712020:abc" ri:local-id="x" /></ac:link>` → `<a href="user:712020:abc">@Jean Dupont</a>`
const USER_MENTION_RE =
  /(?:<ac:link\b[^>]*>\s*)?<ri:user\b([^>]*?)\/?>(?:\s*<ac:(?:plain-text-)?link-body>[\s\S]*?<\/ac:(?:plain-text-)?link-body>)?(?:\s*<\/ac:link>)?/g;

function convertUserMentions(html: string, userNames?: ReadonlyMap<string, string>): string {
  return html.replace(USER_MENTION_RE, (match, attrs: string) => {
    const accountId = attrs.match(/\bri:account-id="([^"]+)"/)?.[1];
    if (!accountId) return match; // ancien format (ri:userkey/ri:username) : non géré, laissé au nettoyage final
    const name = userNames?.get(accountId) ?? UNKNOWN_USER_LABEL;
    return `<a href="user:${accountId}">@${escapeXml(name)}</a>`;
  });
}

// Nettoyage final : attributs propriétaires, <hr>, balises ac:/ri: restantes.
// Ex. `<ac:layout><ac:layout-cell>Texte</ac:layout-cell></ac:layout>` → `Texte`
function stripFinalArtifacts(html: string): string {
  html = html.replace(/\s+(?:local-id|ac:local-id|data-datasource)="[^"]*"/g, "");
  // Carte de lien dans le texte gardée (republiée en carte) ; les autres apparences retirées.
  html = html.replace(/\s+data-card-appearance="(?!inline")[^"]*"/g, "");
  // Largeur et alignement gardés sur les tableaux, mise en page sur les images (cf. convertImages).
  // Séparateur : largeur gardée (`<hr data-layout="wide" data-width="760">` → `<hr data-block-width="wide 760"/>`).
  html = html.replace(/<hr\b[^>]*>/g, (tag) => {
    const width = blockWidthAttr(macroBlockWidth(tag.match(/\sdata-layout="([a-z-]+)"/)?.[1], tag.match(/\sdata-width="(\d+)"/)?.[1]));
    return width ? `<hr data-block-width="${width}"/>` : "<hr/>";
  });
  html = html.replace(/<(?!table\b|img\b|video\b|hr\b)[a-z][^>]*>/gi, (tag) => tag.replace(/\s+(?:data-table-width|data-layout)="[^"]*"/g, ""));
  // Blanc entre deux images / vidéos blocs retiré : sinon ligne vide de trop entre elles au pull.
  html = html.replace(
    /(<img\b[^>]*\sdata-layout="[^"]*"[^>]*>|<\/video>)\s+(?=<(?:img|video)\b[^>]*\sdata-layout=")/g,
    "$1",
  );
  return html.replace(/<\/?(?:ac|ri):[a-z-]+(?:\s[^>]*)?\/?>/g, "");
}

export function preprocessStorage(
  xml: string,
  imgRelPath?: string,
  baseUrl?: string,
  userNames?: ReadonlyMap<string, string>,
): string {
  // Base URL Jira = domaine Confluence sans /wiki.
  const jiraBase = baseUrl ? baseUrl.replace(/\/wiki\/?$/, "").replace(/\/$/, "") : "";

  const PREPROCESS_STEPS: Array<(html: string) => string> = [
    stripGeneratedBanner,
    convertTocMacros,
    preserveUnknownMacros, // avant toute conversion : XML d'origine intact
    convertExcerptMacros,
    convertTaskLists,
    convertAdfPanels, // avant preserveDrawioMacros, qui préserve toute extension ADF
    convertSwaggerExtensions, // idem
    preserveDrawioMacros,
    (html) => convertJiraElements(html, jiraBase),
    convertTimeElements,
    convertCustomPanels,
    convertRichBodyMacros,
    convertStatusMacros,
    convertCodeMacros,
    (html) => convertImages(html, imgRelPath),
    convertPageLinks,
    (html) => convertUserMentions(html, userNames), // après preserveUnknownMacros
    convertEmoticons,
    convertLayouts,
    trimBlockEdges,
    stripEmptyParagraphs,
    markAdjacentLists,
    wrapLooseListItemText,
    markTableFragments, // avant stripFinalArtifacts, qui retire les balises ac:
    normalizeTables,
    collapseSingleParagraphCells,
    collapseSingleParagraphListItems,
    stripFinalArtifacts,
  ];

  return PREPROCESS_STEPS.reduce((html, step) => step(html), xml);
}
