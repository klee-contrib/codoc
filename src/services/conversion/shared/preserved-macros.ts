import { escapeAttr } from "./xml-escaping.js";

// Sentinelles portant un fragment XML sans équivalent Markdown à travers l'étape HTML intermédiaire.
// Publish : `preserveAsSentinel`, consommée en mémoire (XML échappé dans le texte du div), jamais écrite dans un .md.
// `"` échappé aussi : les nettoyages d’attributs du pipeline (local-id, data-*) ne doivent pas mordre dans le XML porté.
export const PRESERVED_MACRO_ATTR = "data-confluence-macro-preserved";

/** Sentinelle du publish (XML en texte échappé). Ex. `preserveAsSentinel("<a/>")` → `<div data-confluence-macro-preserved="1">&lt;a/&gt;</div>` */
export function preserveAsSentinel(xml: string): string {
  return `<div ${PRESERVED_MACRO_ATTR}="1">${escapeAttr(xml)}</div>`;
}

/**
 * Sentinelle écrite telle quelle dans le .md (pull) : XML en base64 dans l'attribut, encodé AVANT turndown. Encodé
 * depuis le texte du div, il perdait ses retours à la ligne et son indentation (blancs réduits par turndown).
 * Ex. `preserveRichContentAsSentinel("<a/>")` → `<div data-confluence-macro="PGEvPg=="></div>`
 */
export function preserveRichContentAsSentinel(xml: string): string {
  return `<div data-confluence-macro="${Buffer.from(xml, "utf-8").toString("base64")}"></div>`;
}
