import { escapeAttr } from "../../shared/xml-escaping.js";
import { structuredMacro } from "../../shared/confluence-macro-builder.js";
import { LAYOUT_OPEN_TAG, PLAIN_SECTION_START, plainSectionXml } from "../../shared/layouts.js";

/** Plages [début, fin[ de chaque `<table>`, imbriquées comprises. Ex. `tableSpans("<table></table>")` → `[[0, 15]]` */
function tableSpans(html: string): Array<[number, number]> {
  const spans: Array<[number, number]> = [];
  const open: number[] = [];
  for (const m of html.matchAll(/<(\/?)table\b[^>]*>/gi)) {
    const i = m.index ?? 0;
    if (!m[1]) open.push(i);
    else {
      const start = open.pop();
      if (start !== undefined) spans.push([start, i + m[0].length]);
    }
  }
  return spans;
}

// Le Fabric editor rejette un tableau qui combine colgroup, rowspan et macro status (bug connu) : seul le colgroup
// de ces tableaux est retiré, les autres gardent leurs largeurs de colonnes.
function stripFragileColgroups(html: string): string {
  const fragile = tableSpans(html)
    .filter(([s, e]) => /\browspan="(?!1")/i.test(html.slice(s, e)) && /ac:name="status"/.test(html.slice(s, e)))
    .map(([s]) => s)
    .sort((a, b) => b - a);
  for (const s of fragile) {
    html = html.slice(0, s) + html.slice(s).replace(/^(<table\b[^>]*>)\s*<colgroup\b[^>]*>[\s\S]*?<\/colgroup>/i, "$1");
  }
  return html;
}

/** Enveloppe le corps converti : bandeau « Généré le … » + sommaire (optionnel), puis le corps. */
export function buildConfluencePage(body: string, generatedAt: string, generateSummary = true): string {
  const info = structuredMacro("info", {
    richTextBody: `    <p><strong>Généré le :</strong> ${escapeAttr(generatedAt)}</p>`,
  });
  const toc = generateSummary ? structuredMacro("toc", {
    params: [
      ["printable", "true"],
      ["style", "disc"],
      ["maxLevel", "3"],
      ["minLevel", "1"],
      ["type", "list"],
      ["outline", "false"],
    ],
  }) : undefined;
  const header = toc ? [info, "", toc] : [info];
  body = stripFragileColgroups(body);
  if (!body.startsWith(LAYOUT_OPEN_TAG)) return [...header, "", body].join("\n");

  // Page en colonnes : tout le contenu doit être dans une section → en-tête dans la première section pleine
  // largeur, ou dans une nouvelle section en tête.
  if (body.startsWith(PLAIN_SECTION_START)) return [PLAIN_SECTION_START + header.join("\n"), "", body.slice(PLAIN_SECTION_START.length)].join("\n");
  return `${LAYOUT_OPEN_TAG}\n${plainSectionXml(header.join("\n"))}\n${body.slice(LAYOUT_OPEN_TAG.length).trimStart()}`;
}
