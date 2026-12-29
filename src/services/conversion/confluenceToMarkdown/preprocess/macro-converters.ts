import { escapeAttr, escapeXml } from "../../shared/xml-escaping.js";
import { JIRA_KEY_PATTERN } from "../../shared/jira.js";
import { findElementEnd, macroParam, macroRegex } from "../../shared/read-storage-format.js";
import { ADF_PANEL_MARKERS, markerForMacro } from "../../shared/macro-types.js";
import { preserveRichContentAsSentinel } from "../../shared/preserved-macros.js";
import { blockWidthAttr, macroBlockWidth } from "../../shared/block-width.js";
import { formatOpenapiOptions, OPENAPI_LANGUAGE, replaceSwaggerExtensions } from "../../shared/openapi-extension.js";
import {
  CUSTOM_PANEL_MARKER,
  CUSTOM_PANEL_PARAMS,
  customPanelLook,
  formatCustomPanelLook,
  type CustomPanelLook,
} from "../../shared/custom-panel.js";

const JIRA_BROWSE_KEY_RE = new RegExp(`/browse/(${JIRA_KEY_PATTERN})`, "i");

// Macro `status` → <span> de statut (stylé par l'aperçu d'après sa couleur).
// Ex. `<ac:structured-macro ac:name="status"><ac:parameter ac:name="title">Fait</ac:parameter></ac:structured-macro>` → `<span data-confluence-status="Grey">Fait</span>`
export function convertStatusMacros(html: string): string {
  return html.replace(
    /<ac:structured-macro[^>]*ac:name="status"[^>]*>([\s\S]*?)<\/ac:structured-macro>/g,
    (_, inner: string) => {
      const title = macroParam(inner, "title") ?? "";
      const colour = macroParam(inner, "colou?r") ?? "Grey";
      // `title` est déjà du texte XML (entités comprises, ex. `Tr&egrave;s`) : le ré-échapper doublerait les entités.
      return `<span data-confluence-status="${escapeAttr(colour)}">${title}</span>`;
    },
  );
}

// draw.io → préservé verbatim. Filet de sécurité seulement : drawio-diagrams.ts convertit déjà les
// blocs draw.io en image PNG en amont (voir convertDrawioBlocksToImages) - n'arrive ici que si la
// conversion a échoué ou qu'aucun imagesDir n'est configuré.
// Ex. `<ac:structured-macro ac:name="drawio">...</ac:structured-macro>` → `<div data-confluence-macro="PGFjOnN0…"></div>`
export function preserveDrawioMacros(html: string): string {
  html = html.replace(/<ac:adf-extension[\s\S]*?<\/ac:adf-extension>/g, (m) => preserveRichContentAsSentinel(m));
  html = html.replace(macroRegex("drawio"), (m) => preserveRichContentAsSentinel(m));
  return html;
}

// Éléments Jira (carte, lien inline, macro) → lien simple.
// Ex. `<ac:structured-macro ac:name="jira"><ac:parameter ac:name="key">DEP-123</ac:parameter></ac:structured-macro>` → `<a href=".../browse/DEP-123">DEP-123</a>`
export function convertJiraElements(html: string, jiraBase: string): string {
  html = html.replace(
    /<a([^>]*)data-card-appearance="block"([^>]*)>[\s\S]*?<\/a>/g,
    (full, before: string, after: string) => {
      // Pas de href (carte cassée/non résolue) : laissé tel quel, comme l'ancien double-alternative
      // (qui exigeait href) - seul l'ordre href/data-card-appearance devient indifférent ici.
      const url = (before + after).match(/href="([^"]+)"/)?.[1];
      return url ? `<a href="${url}">Tableau Jira</a>` : full;
    },
  );

  html = html.replace(
    /<a([^>]*)data-card-appearance="inline"([^>]*)>[\s\S]*?<\/a>/gi,
    (_, before: string, after: string) => {
      const url = (before + after).match(/href="([^"]+)"/)?.[1] ?? "";
      const key = url.match(JIRA_BROWSE_KEY_RE)?.[1];
      // Hors Jira : la carte reste marquée, turndown en fait un lien `<url>` republié en carte.
      if (!key && url) return `<a href="${url}" data-card-appearance="inline">${url}</a>`;
      return `<a href="${url}">${key ?? url}</a>`;
    },
  );

  html = html.replace(
    /<ac:structured-macro[^>]*ac:name="jira"[^>]*>([\s\S]*?)<\/ac:structured-macro>/g,
    (_, inner: string) => {
      const key = macroParam(inner, "key") ?? "";
      if (!key) return "";
      const url = jiraBase ? `${jiraBase}/browse/${key}` : `#${key}`;
      return `<a href="${url}">${key}</a>`;
    },
  );

  return html;
}

// Macro à corps riche → <blockquote data-macro-type> portant le marqueur (nom affiché dans l'UI).
// Ex. `richMacroToBlockquote("note", "<ac:rich-text-body><p>Attention</p></ac:rich-text-body>")` → `<blockquote data-macro-type="warning"><p>Attention</p></blockquote>`
// Largeur (`breakoutMode` / `breakoutWidth`, ou `data-layout` de la balise pour le bloc dépliable) → `data-block-width`.
export function richMacroToBlockquote(type: string, inner: string, openTag = ""): string {
  const head = inner.split("<ac:rich-text-body>")[0]; // paramètres propres, pas ceux d'une macro imbriquée
  const title = macroParam(head, "title") ?? "";
  const body = inner.match(/<ac:rich-text-body>([\s\S]*)<\/ac:rich-text-body>/)?.[1] ?? ""; // gourmand : macros imbriquées
  const titleAttr = title ? ` data-macro-title="${title.replace(/"/g, "&quot;")}"` : "";
  const layout = openTag.match(/\sdata-layout="([a-z-]+)"/)?.[1];
  const width = blockWidthAttr(macroBlockWidth(macroParam(head, "breakoutMode") ?? (layout === "default" ? undefined : layout), macroParam(head, "breakoutWidth")));
  const widthAttr = width ? ` data-block-width="${width}"` : "";
  return `<blockquote data-macro-type="${markerForMacro(type)}"${titleAttr}${widthAttr}>${body}</blockquote>`;
}

// Panneau ADF (note violette) → <blockquote data-macro-type="note">. Seuls les attributs panel-type / local-id /
// containerLevel (dérivé de l'imbrication) et la marque de largeur `breakout` sont reconnus : un panneau personnalisé
// (couleur, icône) reste préservé tel quel.
// Ex. `<ac:adf-extension><ac:adf-node type="panel"><ac:adf-attribute key="panel-type">note</ac:adf-attribute><ac:adf-content><p>x</p></ac:adf-content></ac:adf-node><ac:adf-fallback>…</ac:adf-fallback></ac:adf-extension>`
// → `<blockquote data-macro-type="note"><p>x</p></blockquote>`
const ADF_PANEL_KEYS = new Set(["panel-type", "local-id", "containerLevel"]);
const ADF_BREAKOUT_RE = /^\s*<ac:adf-mark key="breakout">\s*<ac:adf-attribute key="mode">([a-z-]+)<\/ac:adf-attribute>\s*(?:<ac:adf-attribute key="width">(\d+)<\/ac:adf-attribute>\s*)?<\/ac:adf-mark>\s*$/;
export function convertAdfPanels(html: string): string {
  const starts = [...html.matchAll(/<ac:adf-extension>\s*<ac:adf-node type="panel">/g)].map((m) => m.index);
  for (const start of starts.reverse()) {
    const end = findElementEnd(html, start, "ac:adf-extension");
    const block = html.slice(start, end);
    const head = block.slice(0, block.indexOf("<ac:adf-content>"));
    const type = head.match(/<ac:adf-attribute key="panel-type">(\w+)<\/ac:adf-attribute>/)?.[1];
    const keys = [...head.matchAll(/<ac:adf-attribute key="([^"]+)"/g)].map((m) => m[1]);
    const contentEnd = block.lastIndexOf("</ac:adf-content>");
    if (!type || !ADF_PANEL_MARKERS.includes(type) || keys.some((k) => !ADF_PANEL_KEYS.has(k)) || contentEnd < head.length) continue;
    // Entre le contenu et la fin du nœud : rien, ou la seule marque de largeur.
    const nodeEnd = block.indexOf("</ac:adf-node>", contentEnd);
    const marks = block.slice(contentEnd + "</ac:adf-content>".length, nodeEnd);
    const breakout = marks.trim() ? marks.match(ADF_BREAKOUT_RE) : null;
    if (nodeEnd < 0 || (marks.trim() && !breakout)) continue;
    const width = blockWidthAttr(macroBlockWidth(breakout?.[1], breakout?.[2]));
    const widthAttr = width ? ` data-block-width="${width}"` : "";
    const body = block.slice(head.length + "<ac:adf-content>".length, contentEnd);
    html = `${html.slice(0, start)}<blockquote data-macro-type="${type}"${widthAttr}>${body}</blockquote>${html.slice(end)}`;
  }
  return html;
}

/** Paramètres `<ac:parameter>` placés avant le corps, ex. `{bgColor: "#EFFFD6"}` ; undefined sans corps riche. */
function leadingMacroParams(afterOpenTag: string): Record<string, string> | undefined {
  const params = afterOpenTag.match(/^((?:\s*<ac:parameter\b[^>]*>[^<]*<\/ac:parameter>)*)\s*<ac:rich-text-body>/)?.[1];
  if (params === undefined) return undefined;
  return Object.fromEntries([...params.matchAll(/<ac:parameter\b[^>]*ac:name="([^"]*)"[^>]*>([^<]*)<\/ac:parameter>/g)].map((m) => [m[1], m[2].trim()]));
}

/** Apparence d'une macro `panel` du nouvel éditeur, undefined si elle doit rester préservée (ancien panneau à titre…). */
function convertibleCustomPanel(afterOpenTag: string): CustomPanelLook | undefined {
  const params = leadingMacroParams(afterOpenTag);
  if (!params || Object.keys(params).some((k) => !CUSTOM_PANEL_PARAMS.has(k))) return undefined;
  return customPanelLook(params);
}

const CUSTOM_PANEL_OPEN_RE = new RegExp(`^<ac:structured-macro[^>]*ac:name="${CUSTOM_PANEL_MARKER}"[^>]*>$`);

/** Macro `panel` personnalisée convertible ? `open` = balise ouvrante, `rest` = ce qui la suit. */
export const isConvertibleCustomPanel = (open: string, rest: string): boolean =>
  CUSTOM_PANEL_OPEN_RE.test(open) && convertibleCustomPanel(rest) !== undefined;

// Panneau personnalisé (icône, couleur) → <blockquote data-macro-type="panel" data-macro-title="<icône> <#couleur>">.
// Ex. `<ac:structured-macro ac:name="panel"><ac:parameter ac:name="panelIconId">atlassian-triangular_flag</ac:parameter>…<ac:parameter ac:name="bgColor">#EFFFD6</ac:parameter><ac:rich-text-body><p>x</p></ac:rich-text-body></ac:structured-macro>`
// → `<blockquote data-macro-type="panel" data-macro-title=":triangular_flag: #EFFFD6"><p>x</p></blockquote>`
export function convertCustomPanels(html: string): string {
  const starts = [...html.matchAll(new RegExp(`<ac:structured-macro[^>]*ac:name="${CUSTOM_PANEL_MARKER}"[^>]*>`, "g"))];
  for (const m of starts.reverse()) {
    const start = m.index;
    const tagEnd = start + m[0].length;
    const end = findElementEnd(html, start, "ac:structured-macro");
    const inner = html.slice(tagEnd, end).replace(/<\/ac:structured-macro>$/, "");
    const look = convertibleCustomPanel(inner);
    if (!look) continue;
    const head = inner.split("<ac:rich-text-body>")[0];
    const body = inner.match(/<ac:rich-text-body>([\s\S]*)<\/ac:rich-text-body>\s*$/)?.[1] ?? "";
    const spec = formatCustomPanelLook(look);
    const titleAttr = spec ? ` data-macro-title="${escapeAttr(spec)}"` : "";
    const width = blockWidthAttr(macroBlockWidth(macroParam(head, "breakoutMode"), macroParam(head, "breakoutWidth")));
    const widthAttr = width ? ` data-block-width="${width}"` : "";
    html = `${html.slice(0, start)}<blockquote data-macro-type="${CUSTOM_PANEL_MARKER}"${titleAttr}${widthAttr}>${body}</blockquote>${html.slice(end)}`;
  }
  return html;
}

// Extension Forge swagger (Open API Integration) → bloc de code `openapi` portant ses réglages non par défaut
// (`data-openapi`, écrits après le langage par turndown). Avant preserveDrawioMacros, qui préserve toute extension ADF ;
// une extension non convertible (réglage inconnu, identifiants) y reste préservée.
// Ex. `<ac:adf-extension><ac:adf-node type="extension">…swagger-integration…open-api-content">openapi: 3.0.3…`
// → `<pre data-openapi=""><code class="language-openapi">openapi: 3.0.3…</code></pre>`
export function convertSwaggerExtensions(html: string): string {
  return replaceSwaggerExtensions(html, ({content, options, width}) => {
    const widthAttr = blockWidthAttr(width) ? ` data-block-width="${blockWidthAttr(width)}"` : "";
    return `<pre data-openapi="${escapeAttr(formatOpenapiOptions(options))}"${widthAttr}><code class="language-${OPENAPI_LANGUAGE}">${escapeXml(content)}</code></pre>`;
  });
}
