import {structuredMacro} from '../shared/confluence-macro-builder.js'
import {preserveRichContentAsSentinel} from '../shared/preserved-macros.js'
import {findTocBlocks} from '../shared/toc.js'
import {escapeXml} from '../shared/xml-escaping.js'

// Blocs `<!-- toc … -->…<!-- /toc -->` → macro Confluence `toc` (paramètres du marqueur) ; la liste locale est ignorée.
// Ex. `<!-- toc maxLevel=2 -->\n- [A](#a)\n<!-- /toc -->`
// → sentinelle de `<ac:structured-macro ac:name="toc"><ac:parameter ac:name="maxLevel">2</ac:parameter>…`
export function manageTocsInMarkdown(markdown: string): string {
  const blocks = findTocBlocks(markdown)
  if (!blocks.length) return markdown
  const lines = markdown.split('\n')
  for (const b of [...blocks].reverse()) {
    const params = b.params.map(([k, v]) => [escapeXml(k), escapeXml(v)] as [string, string])
    const macro = preserveRichContentAsSentinel(structuredMacro('toc', {params}))
    const blank = b.prefix.trimEnd()
    lines.splice(b.start, b.end - b.start + 1, blank, b.prefix + macro, blank)
  }
  return lines.join('\n')
}
