import { escapeAttr } from "./xml-escaping.js";

// Sentinelle portant un fragment XML sans équivalent Markdown à travers l'étape HTML intermédiaire.
// Pull : Turndown la réencode en base64 dans le .md final. Publish : consommée en mémoire, jamais encodée.
// `"` échappé aussi : les nettoyages d’attributs du pipeline (local-id, data-*) ne doivent pas mordre dans le XML porté.
export const PRESERVED_MACRO_ATTR = "data-confluence-macro-preserved";

export function preserveAsSentinel(xml: string): string {
  return `<div ${PRESERVED_MACRO_ATTR}="1">${escapeAttr(xml)}</div>`;
}

export function preserveRichContentAsSentinel(xml: string): string {
  return `<div data-confluence-macro="${Buffer.from(xml, "utf-8").toString("base64")}"></div>`;
}
