import TurndownService from "turndown";
// @ts-ignore
import { gfm } from "turndown-plugin-gfm";

import { NATIVE_QUOTE_MARKER } from "../shared/macro-types.js";
import { formatBlockWidth, parseBlockWidthAttr } from "../shared/block-width.js";
import { PRESERVED_MACRO_ATTR } from "../shared/preserved-macros.js";
import { PAGE_LINK_SCHEME } from "../shared/page-link-ref.js";
import { escapeAttr } from "../shared/xml-escaping.js";
import { isAtlassianEmoji } from "../shared/emoticons.js";
import { compactTables } from "../shared/table-compact.js";
import { isDefaultImageAlt } from "../shared/image-attachments.js";

let cached: TurndownService | undefined;

// Balises qui ouvrent un bloc HTML CommonMark (type 6) : après une ligne vide, un fragment de tableau qui commence
// par l'une d'elles est relu comme HTML (pas comme paragraphe markdown).
const HTML_BLOCK_TAGS = new Set([
  "ADDRESS", "ARTICLE", "ASIDE", "BLOCKQUOTE", "CAPTION", "CENTER", "COL", "COLGROUP", "DD", "DETAILS", "DIALOG", "DIR",
  "DIV", "DL", "DT", "FIELDSET", "FIGCAPTION", "FIGURE", "FOOTER", "FORM", "H1", "H2", "H3", "H4", "H5", "H6", "HEADER",
  "HR", "LI", "MAIN", "MENU", "NAV", "OL", "P", "SECTION", "SUMMARY", "TABLE", "TBODY", "TD", "TFOOT", "TH", "THEAD", "TR", "UL",
]);
const SPLIT_MARK = "";

/** Cellules propres à `table` (pas celles des tableaux imbriqués). */
function ownCells(node: any, out: any[] = []): any[] {
  for (const child of Array.from(node.childNodes ?? []) as any[]) {
    if (child.nodeName === "TD" || child.nodeName === "TH") out.push(child);
    else if (child.nodeType === 1 && child.nodeName !== "TABLE") ownCells(child, out);
  }
  return out;
}

/** Nœud suivant hors blancs. */
function nextSignificant(node: any): any {
  let n = node.nextSibling;
  while (n && n.nodeType === 3 && !(n.textContent ?? "").trim()) n = n.nextSibling;
  return n;
}

/**
 * Tableau HTML dont les panneaux (`<blockquote data-macro-type>`) posés directement dans une cellule sont écrits en
 * markdown `> [type]`, entre deux lignes vides : le HTML autour reste des blocs HTML, le panneau un vrai blockquote.
 * Le panneau reste en HTML quand la coupure serait relue autrement : tableau imbriqué (liste, citation, cellule) ou
 * panneau suivi de texte / d'une balise inline.
 * Ex. `<table><tbody><tr><td><blockquote data-macro-type="info"><p>x</p></blockquote></td></tr></tbody></table>`
 * → `<table><tbody><tr><td>\n\n> [info]\n>\n> x\n\n</td></tr></tbody></table>`
 */
function tableWithMarkdownPanels(table: any, service: TurndownService): string {
  for (let p = table.parentNode; p; p = p.parentNode) {
    if (["LI", "BLOCKQUOTE", "TD", "TH"].includes(p.nodeName)) return table.outerHTML;
  }
  const clone = table.cloneNode(true);
  const panels: string[] = [];
  for (const cell of ownCells(clone)) {
    for (const child of Array.from(cell.childNodes) as any[]) {
      if (child.nodeName !== "BLOCKQUOTE" || !child.getAttribute("data-macro-type")) continue;
      const next = nextSignificant(child);
      if (next && (next.nodeType !== 1 || !HTML_BLOCK_TAGS.has(next.nodeName))) continue;
      panels.push(service.turndown(child.outerHTML).trim());
      cell.replaceChild(clone.ownerDocument.createTextNode(`${SPLIT_MARK}${panels.length - 1}${SPLIT_MARK}`), child);
    }
  }
  if (!panels.length) return table.outerHTML;
  return (clone.outerHTML as string)
    .split(new RegExp(`\\s*${SPLIT_MARK}(\\d+)${SPLIT_MARK}\\s*`))
    .map((part, i) => (i % 2 ? panels[Number(part)] : part))
    .filter(Boolean)
    .join("\n\n");
}

const INLINE_PARENTS = new Set(["SPAN", "A", "STRONG", "B", "EM", "I", "U", "S", "DEL", "SUB", "SUP", "CODE", "FONT"]);
// Parents où une image reste dans le flux (pas isolée dans son propre paragraphe).
const IMAGE_INLINE_CONTEXT = new Set([...INLINE_PARENTS, "P", "LI", "TD", "TH", "H1", "H2", "H3", "H4", "H5", "H6"]);

/** Caractère du texte voisin de `node` (avant ou après), en remontant les parents inline ; "" en bord de bloc. */
function neighbourChar(node: any, dir: "previousSibling" | "nextSibling"): string {
  let n = node;
  while (n && !n[dir] && n.parentNode && INLINE_PARENTS.has(n.parentNode.nodeName)) n = n.parentNode;
  const sibling = n?.[dir];
  if (!sibling) return "";
  if (sibling.nodeName === "BR") return "\n";
  const text: string = sibling.textContent ?? "";
  return dir === "previousSibling" ? text.slice(-1) : text.slice(0, 1);
}

const isSpace = (c: string): boolean => c === "" || /\s/u.test(c);
const isPunct = (c: string): boolean => /[\p{P}\p{S}]/u.test(c);
const leftFlanking = (prev: string, next: string): boolean => !isSpace(next) && (!isPunct(next) || isSpace(prev) || isPunct(prev));
const rightFlanking = (prev: string, next: string): boolean => !isSpace(prev) && (!isPunct(prev) || isSpace(next) || isPunct(next));

/**
 * Le délimiteur `d` (`_`, `*`, `**`) autour de `content` sera-t-il relu comme emphase (règles de flanc CommonMark) ?
 * Ex. `_` entre `comptes` et `.` → non (intra-mot) ; `**` entre `Nom` et `<span…>` → non (ponctuation collée à un mot).
 */
function delimiterWorks(d: string, node: any, content: string): boolean {
  const before = /^\s/u.test(node.textContent ?? "") ? " " : neighbourChar(node, "previousSibling");
  const after = /\s$/u.test(node.textContent ?? "") ? " " : neighbourChar(node, "nextSibling");
  const text = content.replace(/[\uE000\uE001]/g, ""); // marqueurs d'échappement de début de ligne (jamais gardés ici)
  const first = text.slice(0, 1);
  const last = text.slice(-1);
  const underscore = d.startsWith("_");
  const opens = leftFlanking(before, first) && (!underscore || !rightFlanking(before, first) || isPunct(before));
  const closes = rightFlanking(last, after) && (!underscore || !leftFlanking(last, after) || isPunct(after));
  return opens && closes;
}

/** Emphase markdown relisible telle quelle au publish, sinon balise HTML (ex. italique au milieu d'un mot). */
function emphasis(delimiters: string[], tag: string) {
  return (content: string, node: any): string => {
    if (!content.trim()) return "";
    const d = delimiters.find((x) => delimiterWorks(x, node, content));
    return d ? `${d}${content}${d}` : `<${tag}>${content}</${tag}>`;
  };
}

// Échappements « de début de ligne » (`-`, `+ `, `=`, `#`, `~~~`, `>`, `1. `) : Turndown les applique en tête de
// CHAQUE nœud texte, même en milieu de ligne, donc selon le découpage HTML, qui bouge au republish
// (ex. `<span>* </span>=&gt;` → `\=>`, puis `<span>*</span> =&gt;` → `=>`). Marqués ici, tranchés par
// resolveLineStartEscapes sur la ligne markdown finale.
const LINE_START = "\uE000";
const BACKSLASH = "\uE001";
const INLINE_ESCAPES: [RegExp, string][] = [
  [/\\/g, "\\\\"], [/\*/g, "\\*"], [/`/g, "\\`"], [/\[/g, "\\["], [/\]/g, "\\]"], [/_/g, "\\_"],
  // `<` devant un nom de balise : sinon relu comme HTML au publish. Ex. `<typefichier> = 0B` → `\<typefichier> = 0B`
  [/<(?=[A-Za-z/!?])/g, "\\<"],
];
const LINE_START_ESCAPES: [RegExp, string][] = [
  [/^-/, `${BACKSLASH}-`], [/^\+ /, `${BACKSLASH}+ `], [/^(=+)/, `${BACKSLASH}$1`], [/^(#{1,6}) /, `${BACKSLASH}$1 `],
  [/^~~~/, `${BACKSLASH}~~~`], [/^>/, `${BACKSLASH}>`], [/^(\d+)\. /, `$1${BACKSLASH}. `],
];

// `_` d'un code court d'emoji connu laissé tel quel : entre deux lettres, il n'ouvre pas d'emphase.
// Ex. `:check\_mark:` → `:check_mark:`
const unescapeEmojiShortcodes = (md: string): string =>
  md.replace(/:([a-z]+(?:\\_[a-z]+)+):/g, (m, name: string) => {
    const plain = name.replace(/\\_/g, "_");
    return isAtlassianEmoji(plain) ? `:${plain}:` : m;
  });

function escapeMarkdown(text: string): string {
  const escaped = unescapeEmojiShortcodes(INLINE_ESCAPES.reduce((s, [re, by]) => s.replace(re, by), text));
  const lineStart = LINE_START_ESCAPES.find(([re]) => re.test(escaped));
  return lineStart ? LINE_START + escaped.replace(lineStart[0], lineStart[1]) : escaped;
}

/** Préfixe de ligne fait seulement de balisage de bloc (indentation, `>`, puce, `1.`, `#`, case à cocher). */
const BLOCK_PREFIX = /^(?:[ \t]*(?:>|[-+*]|\d+[.)]|#{1,6}|\[[ xX]\])(?=[ \t]|$))*[ \t]*$/;

/**
 * Garde l'antislash d'un échappement de début de ligne seulement si le texte ouvre vraiment la ligne markdown.
 * Ex. `"\uE000\uE001- a"` → `"\\- a"` ; `"**x** \uE000\uE001=> y"` → `"**x** => y"`
 */
export function resolveLineStartEscapes(md: string): string {
  if (!md.includes(LINE_START)) return md;
  return md
    .split("\n")
    .map((line) => {
      let out = "";
      let last = 0;
      for (const m of line.matchAll(/\uE000([^\uE001]*)\uE001/g)) {
        out += line.slice(last, m.index);
        out += BLOCK_PREFIX.test(out) ? `${m[1]}\\` : m[1];
        last = (m.index ?? 0) + m[0].length;
      }
      return out + line.slice(last);
    })
    .join("\n")
    .replace(/[\uE000\uE001]/g, "");
}

/** Instance mémoïsée : TurndownService + ses règles n'ont pas d'état entre deux `.turndown()`. */
export function buildTurndown(): TurndownService {
  if (cached) return cached;
  const td = new TurndownService({
    headingStyle: "atx",
    codeBlockStyle: "fenced",
    bulletListMarker: "-",
    hr: "---",
    fence: "```",
    // Colonne vide : son marqueur reste (sinon les colonnes suivantes se décalent).
    // Tâche sans texte : gardée (`- [ ]`). Macro préservée (div vide portant son XML en base64) : écrite telle quelle.
    blankReplacement: (_content: string, node: any) =>
      node.nodeName === "DIV" && node.getAttribute?.("data-layout-cell") ? "\n\n<!-- column -->\n\n"
        : node.nodeName === "DIV" && node.getAttribute?.("data-confluence-macro") ? `\n\n<div data-confluence-macro="${node.getAttribute("data-confluence-macro")}"></div>\n\n`
        : node.nodeName === "DIV" && node.getAttribute?.("data-ac-task") ? `\n- ${node.getAttribute("data-status") === "complete" ? "[x]" : "[ ]"}`
        : node.isBlock ? "\n\n" : "",
  });

  td.use(gfm);
  td.escape = escapeMarkdown;

  // Gras / italique : `**` / `_` (puis `*`) seulement si le publish les relira comme emphase, sinon HTML.
  td.addRule("emphasis-flanking", { filter: ["em", "i"], replacement: emphasis(["_", "*"], "em") });
  td.addRule("strong-flanking", { filter: ["strong", "b"], replacement: emphasis(["**"], "strong") });

  // Listes côte à côte (cf. markAdjacentLists) : puce alternée `-`/`*` (ou `1.`/`1)`), seul moyen markdown de les
  // garder distinctes. Sinon, rendu identique à la règle par défaut de turndown.
  td.addRule("list-item-break", {
    filter: (node: any) => node.nodeName === "LI" && node.parentNode?.getAttribute?.("data-list-break") != null,
    replacement: (content: string, node: any) => {
      const list = node.parentNode;
      let rank = 0;
      for (let prev = list; prev?.getAttribute?.("data-list-break") != null; ) {
        rank++;
        prev = prev.previousElementSibling;
        if (prev?.nodeName !== list.nodeName) break;
      }
      const alt = rank % 2 === 1;
      const body = content.replace(/^\n+/, "").replace(/\n+$/, "\n").replace(/\n/gm, "\n    ");
      let prefix = `${alt ? "*" : "-"}   `;
      if (list.nodeName === "OL") {
        const start = list.getAttribute("start");
        const index = Array.prototype.indexOf.call(list.children, node);
        prefix = `${start ? Number(start) + index : index + 1}${alt ? ")" : "."}  `;
      }
      return prefix + body + (node.nextSibling && !body.endsWith("\n") ? "\n" : "");
    },
  });

  // <u> et <span style="color:…"> : pas d'équivalent GFM → conservés en HTML.
  td.addRule("underline", {
    filter: ["u"],
    replacement: (content: string) => `<u>${content}</u>`,
  });

  // <video> (attachment vidéo intégré via <ac:image> côté Confluence - voir
  // convertImages/classifyAttachment) : pas d'équivalent markdown → conservé en HTML brut, largeur et mise en page gardées.
  // Vidéo bloc : balise ouvrante seule sur sa ligne (bloc HTML), republiée en bloc.
  // Ex. `<video src="img/v.mp4" width="800" data-layout="center">v.mp4</video>` → `<video src="img/v.mp4" controls width="800" data-layout="center">\n</video>`
  td.addRule("video", {
    filter: ["video"],
    replacement: (_content: string, node: any) => {
      const [src, width, layout] = ["src", "width", "data-layout"].map((name) => node.getAttribute(name) ?? "");
      const open =
        `<video src="${escapeAttr(src)}" controls${width ? ` width="${escapeAttr(width)}"` : ""}` +
        `${layout ? ` data-layout="${escapeAttr(layout)}"` : ""}>`;
      return layout && !IMAGE_INLINE_CONTEXT.has(node.parentNode?.nodeName) ? `\n\n${open}\n</video>\n\n` : `${open}</video>`;
    },
  });

  td.addRule("color-span", {
    filter: (node: any) => node.nodeName === "SPAN" && /\bcolor\b/.test(node.getAttribute("style") ?? ""),
    replacement: (content: string, node: any) => `<span style="${node.getAttribute("style") ?? ""}">${content}</span>`,
  });

  // Badge status : ajouté APRÈS color-span pour gagner (cf. gotcha unshift ci-dessus).
  td.addRule("confluence-status", {
    filter: (node: any) => node.nodeName === "SPAN" && !!node.getAttribute("data-confluence-status"),
    replacement: (content: string, node: any) => {
      // Style d'affichage non écrit : la couleur suffit (aperçu stylé par attribut, publish en macro status).
      const colour: string = node.getAttribute("data-confluence-status") ?? "Grey";
      return `<span data-confluence-status="${colour}">${content}</span>`;
    },
  });

  // Tâches : conteneur transparent, items → cases GFM (sous-tâches indentées de 2 espaces).
  td.addRule("confluence-task-list", {
    filter: (node: any) => node.nodeName === "DIV" && !!node.getAttribute("data-ac-task-list"),
    replacement: (content: string) => `\n\n${content.trim()}\n\n`,
  });

  td.addRule("confluence-task-item", {
    filter: (node: any) => node.nodeName === "DIV" && !!node.getAttribute("data-ac-task"),
    replacement: (content: string, node: any) => {
      const checkbox = node.getAttribute("data-status") === "complete" ? "[x]" : "[ ]";
      const trimmed = content.replace(/^\n+|\n+$/g, "");
      const nestedIdx = trimmed.search(/\n\n-\s+\[/);
      if (nestedIdx === -1) return `\n- ${checkbox} ${trimmed}`;
      const body = trimmed.slice(0, nestedIdx).trim();
      const nested = "\n" + trimmed.slice(nestedIdx).trimStart().replace(/^/gm, "  ");
      return `\n- ${checkbox} ${body}${nested}`;
    },
  });

  // Macro à corps riche → citation `> [type]`. Marqueur construit en JS (pas d'échappement).
  td.addRule("confluence-macro-blockquote", {
    filter: (node: any) => node.nodeName === "BLOCKQUOTE" && !!node.getAttribute("data-macro-type"),
    replacement: (content: string, node: any) => {
      const type: string = node.getAttribute("data-macro-type") ?? "";
      const title: string = node.getAttribute("data-macro-title") ?? "";
      const width = formatBlockWidth(parseBlockWidthAttr(node.getAttribute("data-block-width")));
      const marker = (title ? `[${type} ${title}]` : `[${type}]`) + (width ? ` ${width}` : "");
      const body = content.replace(/^\n+|\s+$/g, "").replace(/^/gm, "> ");
      return `\n\n> ${marker}\n>\n${body}\n\n`;
    },
  });

  // Bloc de code / séparateur élargis : suffixe `{wide 760}` (cf. block-width.ts).
  // Bloc `openapi` (extension swagger) : réglages non par défaut après le langage (cf. openapi-extension.ts).
  td.addRule("code-block-width", {
    filter: (node: any) =>
      node.nodeName === "PRE" && (!!node.getAttribute("data-block-width") || node.hasAttribute("data-openapi")) && node.firstChild?.nodeName === "CODE",
    replacement: (_content: string, node: any) => {
      const code = node.firstChild;
      const lang = (code.getAttribute("class") ?? "").match(/language-(\S+)/)?.[1] ?? "";
      const text: string = code.textContent ?? "";
      const longest = Math.max(2, ...[...text.matchAll(/^`{3,}/gm)].map((m) => m[0].length));
      const fence = "`".repeat(longest + 1);
      const info = [lang, node.getAttribute("data-openapi"), formatBlockWidth(parseBlockWidthAttr(node.getAttribute("data-block-width")))].filter(Boolean).join(" ");
      return `\n\n${fence}${info}\n${text.replace(/\n$/, "")}\n${fence}\n\n`;
    },
  });
  td.addRule("hr-width", {
    filter: (node: any) => node.nodeName === "HR" && !!node.getAttribute("data-block-width"),
    replacement: (_content: string, node: any) => `\n\n--- ${formatBlockWidth(parseBlockWidthAttr(node.getAttribute("data-block-width")))}\n\n`,
  });

  // Citation native Confluence → `> [quote]` (un `>` nu se publierait en macro info).
  td.addRule("confluence-native-quote", {
    filter: (node: any) => node.nodeName === "BLOCKQUOTE" && !node.getAttribute("data-macro-type"),
    replacement: (content: string) => {
      const body = content.replace(/^\n+|\s+$/g, "").replace(/^/gm, "> ");
      return `\n\n> [${NATIVE_QUOTE_MARKER}]\n>\n${body}\n\n`;
    },
  });

  // Sentinelle préservée → porteur CACHÉ base64 (div vide, invisible en preview).
  // base64 évite tout souci de guillemets / sauts de ligne / `<` dans l'attribut.
  td.addRule("confluence-preserved-macro", {
    filter: (node: any) => node.nodeName === "DIV" && !!node.getAttribute(PRESERVED_MACRO_ATTR),
    replacement: (_content: string, node: any) => {
      const b64 = Buffer.from(node.textContent ?? "", "utf-8").toString("base64");
      return `\n\n<div data-confluence-macro="${b64}"></div>\n\n`;
    },
  });

  // Tableaux toujours conservés en HTML (règle prioritaire sur celles de gfm) : colgroup (largeurs de colonnes),
  // data-layout / data-table-width, fusions de cellules et contenu riche survivent à l'aller-retour.
  // Écrits sous forme compacte (`data-widths`, `data-bg`, sans `<tbody>` seul), développée au publish.
  td.addRule("html-table", {
    filter: (node: any) => node.nodeName === "TABLE",
    replacement: (_content: string, node: any) => `\n\n${compactTables(tableWithMarkdownPanels(node, td))}\n\n`,
  });

  // Lien dont le texte est l'URL → URL nue : le publish l'autolie (GFM), `[url](url)` changerait au pull suivant.
  td.addRule("bare-url", {
    filter: (node: any) => {
      const href: string = node.nodeName === "A" ? (node.getAttribute("href") ?? "") : "";
      return /^https?:\/\/[^\s<>|()[\]]*[A-Za-z0-9/#=-]$/.test(href) && node.textContent === href;
    },
    replacement: (_content: string, node: any) => node.getAttribute("href"),
  });

  // Lien vers une page Confluence : href entre `<…>` (le titre contient espaces, crochets, parenthèses).
  // Ex. `[la spec](<confluence-page://EP/SOLU [DEP-7] Spec>)` ; libellé vide gardé (lien sans corps).
  td.addRule("confluence-page-link", {
    filter: (node: any) => node.nodeName === "A" && (node.getAttribute("href") ?? "").startsWith(PAGE_LINK_SCHEME),
    replacement: (content: string, node: any) => `[${content}](<${node.getAttribute("href")}>)`,
  });

  td.addRule("empty-wrapper", {
    filter: (node: any) =>
      ["DIV", "SPAN"].includes(node.nodeName) &&
      !node.getAttribute("data-type") &&
      node.textContent.trim() === "",
    replacement: () => "",
  });

  // Image : `![alt](src "title")` (src entre `<…>` s'il contient espaces ou parenthèses) ;
  // en HTML si une largeur ou une mise en page autre que centrée doit être gardée.
  // Image bloc (data-layout) hors paragraphe : seule dans son paragraphe, republiée en image bloc.
  // Ex. `<img src="img/a.png" alt="a.png" width="400" data-layout="center">` → `<img src="img/a.png" width="400" data-layout="center">`
  td.addRule("image", {
    filter: "img",
    replacement: (_content: string, node: any) => {
      const src: string = node.getAttribute("src") ?? "";
      if (!src) return "";
      const attr = (name: string): string => (node.getAttribute(name) ?? "").replace(/(\n+\s*)+/g, "\n");
      const [alt, title, width, layout] = ["alt", "title", "width", "data-layout"].map(attr);
      // Alt égal au nom du fichier local non écrit : le publish le reprend par défaut.
      const defaultAlt = isDefaultImageAlt(src, alt);
      const md =
        width || (layout && layout !== "center")
          ? `<img src="${escapeAttr(src)}"${defaultAlt ? "" : ` alt="${escapeAttr(alt)}"`}${title ? ` title="${escapeAttr(title)}"` : ""}` +
            `${width ? ` width="${escapeAttr(width)}"` : ""}${layout ? ` data-layout="${escapeAttr(layout)}"` : ""}>`
          : `![${alt}](${/[\s()]/.test(src) ? `<${src}>` : src}${title ? ` "${title.replace(/["\\]/g, "\\$&")}"` : ""})`;
      return layout && !IMAGE_INLINE_CONTEXT.has(node.parentNode?.nodeName) ? `\n\n${md}\n\n` : md;
    },
  });

  // Carte de lien dans le texte (smart link) : autolien `<url>`, republié en carte.
  // Ex. `<a href="https://x.io/a" data-card-appearance="inline">https://x.io/a</a>` → `<https://x.io/a>`
  td.addRule("inline-card", {
    filter: (node: any) => {
      const href: string = node.nodeName === "A" ? (node.getAttribute("href") ?? "") : "";
      return node.getAttribute?.("data-card-appearance") === "inline" && /^https?:\/\/[^\s<>]+$/.test(href) && node.textContent === href;
    },
    replacement: (_content: string, node: any) => `<${node.getAttribute("href")}>`,
  });

  // Mise en page en colonnes → commentaires HTML (invisibles au rendu) autour du markdown de chaque colonne.
  // Ex. `<div data-layout-section="two_equal"><div data-layout-cell="1">a</div>…</div>`
  // → `<!-- layout two_equal -->\n\n<!-- column -->\n\na\n\n…<!-- /layout -->`
  td.addRule("layout-section", {
    filter: (node: any) => node.nodeName === "DIV" && !!node.getAttribute("data-layout-section"),
    replacement: (content: string, node: any) =>
      `\n\n<!-- layout ${node.getAttribute("data-layout-section")} -->\n\n${content.trim()}\n\n<!-- /layout -->\n\n`,
  });
  // Extrait → marqueurs `<!-- excerpt[:nom] -->` … `<!-- /excerpt -->` autour de son markdown (cf. excerpts.ts au publish).
  // Ex. `<div data-codoc-excerpt="Schémas"><p>a</p></div>` → `<!-- excerpt:Schémas -->\n\na\n\n<!-- /excerpt -->`
  td.addRule("codoc-excerpt", {
    filter: (node: any) => node.nodeName === "DIV" && node.getAttribute("data-codoc-excerpt") !== null,
    replacement: (content: string, node: any) => {
      const name: string = node.getAttribute("data-codoc-excerpt");
      return `\n\n<!-- excerpt${name ? `:${name}` : ""} -->\n\n${content.trim()}\n\n<!-- /excerpt -->\n\n`;
    },
  });
  // Sommaire → bloc marqueur ; la liste des titres est remplie ensuite par `refreshToc`.
  // Ex. `<div data-codoc-toc="&lt;!-- toc --&gt;">toc</div>` → `<!-- toc -->\n<!-- /toc -->`
  td.addRule("codoc-toc", {
    filter: (node: any) => node.nodeName === "DIV" && !!node.getAttribute("data-codoc-toc"),
    replacement: (_content: string, node: any) => `\n\n${node.getAttribute("data-codoc-toc")}\n<!-- /toc -->\n\n`,
  });
  td.addRule("layout-cell", {
    filter: (node: any) => node.nodeName === "DIV" && !!node.getAttribute("data-layout-cell"),
    replacement: (content: string) => `\n\n<!-- column -->\n\n${content.trim()}\n\n`,
  });

  cached = td;
  return td;
}
