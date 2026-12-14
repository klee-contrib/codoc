// Rendu Markdown (markdown-it) des textes d'un ticket Jira et options de rendu.
import MarkdownIt from "markdown-it";

import { codocMarkdownIt } from "../preview/codoc-markdown-it.js";

export interface JiraRenderOptions {
  /** Traduit un chemin relatif d'image (pièce jointe) en URL chargeable par la page. */
  resolveImage?: (src: string) => string | undefined;
  /** Instant de référence des dates relatives (« il y a 3 jours ») et des échéances dépassées ; maintenant par défaut. */
  now?: Date;
}

const md = new MarkdownIt({ html: true, linkify: true }).use(codocMarkdownIt);
export const esc = md.utils.escapeHtml;

export const isExternal = (src: string) => /^[a-z][\w+.-]*:|^\/\/|^#/i.test(src);

const defaultImage = md.renderer.rules.image!;
md.renderer.rules.image = (tokens, idx, options, env: JiraRenderOptions, self) => {
  const src = tokens[idx].attrGet("src");
  const resolved = src && !isExternal(src) ? env.resolveImage?.(src) : undefined;
  if (resolved) tokens[idx].attrSet("src", resolved);
  return defaultImage(tokens, idx, options, env, self);
};

export const renderMd = (text: string, env: JiraRenderOptions) => md.render(text, env);
export const inline = (text: string) => md.renderInline(text);
/** Texte brut d'un fragment Markdown en ligne (échappements retirés). */
export const plain = (text: string) => text.replace(/\\(.)/g, "$1");
