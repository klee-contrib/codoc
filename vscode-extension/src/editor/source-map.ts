// Éditeur visuel : plugin markdown-it qui relie le HTML rendu aux lignes du Markdown source.
// - `data-block="début-fin"` sur chaque bloc de premier niveau (lignes 0-based, fin exclue) ;
// - `data-table="début-fin"` sur chaque tableau Markdown, quel que soit son niveau ;
// - `data-html-table="début-fin"` sur le conteneur d'un tableau HTML de premier niveau (fusion de cellules…) ;
// - `data-block` aussi sur une section en colonnes (`<!-- layout -->` … `<!-- /layout -->`), dont les blocs gardent le leur ;
// - `data-line="n"` sur chaque élément de liste (cases à cocher) ;
// - `data-text="début-fin"` sur chaque paragraphe et titre (édition en place), et de quoi retrouver le Markdown
//   d'origine du contenu en ligne (`data-md`, `data-href`, `data-src`…, cf. webview/serialize.ts).
// Les blocs rendus sans attributs (code, HTML brut équilibré) sont enveloppés dans un `<div data-block>`.
// À appliquer après `codocMarkdownIt` (cf. visual-editor.ts).
import type MarkdownIt from "markdown-it";
import type { RenderRule } from "markdown-it/lib/renderer.mjs";
import type Token from "markdown-it/lib/token.mjs";

/** Commentaires codoc qui ouvrent/ferment des conteneurs (colonnes…) : HTML déséquilibré, à ne pas envelopper. */
const CONTAINER_COMMENT = /^<!--\s*\/?(layout|column|toc|excerpt|jira-chart-preview|eazybi-preview)\b/;
const HTML_TABLE = /^<table\b/i;
const TOC_OPEN = /^<!--\s*toc\b/;
const TOC_CLOSE = /^<!--\s*\/toc\b/;
const LAYOUT_OPEN = /^<!--\s*layout\b/;
const LAYOUT_CLOSE = /^<!--\s*\/layout\b/;

/** Résolution des images relatives (URI de webview), portée par `env`. */
export interface SourceMapEnv {
  codocResolveImage?: (src: string) => string | undefined;
}

/** Solde ouvertures − fermetures des balises qui structurent un bloc HTML. */
export function tagBalance(html: string, tags = "table|div|details"): number {
  let balance = 0;
  for (const m of html.matchAll(new RegExp(`<(/?)(?:${tags})\\b[^>]*?(/?)>`, "gi"))) if (!m[2]) balance += m[1] ? -1 : 1;
  return balance;
}

export function sourceMap(md: MarkdownIt): MarkdownIt {
  const esc = md.utils.escapeHtml;

  // Échappements et entités : gardés tels qu'écrits (`\*`, `&amp;`) pour l'édition en place.
  md.core.ruler.before("text_join", "codoc_keep_escapes", (state) => {
    for (const token of state.tokens) {
      for (const child of token.children ?? []) {
        if (child.type !== "text_special") continue;
        child.type = "html_inline";
        child.content = `<span class="codoc-esc" data-md="${esc(child.markup)}">${esc(child.content)}</span>`;
      }
    }
  });
  // Cible des liens, avant que `codocMarkdownIt` ne transforme mentions et liens de page en `<span>`.
  md.core.ruler.before("codoc_inline", "codoc_keep_href", (state) => {
    for (const token of state.tokens) {
      for (const child of token.children ?? []) {
        if (child.type === "link_open") child.meta = { ...child.meta, href: child.attrGet("href"), title: child.attrGet("title") };
      }
    }
  });

  md.core.ruler.push("codoc_source_map", (state) => {
    const tokens = state.tokens;
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (token.children) markInline(token.children);
      if (!token.map || token.nesting < 0) continue;
      const range = `${token.map[0]}-${token.map[1]}`;
      if (token.level === 0 && token.block) token.attrSet("data-block", range);
      if (token.type === "table_open") token.attrSet("data-table", range);
      if (token.type === "list_item_open") token.attrSet("data-line", String(token.map[0]));
      if ((token.type === "paragraph_open" || (token.type === "heading_open" && token.markup.startsWith("#"))) && tokens[i + 1]?.type === "inline") {
        token.attrSet("data-text", range);
      }
      if (token.type === "html_block" && token.level === 0 && HTML_TABLE.test(token.content.trim()) && tagBalance(token.content, "table") > 0) {
        i = groupHtmlTable(state.Token, tokens, i);
      }
      if (token.type === "html_block" && token.level === 0 && TOC_OPEN.test(token.content.trim())) i = groupToc(state.Token, tokens, i);
      else if (token.type === "html_block" && token.level === 0 && LAYOUT_OPEN.test(token.content.trim())) i = groupLayout(state.Token, tokens, i);
    }
  });

  const wrap = (name: string, skip?: (content: string) => boolean): void => {
    const inner: RenderRule = md.renderer.rules[name] ?? ((t, i, o, _e, self) => self.renderToken(t, i, o));
    md.renderer.rules[name] = (tokens, idx, options, env, self) => {
      const token = tokens[idx];
      const range = token.attrGet("data-block");
      const content = token.content.trim();
      if (!range || skip?.(content)) return inner(tokens, idx, options, env, self);
      token.attrs = token.attrs?.filter(([name]) => name !== "data-block") ?? null;
      const table = name === "html_block" && HTML_TABLE.test(content) ? ` codoc-html-table" data-html-table="${range}` : "";
      return `<div class="codoc-raw-block${table}" data-block="${range}">${inner(tokens, idx, options, env, self)}</div>\n`;
    };
  };
  wrap("fence");
  wrap("code_block");
  // HTML déséquilibré (ouverture de conteneur…) : l'envelopper casserait la structure de la page.
  wrap("html_block", (content) => CONTAINER_COMMENT.test(content) || tagBalance(content) !== 0);

  // Paragraphes masqués (listes serrées) : un `<span>` garde la plage pour l'édition en place.
  const visibleText = (tokens: Token[], open: number) => {
    const t = tokens[open];
    return t?.type === "paragraph_open" && t.hidden && t.attrGet("data-text") && tokens[open + 1]?.content.trim() ? t.attrGet("data-text") : null;
  };
  md.renderer.rules.paragraph_open = (tokens, idx, options, _env, self) => {
    const range = visibleText(tokens, idx);
    return range ? `<span class="codoc-text" data-text="${range}">` : self.renderToken(tokens, idx, options);
  };
  md.renderer.rules.paragraph_close = (tokens, idx, options, _env, self) =>
    visibleText(tokens, idx - 2) ? "</span>" : self.renderToken(tokens, idx, options);

  const image = md.renderer.rules.image!;
  md.renderer.rules.image = (tokens, idx, options, env: SourceMapEnv, self) => {
    const token = tokens[idx];
    const src = token.attrGet("src");
    if (src) token.attrSet("data-src", src);
    const resolved = src && env.codocResolveImage?.(src);
    if (resolved) token.attrSet("src", resolved);
    return image(tokens, idx, options, env, self);
  };
  return md;
}

/** Marqueurs Markdown des éléments en ligne, pour retrouver le source à partir du DOM. */
function markInline(children: Token[]): void {
  for (const child of children) {
    if (child.type === "strong_open" || child.type === "em_open" || child.type === "s_open" || child.type === "code_inline") {
      child.attrSet("data-md", child.markup);
    } else if (child.type === "link_open") {
      const meta = child.meta as { href?: string; title?: string } | undefined;
      if (meta?.href != null) child.attrSet("data-href", meta.href);
      if (meta?.title) child.attrSet("data-title", meta.title);
      if (child.markup === "linkify" || child.markup === "autolink") child.attrSet("data-md-link", child.markup);
    } else if (child.type === "image") {
      const title = child.attrGet("title");
      if (title) child.attrSet("data-title", title);
    }
  }
}

/**
 * Sommaire `<!-- toc -->` … `<!-- /toc -->` : un seul bloc (sélection, ↻, suppression des marqueurs avec la liste),
 * la liste générée n'est ni un bloc ni éditable en place. Renvoie l'index du dernier jeton.
 */
function groupToc(TokenCtor: typeof Token, tokens: Token[], first: number): number {
  const last = tokens.findIndex((t, j) => j > first && t.type === "html_block" && t.level === 0 && TOC_CLOSE.test(t.content.trim()));
  if (last < 0 || !tokens[first].map || !tokens[last].map) return first;
  const range = `${tokens[first].map![0]}-${tokens[last].map![1]}`;
  for (let j = first; j <= last; j++) {
    const t = tokens[j];
    t.attrs = t.attrs?.filter(([name]) => name !== "data-block" && name !== "data-text") ?? null;
  }
  const open = new TokenCtor("html_block", "", 0);
  open.content = `<div class="codoc-toc-block" data-block="${range}">\n`;
  const close = new TokenCtor("html_block", "", 0);
  close.content = "</div>\n";
  tokens.splice(last + 1, 0, close);
  tokens.splice(first, 0, open);
  return last + 2;
}

/**
 * Section en colonnes `<!-- layout … -->` … `<!-- /layout -->` : enveloppée dans un bloc (sélection, suppression,
 * type et largeur, cf. webview/layout-ui.ts) ; ses blocs intérieurs restent des blocs. Renvoie l'index du jeton
 * d'ouverture, pour que la boucle traite ensuite le contenu (sections imbriquées comprises).
 */
function groupLayout(TokenCtor: typeof Token, tokens: Token[], first: number): number {
  let depth = 0;
  let last = -1;
  for (let j = first; j < tokens.length; j++) {
    const t = tokens[j];
    if (t.type !== "html_block" || t.level !== 0) continue;
    const content = t.content.trim();
    if (LAYOUT_OPEN.test(content)) depth++;
    else if (LAYOUT_CLOSE.test(content) && --depth === 0) {
      last = j;
      break;
    }
  }
  if (last < 0 || !tokens[first].map || !tokens[last].map) return first;
  const range = `${tokens[first].map![0]}-${tokens[last].map![1]}`;
  const open = new TokenCtor("html_block", "", 0);
  open.content = `<div class="codoc-layout-block" data-block="${range}">\n`;
  const close = new TokenCtor("html_block", "", 0);
  close.content = "</div>\n";
  tokens.splice(last + 1, 0, close);
  tokens.splice(first, 0, open);
  return first + 1;
}

/**
 * Tableau HTML dont les cellules contiennent du Markdown (lignes vides) : markdown-it le découpe en plusieurs blocs.
 * On les regroupe sous un conteneur unique (`data-block`, `data-html-table`) ; renvoie l'index du dernier jeton.
 */
function groupHtmlTable(TokenCtor: typeof Token, tokens: Token[], first: number): number {
  let balance = 0;
  let last = -1;
  for (let j = first; j < tokens.length; j++) {
    const t = tokens[j];
    if (t.type === "html_block") balance += tagBalance(t.content, "table");
    if (balance <= 0) {
      last = j;
      break;
    }
  }
  if (last < 0) return first;
  const start = tokens[first].map![0];
  const end = tokens[last].map![1];
  for (let j = first; j <= last; j++) {
    const t = tokens[j];
    if (t.attrGet("data-block")) t.attrs = t.attrs!.filter(([name]) => name !== "data-block");
  }
  const open = new TokenCtor("html_block", "", 0);
  open.content = `<div class="codoc-raw-block codoc-html-table" data-block="${start}-${end}" data-html-table="${start}-${end}">\n`;
  const close = new TokenCtor("html_block", "", 0);
  close.content = "</div>\n";
  tokens.splice(last + 1, 0, close);
  tokens.splice(first, 0, open);
  return last + 2;
}
