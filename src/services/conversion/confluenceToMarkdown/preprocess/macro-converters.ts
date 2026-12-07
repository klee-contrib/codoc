import { escapeAttr } from "../../shared/xml-escaping.js";
import { JIRA_KEY_PATTERN } from "../../shared/jira.js";
import { findElementEnd, macroParam, macroRegex } from "../../shared/read-storage-format.js";
import { ADF_PANEL_MARKERS, markerForMacro } from "../../shared/macro-types.js";
import { preserveAsSentinel } from "../../shared/preserved-macros.js";
import { blockWidthAttr, macroBlockWidth } from "../../shared/block-width.js";

const JIRA_BROWSE_KEY_RE = new RegExp(`/browse/(${JIRA_KEY_PATTERN})`, "i");

// Couleurs de la macro `status` (lozenge « subtle » Atlassian : fond clair / texte foncé).
const STATUS_COLOURS: Record<string, { bg: string; fg: string }> = {
  grey:   { bg: "#DFE1E6", fg: "#42526E" },
  red:    { bg: "#FFEBE6", fg: "#BF2600" },
  yellow: { bg: "#FFF0B3", fg: "#172B4D" },
  green:  { bg: "#E3FCEF", fg: "#006644" },
  blue:   { bg: "#DEEBFF", fg: "#0747A6" },
  purple: { bg: "#EAE6FF", fg: "#403294" },
};

/** Style en ligne du `<span data-confluence-status>` (aussi utilisé pour les statuts ADF de Jira). */
export function statusStyle(colour: string): string {
  const c = STATUS_COLOURS[colour.trim().toLowerCase()] ?? STATUS_COLOURS.grey;
  return `background-color:${c.bg};color:${c.fg};padding:2px 6px;border-radius:3px;font-weight:bold`;
}

// Macro `status` → <span> surligné.
// Ex. `<ac:structured-macro ac:name="status"><ac:parameter ac:name="title">Fait</ac:parameter></ac:structured-macro>` → `<span data-confluence-status="Grey" style="...">Fait</span>`
export function convertStatusMacros(html: string): string {
  return html.replace(
    /<ac:structured-macro[^>]*ac:name="status"[^>]*>([\s\S]*?)<\/ac:structured-macro>/g,
    (_, inner: string) => {
      const title = macroParam(inner, "title") ?? "";
      const colour = macroParam(inner, "colou?r") ?? "Grey";
      // `title` est déjà du texte XML (entités comprises, ex. `Tr&egrave;s`) : le ré-échapper doublerait les entités.
      return `<span data-confluence-status="${escapeAttr(colour)}" style="${statusStyle(colour)}">${title}</span>`;
    },
  );
}

// draw.io → préservé verbatim. Filet de sécurité seulement : drawio-diagrams.ts convertit déjà les
// blocs draw.io en image PNG en amont (voir convertDrawioBlocksToImages) - n'arrive ici que si la
// conversion a échoué ou qu'aucun imagesDir n'est configuré.
// Ex. `<ac:structured-macro ac:name="drawio">...</ac:structured-macro>` → `<div data-confluence-macro-preserved="1">...</div>`
export function preserveDrawioMacros(html: string): string {
  html = html.replace(/<ac:adf-extension[\s\S]*?<\/ac:adf-extension>/g, (m) => preserveAsSentinel(m));
  html = html.replace(macroRegex("drawio"), (m) => preserveAsSentinel(m));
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

// Panneau ADF (note violette) → <blockquote data-macro-type="note">. Seuls les attributs panel-type / local-id sont
// reconnus : un panneau personnalisé (couleur, icône) reste préservé tel quel.
// Ex. `<ac:adf-extension><ac:adf-node type="panel"><ac:adf-attribute key="panel-type">note</ac:adf-attribute><ac:adf-content><p>x</p></ac:adf-content></ac:adf-node><ac:adf-fallback>…</ac:adf-fallback></ac:adf-extension>`
// → `<blockquote data-macro-type="note"><p>x</p></blockquote>`
export function convertAdfPanels(html: string): string {
  const starts = [...html.matchAll(/<ac:adf-extension>\s*<ac:adf-node type="panel">/g)].map((m) => m.index);
  for (const start of starts.reverse()) {
    const end = findElementEnd(html, start, "ac:adf-extension");
    const block = html.slice(start, end);
    const head = block.slice(0, block.indexOf("<ac:adf-content>"));
    const type = head.match(/<ac:adf-attribute key="panel-type">(\w+)<\/ac:adf-attribute>/)?.[1];
    const keys = [...head.matchAll(/<ac:adf-attribute key="([^"]+)"/g)].map((m) => m[1]);
    const contentEnd = block.lastIndexOf("</ac:adf-content>");
    if (!type || !ADF_PANEL_MARKERS.includes(type) || keys.some((k) => k !== "panel-type" && k !== "local-id") || contentEnd < head.length) continue;
    const body = block.slice(head.length + "<ac:adf-content>".length, contentEnd);
    html = `${html.slice(0, start)}<blockquote data-macro-type="${type}">${body}</blockquote>${html.slice(end)}`;
  }
  return html;
}
