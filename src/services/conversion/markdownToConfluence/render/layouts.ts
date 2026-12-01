import { Token, Tokens } from "marked";

import {
  LAYOUT_CLOSE_RE,
  LAYOUT_COLUMN_RE,
  LAYOUT_OPEN_TAG,
  LayoutSpec,
  layoutSectionXml,
  parseLayoutOpen,
  plainSectionXml,
} from "../../shared/layouts.js";

const htmlText = (t: Token): string => (t.type === "html" ? (t as Tokens.HTML).text.trim() : "");

/**
 * Blocs de premier niveau avec marqueurs `<!-- layout … -->` → `<ac:layout>` : chaque mise en page devient une section,
 * le contenu hors marqueurs des sections pleine largeur. `undefined` sans marqueur (page sans mise en page).
 */
export function renderWithLayouts(tokens: readonly Token[], render: (tokens: Token[]) => string): string | undefined {
  if (!tokens.some((t) => parseLayoutOpen(htmlText(t)))) return undefined;

  const sections: string[] = [];
  let loose: Token[] = [];
  const flushLoose = () => {
    const xml = render(loose).trim();
    if (xml) sections.push(plainSectionXml(xml));
    loose = [];
  };

  for (let i = 0; i < tokens.length; i++) {
    const spec: LayoutSpec | undefined = parseLayoutOpen(htmlText(tokens[i]));
    if (!spec) {
      loose.push(tokens[i]);
      continue;
    }
    flushLoose();
    const cells: Token[][] = [];
    for (i++; i < tokens.length && !LAYOUT_CLOSE_RE.test(htmlText(tokens[i])); i++) {
      if (LAYOUT_COLUMN_RE.test(htmlText(tokens[i]))) cells.push([]);
      else if (cells.length) cells[cells.length - 1].push(tokens[i]);
      else if (tokens[i].type !== "space") cells.push([tokens[i]]); // contenu avant le premier `<!-- column -->`
    }
    sections.push(layoutSectionXml(spec, cells.map(render)));
  }
  flushLoose();
  return `${LAYOUT_OPEN_TAG}\n${sections.join("\n")}\n</ac:layout>`;
}
