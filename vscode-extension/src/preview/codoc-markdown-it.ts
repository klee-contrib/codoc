// Aperçu Markdown de VS Code / Kiro : plugin markdown-it qui rend les syntaxes codoc comme leurs composants
// Confluence (panneaux, colonnes, sommaire, extraits, statuts, dates, mentions, liens de page, graphiques…).
// Purement visuel : le fichier n'est pas modifié. Styles dans media/codoc-preview.css (classes `codoc-*`,
// l'aperçu de VS Code assainissant les styles en ligne).
import type MarkdownIt from "markdown-it";
import type StateCore from "markdown-it/lib/rules_core/state_core.mjs";
import type Token from "markdown-it/lib/token.mjs";

import { atlassianEmojiGlyph, isAtlassianEmoji } from "../../../src/services/conversion/shared/emoticons.js";
import { LAYOUT_CELL_COUNTS } from "../../../src/services/conversion/shared/layouts.js";
import { BLOCK_WIDTH_SUFFIX_PATTERN } from "../../../src/services/conversion/shared/block-width.js";
import { RICH_BODY_MARKERS_PATTERN } from "../../../src/services/conversion/shared/macro-types.js";
import { CUSTOM_PANEL_MARKER, parseCustomPanelLook } from "../../../src/services/conversion/shared/custom-panel.js";
import { highlightHex, parseWidths, widthPx } from "../../../src/services/conversion/shared/table-compact.js";
import { isOpenapiLanguage, parseOpenapiOptions } from "../../../src/services/conversion/shared/openapi-options.js";

/** Panneau reconnu sur un `blockquote_open` / `blockquote_close`. */
interface PanelMeta {
  kind: "panel" | "expand" | "quote";
  type: string;
  title?: string;
  implicit?: boolean;
}

/** État de rendu partagé entre blocs HTML (colonnes ouvertes), porté par `env`. */
interface CodocEnv {
  codocColumns?: boolean[];
}

const MARKER_RE = new RegExp(`^\\[(${RICH_BODY_MARKERS_PATTERN}|quote)(?: ([^\\n\\]]+))?\\](?:[ \\t]+${BLOCK_WIDTH_SUFFIX_PATTERN})?[ \\t]*\\n?`);
/** Séparateur avec largeur : `--- {wide 760}` (paragraphe pour markdown-it). */
const WIDE_HR_RE = new RegExp(`^---[ \\t]+${BLOCK_WIDTH_SUFFIX_PATTERN}$`);
const ALIASES: Record<string, string> = { tip: "success" };

const PANEL_LABELS: Record<string, string> = {
  info: "Info",
  success: "Réussite",
  warning: "Avertissement",
  error: "Erreur",
  note: "Note",
};

const CARD_LABELS: Record<string, string> = { "jira-chart": "Graphique Jira", "eazybi-report": "Rapport eazyBI" };

const IMAGE_EXT = /\.(png|jpe?g|gif|svg|webp|bmp|ico)$/i;
const JIRA_ISSUE = /\/browse\/([A-Z][A-Z0-9_]+-\d+)\/?$/;
const TEXT_SPECIALS = /📅 (\d{4}-\d{2}-\d{2})|:([a-z_]+):/g;
const TASK_PREFIX = /^\[([ xX])\](?: |$)/;
const COMMENT_RE = /^<!--\s*(\/?)(layout|column|toc|excerpt|jira-chart-preview|eazybi-preview)(?::([\w-]+))?\b([^]*?)-->\s*$/;

/** Plugin à passer à `md.use()` (cf. `extendMarkdownIt` dans extension.ts). */
export function codocMarkdownIt(md: MarkdownIt): MarkdownIt {
  const esc = md.utils.escapeHtml;

  md.core.ruler.after("block", "codoc_panels", detectPanels);
  md.core.ruler.after("codoc_panels", "codoc_wide_hr", wideHrs);
  md.core.ruler.push("codoc_inline", (state) => {
    state.tokens.forEach((token, i) => {
      if (token.type !== "inline" || !token.children) return;
      markTask(state, i);
      rewriteLinks(token.children);
      token.children = expandTextSpecials(state, token.children, esc);
    });
  });

  // Panneaux, blocs dépliables, citations
  md.renderer.rules.blockquote_open = (tokens, idx, _options, env, self) => {
    const token = tokens[idx];
    const meta = token.meta as PanelMeta | undefined;
    const title = meta?.title ? md.renderInline(meta.title, env) : "";
    if (!meta || meta.kind === "quote") return self.renderToken(tokens, idx, _options);
    if (meta.kind === "expand") {
      token.attrJoin("class", "codoc-expand");
      return `<details${self.renderAttrs(token)} open><summary>${title || "Développer"}</summary><div class="codoc-expand-body">\n`;
    }
    token.attrJoin("class", `codoc-panel codoc-panel-${meta.type}${meta.implicit ? " codoc-implicit" : ""}`);
    if (meta.type === CUSTOM_PANEL_MARKER) return renderCustomPanelOpen(meta.title ?? "", self.renderAttrs(token), esc);
    const label = meta.implicit ? ` title="Sans marqueur : publié comme panneau ${PANEL_LABELS.info}"` : "";
    return `<div${self.renderAttrs(token)}${label}><div class="codoc-panel-body">${title ? `<p class="codoc-panel-title">${title}</p>` : ""}\n`;
  };
  md.renderer.rules.blockquote_close = (tokens, idx, options, _env, self) => {
    const meta = tokens[idx].meta as PanelMeta | undefined;
    if (!meta || meta.kind === "quote") return self.renderToken(tokens, idx, options);
    return meta.kind === "expand" ? "</div></details>\n" : "</div></div>\n";
  };

  // Commentaires codoc (colonnes, sommaire, extraits) et macros non gérées
  const defaultHtmlBlock = md.renderer.rules.html_block!;
  md.renderer.rules.html_block = (tokens, idx, options, env, self) => {
    const content = tokens[idx].content;
    const comment = content.trim().match(COMMENT_RE);
    if (comment) return renderComment(comment, env as CodocEnv, esc) ?? defaultHtmlBlock(tokens, idx, options, env, self);
    return viewTables(defaultHtmlBlock(tokens, idx, options, env, self)).replace(UNHANDLED_MACRO, (m, b64) => labelMacro(m, b64, esc));
  };
  const defaultHtmlInline = md.renderer.rules.html_inline!;
  md.renderer.rules.html_inline = (tokens, idx, options, env, self) =>
    defaultHtmlInline(tokens, idx, options, env, self).replace(UNHANDLED_MACRO, (m, b64) => labelMacro(m, b64, esc));

  // Graphique Jira, rapport eazyBI, swagger
  const defaultFence = md.renderer.rules.fence!;
  md.renderer.rules.fence = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    const lang = token.info.trim().split(/\s+/)[0];
    if (isOpenapiLanguage(lang)) return renderOpenapi(token, defaultFence(tokens, idx, options, env, self), esc);
    const label = CARD_LABELS[lang];
    if (!label) return defaultFence(tokens, idx, options, env, self);
    token.attrJoin("class", `codoc-card codoc-card-${lang}`);
    return `<div${self.renderAttrs(token)}><div class="codoc-label">${label}</div>${renderParams(token.content, esc)}</div>\n`;
  };

  return md;
}

// ─── Panneaux ────────────────────────────────────────────────────────────────

/** `> [panel :triangular_flag: #EFFFD6]` : icône en tête (glyphe de l'emoji Atlassian, ou l'emoji lui-même), couleur en infobulle. */
function renderCustomPanelOpen(spec: string, attrs: string, esc: (s: string) => string): string {
  const { icon, bgColor } = parseCustomPanelLook(spec);
  const short = icon?.match(/^:([a-z0-9_+-]+):$/)?.[1];
  const glyph = short ? atlassianEmojiGlyph(short) ?? icon : icon;
  const tip = bgColor ? ` title="Fond ${esc(bgColor)}"` : "";
  return `<div${attrs}${tip}>${glyph ? `<span class="codoc-panel-icon">${esc(glyph)}</span>` : ""}<div class="codoc-panel-body">\n`;
}

/** `> [type Titre]` : lit le marqueur dans le premier paragraphe du blockquote, le retire, annote ouverture et fermeture. */
function detectPanels(state: StateCore): void {
  const open: Token[] = [];
  state.tokens.forEach((token, i) => {
    if (token.type === "blockquote_close") {
      const start = open.pop();
      if (start) token.meta = start.meta;
      return;
    }
    if (token.type !== "blockquote_open") return;
    open.push(token);
    const inline = state.tokens[i + 2];
    const match = state.tokens[i + 1]?.type === "paragraph_open" && inline?.type === "inline" ? inline.content.match(MARKER_RE) : null;
    if (!match) {
      token.meta = { kind: "panel", type: "info", implicit: true } satisfies PanelMeta;
      return;
    }
    const marker = match[1].toLowerCase();
    const type = ALIASES[marker] ?? marker;
    const kind = type === "quote" ? "quote" : type === "expand" ? "expand" : "panel";
    token.meta = { kind, type, title: match[2]?.trim() } satisfies PanelMeta;
    inline.content = inline.content.slice(match[0].length);
    if (!inline.content.trim()) state.tokens[i + 1].hidden = state.tokens[i + 3].hidden = true;
  });
}

/** Paragraphe `--- {wide 760}` → `<hr>`. */
function wideHrs(state: StateCore): void {
  for (let i = state.tokens.length - 3; i >= 0; i--) {
    const [open, inline] = [state.tokens[i], state.tokens[i + 1]];
    if (open.type !== "paragraph_open" || inline.type !== "inline" || !WIDE_HR_RE.test(inline.content.trim())) continue;
    const hr = new state.Token("hr", "hr", 0);
    hr.block = true;
    hr.map = open.map;
    hr.level = open.level;
    state.tokens.splice(i, 3, hr);
  }
}

// ─── Blocs HTML ──────────────────────────────────────────────────────────────

const UNHANDLED_MACRO = /<div data-confluence-macro="([A-Za-z0-9+/=]+)"/g;

/**
 * Forme compacte des tableaux rendue à l'écran (le source n'est pas modifié) : `data-widths` → `<colgroup>`,
 * `data-bg` → couleur de fond. Ajouts marqués `data-codoc-view`, retirés à la sérialisation (cf. `cleanCellHtml`).
 * Ex. `<table data-widths="226 50.5">` → `<table data-widths="226 50.5"><colgroup data-codoc-view><col style="width:226px">…`
 */
export function viewTables(html: string): string {
  if (!/\sdata-(?:widths|bg)="/.test(html)) return html;
  return html
    .replace(/<table\b[^>]*?\sdata-widths="([^"]*)"[^>]*>/gi, (open, widths: string) => {
      const cols = parseWidths(widths).map((w) => `<col style="width:${widthPx(w)}px">`);
      return `${open}<colgroup data-codoc-view>${cols.join("")}</colgroup>`;
    })
    .replace(/<(td|th)\b([^>]*?)\sdata-bg="([^"]*)"([^>]*)>/gi, (tag, name: string, before: string, value: string, after: string) => {
      const hex = highlightHex(value);
      return !hex || /\sstyle=/i.test(before + after) ? tag : `<${name}${before} data-bg="${value}"${after} style="background-color:${hex}" data-codoc-view>`;
    });
}

/** Ajoute le nom de la macro (décodé du XML base64) pour l'afficher en CSS. */
function labelMacro(match: string, b64: string, esc: (s: string) => string): string {
  let name = "inconnue";
  try {
    const xml = new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
    name = xml.match(/ac:name="([^"]+)"/)?.[1] ?? name;
  } catch {
    // base64 invalide : nom générique
  }
  return `${match} class="codoc-unhandled" data-codoc-macro="${esc(name)}"`;
}

/** Ouvre/ferme les conteneurs d'un commentaire codoc ; undefined = commentaire laissé tel quel. */
function renderComment(m: RegExpMatchArray, env: CodocEnv, esc: (s: string) => string): string | undefined {
  const [, closing, kind, name, rest] = m;
  const columns = (env.codocColumns ??= []);
  switch (kind) {
    case "layout": {
      if (closing) {
        const open = columns.pop();
        return open === undefined ? undefined : `${open ? "</div>" : ""}</div>\n`;
      }
      const [type = "two_equal", mode = "default"] = rest.trim().split(/\s+/);
      columns.push(false);
      const count = LAYOUT_CELL_COUNTS[type];
      const unknown = count ? "" : " codoc-unknown";
      return `<div class="codoc-layout codoc-layout-${esc(type)} codoc-mode-${esc(mode)}${unknown}" data-codoc-columns="${count ?? "?"}">\n`;
    }
    case "column": {
      if (!columns.length) return undefined;
      const wasOpen = columns[columns.length - 1];
      columns[columns.length - 1] = true;
      return `${wasOpen ? "</div>" : ""}<div class="codoc-column">\n`;
    }
    case "toc":
      return closing ? "</div>\n" : `<div class="codoc-toc"><div class="codoc-label">Sommaire</div>\n`;
    case "excerpt":
      return closing ? "</div>\n" : `<div class="codoc-excerpt"><div class="codoc-label">Extrait${name ? ` « ${esc(name)} »` : ""}</div>\n`;
    default:
      return ""; // marqueurs d'aperçu (jira-chart-preview, eazybi-preview) : invisibles
  }
}

/** Paramètres JSON d'un graphique, en liste clé/valeur ; JSON invalide → bloc brut signalé. */
function renderParams(json: string, esc: (s: string) => string): string {
  try {
    const params = JSON.parse(json) as Record<string, unknown>;
    const rows = Object.entries(params).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(typeof v === "string" ? v : JSON.stringify(v))}</dd>`);
    return `<dl>${rows.join("")}</dl>`;
  } catch {
    return `<div class="codoc-error">JSON invalide : le bloc sera publié tel quel.</div><pre><code>${esc(json)}</code></pre>`;
  }
}

/**
 * Bloc ```openapi : carte « Swagger (OpenAPI) » (titre et version de l'API, réglages, définition repliée). L'éditeur
 * visuel y monte Swagger UI (webview/swagger.ts) d'après `data-openapi-options` ; l'aperçu Markdown garde la carte.
 */
function renderOpenapi(token: Token, code: string, esc: (s: string) => string): string {
  const options = parseOpenapiOptions(token.info.trim().replace(/^\S+/, "").replace(new RegExp(`${BLOCK_WIDTH_SUFFIX_PATTERN}\\s*$`), ""));
  const { title, version } = openapiInfo(token.content);
  const heading = title ? ` · ${esc(title)}${version ? ` <code>${esc(version)}</code>` : ""}` : "";
  const settings = Object.entries(options).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`);
  return [
    `<div class="codoc-card codoc-openapi" data-openapi-options="${esc(JSON.stringify(options))}">`,
    `<div class="codoc-label">Swagger (OpenAPI)${heading}</div>`,
    settings.length ? `<dl class="codoc-openapi-settings">${settings.join("")}</dl>` : "",
    `<details class="codoc-openapi-source"><summary>Définition OpenAPI</summary>${code}</details>`,
    `</div>\n`,
  ].join("");
}

/** Titre et version de l'API (`info.title` / `info.version`), en YAML ou JSON, sans analyser toute la définition. */
export function openapiInfo(source: string): { title?: string; version?: string } {
  const unquote = (v: string | undefined) => v?.trim().replace(/^(["'])(.*)\1,?$/, "$2").replace(/,$/, "").trim() || undefined;
  const yaml = source.match(/^info:[ \t]*\r?\n((?:[ \t]+.*(?:\r?\n|$)|[ \t]*\r?\n)*)/m)?.[1];
  if (yaml) {
    return {
      title: unquote(yaml.match(/^[ \t]+title:[ \t]*(.+)$/m)?.[1]),
      version: unquote(yaml.match(/^[ \t]+version:[ \t]*(.+)$/m)?.[1]),
    };
  }
  const json = source.match(/"info"\s*:\s*\{([^{}]*)/)?.[1] ?? "";
  return { title: json.match(/"title"\s*:\s*"([^"]*)"/)?.[1], version: json.match(/"version"\s*:\s*"([^"]*)"/)?.[1] };
}

// ─── Contenu en ligne ────────────────────────────────────────────────────────

/** Mentions, liens de page, tickets Jira, smart links, pièces jointes. */
function rewriteLinks(children: Token[]): void {
  const stack: Token[] = [];
  for (const token of children) {
    if (token.type === "link_open") {
      stack.push(token);
      classifyLink(token);
    } else if (token.type === "link_close") {
      const open = stack.pop();
      if (open) token.tag = open.tag;
    }
  }
}

function classifyLink(token: Token): void {
  const href = token.attrGet("href") ?? "";
  const decoded = safeDecode(href);
  if (href.startsWith("user:")) {
    toSpan(token, "codoc-mention", "Mention d'utilisateur Confluence");
  } else if (href.startsWith("confluence-page:")) {
    const target = decoded.replace(/^confluence-page:(\/\/)?/, "");
    const [path, section] = target.split("#");
    const where = path.includes("/") && decoded.startsWith("confluence-page://") ? path.replace("/", " › ") : path;
    toSpan(token, "codoc-page-link", `Page Confluence : ${where}${section ? ` # ${section}` : ""}`);
  } else if (JIRA_ISSUE.test(href)) {
    token.attrJoin("class", "codoc-jira-issue");
  } else if (token.markup === "autolink" && /^https?:/.test(href)) {
    token.attrJoin("class", "codoc-smart-link");
  } else if (!/^[a-z][\w+.-]*:|^#/i.test(href) && /(^|\/)img\//.test(href) && !IMAGE_EXT.test(href.split(/[?#]/)[0])) {
    token.attrJoin("class", "codoc-attachment");
  }
}

function toSpan(token: Token, cls: string, title: string): void {
  token.tag = "span";
  token.attrs = [
    ["class", cls],
    ["title", title],
  ];
}

const safeDecode = (s: string): string => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** `📅 AAAA-MM-JJ` → pastille de date ; `:check_mark:` → emoji. */
function expandTextSpecials(state: StateCore, children: Token[], esc: (s: string) => string): Token[] {
  const out: Token[] = [];
  for (const token of children) {
    if (token.type !== "text" || !/📅|:[a-z_]+:/.test(token.content)) {
      out.push(token);
      continue;
    }
    let last = 0;
    for (const m of token.content.matchAll(TEXT_SPECIALS)) {
      const html = m[1] ? dateHtml(m[1], esc) : isAtlassianEmoji(m[2]) ? emojiHtml(m[2]) : undefined;
      if (!html) continue;
      pushText(state, out, token.content.slice(last, m.index));
      const t = new state.Token("html_inline", "", 0);
      t.content = html;
      out.push(t);
      last = m.index + m[0].length;
    }
    pushText(state, out, token.content.slice(last));
  }
  return out;
}

function pushText(state: StateCore, out: Token[], text: string): void {
  if (!text) return;
  const t = new state.Token("text", "", 0);
  t.content = text;
  out.push(t);
}

function dateHtml(iso: string, esc: (s: string) => string): string | undefined {
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso) return undefined;
  const label = date.toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  return `<time class="codoc-date" datetime="${esc(iso)}">${esc(label)}</time>`;
}

const emojiHtml = (name: string): string => `<span class="codoc-emoji codoc-emoji-${name}" title=":${name}:">${atlassianEmojiGlyph(name) ?? `:${name}:`}</span>`;

/** `- [ ] x` / `- [x] x` → case à cocher (désactivée). */
function markTask(state: StateCore, i: number): void {
  const inline = state.tokens[i];
  const first = inline.children?.[0];
  if (state.tokens[i - 1]?.type !== "paragraph_open" || state.tokens[i - 2]?.type !== "list_item_open" || first?.type !== "text") return;
  const m = first.content.match(TASK_PREFIX);
  if (!m) return;
  first.content = first.content.slice(m[0].length);
  const box = new state.Token("html_inline", "", 0);
  box.content = `<input type="checkbox" class="codoc-task" disabled${m[1] === " " ? "" : " checked"}> `;
  inline.children!.unshift(box);
  state.tokens[i - 2].attrJoin("class", "codoc-task-item");
}
