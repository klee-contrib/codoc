import { marked, Token, Tokens } from "marked";

import { escapeXml, escapeCdata } from "../../shared/xml-escaping.js";
import { structuredMacro } from "../../shared/confluence-macro-builder.js";
import { ADF_PANEL_MARKERS, NATIVE_QUOTE_MARKER, RICH_BODY_MARKERS_PATTERN, macroForMarker } from "../../shared/macro-types.js";
import { adfPanelXml } from "../../shared/adf-panel.js";
import { CUSTOM_PANEL_MARKER, customPanelParams, parseCustomPanelLook } from "../../shared/custom-panel.js";
import { nextTaskId } from "../conversion-state.js";
import { confluenceLanguage } from "../../shared/languages.js";
import { isOpenapiLanguage, parseOpenapiOptions, swaggerExtensionXml } from "../../shared/openapi-extension.js";
import { BLOCK_WIDTH_SUFFIX_PATTERN, BlockWidth, splitBlockWidth } from "../../shared/block-width.js";
import { emitConfluenceLink } from "../links.js";
import { emitTask } from "../raw-html/task-lists.js";
import { fromMarked, renderImagesOnly, renderInline, renderInlineToken, renderInlineImage } from "./inline.js";
import { sanitizeRawHtml } from "../raw-html/raw-html.js";
import { log } from "../../../log/logger.js";

const BLOCKQUOTE_MACRO_TYPE_RE = new RegExp(
  `^\\[(${RICH_BODY_MARKERS_PATTERN}|${NATIVE_QUOTE_MARKER})(?: ([^\\n\\]]+))?\\]((?:[ \\t]+${BLOCK_WIDTH_SUFFIX_PATTERN})?)\\s*\\n?([\\s\\S]*)$`,
);

// `--- {wide 760}` : séparateur élargi (paragraphe pour marked, le suffixe n'étant pas du markdown).
const WIDE_HR_RE = new RegExp(`^-{3,}[ \\t]+${BLOCK_WIDTH_SUFFIX_PATTERN}[ \\t]*$`);

/** `<hr data-layout="wide" data-width="760" />` (attributs ADF du séparateur). */
function hrXml(width: BlockWidth | undefined): string {
  if (!width) return "<hr/>";
  return `<hr data-layout="${width.mode}"${width.width ? ` data-width="${width.width}"` : ""} />`;
}

/** Paramètres de largeur d'une macro : `breakoutMode` / `breakoutWidth`. */
function breakoutParams(width: BlockWidth | undefined): Array<[string, string]> {
  if (!width) return [];
  return width.width ? [["breakoutMode", width.mode], ["breakoutWidth", width.width]] : [["breakoutMode", width.mode]];
}

export function renderTokens(tokens: readonly Token[]): string {
  return tokens.map(renderBlock).filter(Boolean).join("\n");
}

function renderBlock(token: Token): string {
  switch (token.type) {
    case "space":
      return "";
    case "text": {
      const t = token as Tokens.Text;
      return t.tokens?.length ? `<p>${renderInline(t.tokens)}</p>` : `<p>${fromMarked(t.text)}</p>`;
    }
    case "heading":
      return renderHeading(token as Tokens.Heading);
    case "paragraph":
      return renderParagraph(token as Tokens.Paragraph);
    case "list":
      return renderList(token as Tokens.List);
    case "code":
      return renderCode(token as Tokens.Code);
    case "blockquote":
      return renderBlockquote(token as Tokens.Blockquote);
    case "table":
      return renderTable(token as Tokens.Table);
    case "hr":
      return hrXml(undefined);
    case "html":
      return sanitizeRawHtml((token as Tokens.HTML).text);
    default:
      log.warning0(`Unsupported block token: ${token.type}`);
      return "";
  }
}

function renderHeading(token: Tokens.Heading): string {
  return `<h${token.depth}>${renderInline(token.tokens).trim()}</h${token.depth}>`;
}

function renderParagraph(token: Tokens.Paragraph): string {
  const text = token.text.trim();
  if (WIDE_HR_RE.test(text)) return hrXml(splitBlockWidth(text).width);
  const images = renderImagesOnly(token.tokens);
  if (images !== undefined) return images;
  const content = renderInline(token.tokens).trim();
  return content ? `<p>${content}</p>` : "";
}

function renderCode(token: Tokens.Code): string {
  const { rest: lang, width } = splitBlockWidth(token.lang ?? "");
  // ```openapi [réglages] → extension swagger (cf. openapi-extension.ts).
  const [first, ...options] = lang.split(/\s+/);
  if (isOpenapiLanguage(first)) {
    return swaggerExtensionXml({ content: token.text, options: parseOpenapiOptions(options.join(" ")), width });
  }
  return structuredMacro("code", {
    params: [
      ["language", confluenceLanguage(lang)],
      ...breakoutParams(width),
      ["linenumbers", "true"],
    ],
    plainTextBody: escapeCdata(token.text),
  });
}

interface BlockquoteMacroHeader {
  macroName: string;
  title: string;
  width?: BlockWidth;
  restOfFirstPara: string;
}

/** Parse `[info]` / `[success]` / `[warning]` / `[error]` / `[note]` / `[expand Titre]` en tête de blockquote. */
function parseBlockquoteMacroHeader(paraText: string): BlockquoteMacroHeader | undefined {
  const typeMatch = paraText.trim().match(BLOCKQUOTE_MACRO_TYPE_RE);
  if (!typeMatch) return undefined;
  return {
    macroName: typeMatch[1],
    title: typeMatch[2]?.trim() ?? "",
    width: splitBlockWidth(typeMatch[3] ?? "").width,
    restOfFirstPara: typeMatch[4]?.trim() ?? "",
  };
}

// Marqueur de panneau → macro typée (cf. macroForMarker) ou extension ADF (`[note]` violette) ; [quote] → citation
// native ; sans marqueur, toujours `info`.
function renderBlockquote(token: Tokens.Blockquote): string {
  const first = token.tokens[0];
  const header = first?.type === "paragraph" ? parseBlockquoteMacroHeader((first as Tokens.Paragraph).text ?? "") : undefined;
  if (!header) return structuredMacro("info", { richTextBody: renderTokens(token.tokens) });

  const {macroName, title, width, restOfFirstPara} = header;
  const bodyTokens: readonly Token[] = restOfFirstPara
    ? [...marked.lexer(restOfFirstPara, { gfm: true }), ...token.tokens.slice(1)]
    : token.tokens.slice(1);
  if (macroName === NATIVE_QUOTE_MARKER) return `<blockquote>\n${renderTokens(bodyTokens)}\n</blockquote>`;
  if (ADF_PANEL_MARKERS.includes(macroName.toLowerCase())) return adfPanelXml(macroName.toLowerCase(), renderTokens(bodyTokens), width);
  if (macroName.toLowerCase() === CUSTOM_PANEL_MARKER) {
    const lookParams = customPanelParams(parseCustomPanelLook(title)).map(([k, v]): [string, string] => [k, escapeXml(v)]);
    return structuredMacro(CUSTOM_PANEL_MARKER, { params: [...lookParams, ...breakoutParams(width)], richTextBody: renderTokens(bodyTokens) });
  }
  const macro = macroForMarker(macroName) ?? "info";
  // Bloc dépliable : mode en `data-layout` sur la balise et largeur en `breakoutWidth` (format Confluence) ;
  // panneaux : `breakoutMode` / `breakoutWidth`.
  const expand = macro === "expand";
  const titleParams: Array<[string, string]> = title ? [["title", escapeXml(title)]] : [];
  const widthParams: Array<[string, string]> = expand
    ? (width?.width ? [["breakoutWidth", width.width]] : [])
    : breakoutParams(width);
  return structuredMacro(macro, {
    attrs: expand && width ? [["data-layout", width.mode]] : undefined,
    params: [...titleParams, ...widthParams],
    richTextBody: renderTokens(bodyTokens),
  });
}

// Liste de tâches → <ac:task-list> (sous-listes émises en FRÈRES du <ac:task>, pas en enfants).
// `- [ ]` sans texte : marked n'y voit pas une case (il en faut un après) → tâche vide.
const EMPTY_TASK_RE = /^\[([ xX])\]$/;
const isEmptyTask = (item: Tokens.ListItem): boolean => !item.task && EMPTY_TASK_RE.test(item.text.trim());

function renderList(token: Tokens.List): string {
  if (token.items.some((item) => item.task || isEmptyTask(item))) {
    const output: string[] = [];
    for (const item of token.items) {
      if (isEmptyTask(item)) {
        const checked = item.text.trim()[1] !== " ";
        output.push(emitTask(nextTaskId(), checked ? "complete" : "incomplete", ""));
        continue;
      }
      const status = item.checked ? "complete" : "incomplete";
      const taskId = nextTaskId();
      const bodyTokens: Token[] = [];
      const subTaskLists: Tokens.List[] = [];
      for (const t of item.tokens) {
        if (t.type === "list" && (t as Tokens.List).items.some((i) => i.task)) {
          subTaskLists.push(t as Tokens.List);
        } else {
          bodyTokens.push(t);
        }
      }
      output.push(emitTask(taskId, status, renderListItemInner(bodyTokens).trim()));
      for (const sub of subTaskLists) output.push(renderList(sub));
    }
    return `<ac:task-list>\n${output.join("\n")}\n</ac:task-list>`;
  }

  const tag = token.ordered ? "ol" : "ul";
  const start = token.ordered && token.start && token.start !== 1 ? ` start="${token.start}"` : "";
  const items = token.items.map(renderListItem).join("\n");
  return `<${tag}${start}>\n${items}\n</${tag}>`;
}

function renderListItem(item: Tokens.ListItem): string {
  const inner = renderListItemInner(item.tokens);
  const body = item.task ? `${item.checked ? "☑" : "☐"} ${inner}` : inner;
  return `<li>${body}</li>`;
}

function renderListItemInner(tokens: readonly Token[]): string {
  // Item à plusieurs blocs (paragraphes, image, code… hors sous-listes) : texte dans son <p>, sinon collé
  // au bloc suivant (`<li>unsuite</li>`, `<li>texte<ac:image …></li>` → image dans la ligne au re-pull).
  const wrap = tokens.filter((t) => t.type !== "list" && t.type !== "space").length > 1
    ? (html: string) => `<p>${html}</p>`
    : (html: string) => html;
  return tokens
    .map((t) => {
      switch (t.type) {
        case "paragraph": {
          const tokens = (t as Tokens.Paragraph).tokens;
          return renderImagesOnly(tokens) ?? wrap(renderInline(tokens));
        }
        case "text": {
          const tt = t as Tokens.Text;
          return renderImagesOnly(tt.tokens) ?? wrap(tt.tokens?.length ? renderInline(tt.tokens) : renderInlineText(tt.text));
        }
        case "list":
          return renderList(t as Tokens.List);
        case "strong":
        case "em":
        case "codespan":
        case "link":
        case "image":
          return renderInlineToken(t);
        default:
          return renderBlock(t);
      }
    })
    .join("");
}

// Texte brut d'un <li> : liens/images re-parsés à la main (reste échappé caractère par caractère).
function renderInlineText(text: string): string {
  let i = 0;
  const parts: string[] = [];
  while (i < text.length) {
    // ![alt](url)
    if (text[i] === "!" && text[i + 1] === "[") {
      const endAlt = text.indexOf("]", i + 2);
      const startUrl = endAlt !== -1 ? text.indexOf("(", endAlt) : -1;
      const endUrl = startUrl !== -1 ? text.indexOf(")", startUrl) : -1;
      if (endAlt !== -1 && startUrl === endAlt + 1 && endUrl !== -1) {
        const alt = text.slice(i + 2, endAlt);
        const url = text.slice(startUrl + 1, endUrl);
        parts.push(renderInlineImage({ type: "image", href: url, text: alt } as Tokens.Image));
        i = endUrl + 1;
        continue;
      }
    }
    // [label](url)
    if (text[i] === "[") {
      const endLabel = text.indexOf("]", i + 1);
      const startUrl = endLabel !== -1 ? text.indexOf("(", endLabel) : -1;
      const endUrl = startUrl !== -1 ? text.indexOf(")", startUrl) : -1;
      if (endLabel !== -1 && startUrl === endLabel + 1 && endUrl !== -1) {
        const label = text.slice(i + 1, endLabel);
        const rawUrl = text.slice(startUrl + 1, endUrl);
        parts.push(emitConfluenceLink(rawUrl, label, escapeXml(label)));
        i = endUrl + 1;
        continue;
      }
    }
    parts.push(escapeXml(text[i]));
    i++;
  }
  return parts.join("");
}

function alignStyle(align: "left" | "right" | "center" | null): string {
  return align ? ` style="text-align: ${align};"` : "";
}

const renderCell = (tokens: Token[]): string => renderImagesOnly(tokens) ?? renderInline(tokens);

function renderTable(token: Tokens.Table): string {
  const parts: string[] = ["<table>\n<thead><tr>\n"];
  for (let i = 0; i < token.header.length; i++) {
    const align = alignStyle((token.align?.[i]) as any ?? null);
    parts.push(`<th${align}>${renderCell(token.header[i].tokens)}</th>\n`);
  }
  parts.push("</tr></thead>\n<tbody>\n");
  for (const row of token.rows) {
    parts.push("<tr>\n");
    for (let i = 0; i < row.length; i++) {
      const align = alignStyle((token.align?.[i]) as any ?? null);
      parts.push(`<td${align}>${renderCell(row[i].tokens)}</td>\n`);
    }
    parts.push("</tr>\n");
  }
  parts.push("</tbody>\n</table>");
  return parts.join("");
}
