// Extension Forge « Open API (Swagger) Integration for Confluence » ↔ bloc ```openapi du Markdown.
// Stockée en `<ac:adf-extension>` (pas de macro `ac:structured-macro`) : la définition OpenAPI est dans le paramètre
// `open-api-content` de `guest-params`, les réglages d'affichage dans les autres paramètres de `guest-params`.
// Seuls les réglages différents de la valeur par défaut sont écrits, en `clé=valeur` après le langage :
// ```` ```openapi doc-expansion=list {wide} ````.

import { createHash } from "node:crypto";

import { BlockWidth } from "./block-width.js";
import { findElementEnd } from "./read-storage-format.js";
import { decodeHtmlEntities, escapeXml } from "./xml-escaping.js";
import { formatOpenapiOptions } from "./openapi-options.js";

export { formatOpenapiOptions, isOpenapiLanguage, OPENAPI_LANGUAGE, parseOpenapiOptions } from "./openapi-options.js";

/** Clé de l'app Forge (`<app id>/<environnement>/static/<module>`) posée par l'éditeur Confluence. */
export const DEFAULT_SWAGGER_EXTENSION_KEY =
  "077ff6f8-652a-400c-a8c4-6b5505aec1cf/8b3e38d7-96f2-4f5e-b92d-331a8d5cc178/static/swagger-integration";
const SWAGGER_TITLE = "Open API (Swagger) Integration for Confluence";
const SWAGGER_KEY_RE = /^[\w-]+\/[\w-]+\/static\/swagger-integration$/;

type ParamType = "string" | "boolean" | "integer";

/** Paramètres `guest-params` de l'extension, dans l'ordre où Confluence les écrit, avec leur valeur par défaut. */
const GUEST_PARAMS: ReadonlyArray<{ key: string; type: ParamType; default: string }> = [
  { key: "max-displayed-tags", type: "string", default: "" },
  { key: "display-operation-id", type: "boolean", default: "false" },
  { key: "validator-url", type: "string", default: "https://online.swagger.io/validator" },
  { key: "tags-sorter", type: "string", default: "default" },
  { key: "default-model-expand-depth", type: "integer", default: "2" },
  { key: "password", type: "string", default: "" },
  { key: "doc-expansion", type: "string", default: "none" },
  { key: "default-model-rendering", type: "string", default: "example" },
  { key: "operations-sorter", type: "string", default: "default" },
  { key: "open-api-content", type: "string", default: "" },
  { key: "token", type: "string", default: "" },
  { key: "proxy", type: "boolean", default: "false" },
  { key: "filter", type: "string", default: "" },
  { key: "default-models-expand-depth", type: "integer", default: "2" },
  { key: "url", type: "string", default: "" },
  { key: "source-type", type: "string", default: "definition" },
  { key: "supported-submit-methods", type: "string", default: "get, post, put, delete, head, options, patch, trace" },
  { key: "show-common-extensions", type: "boolean", default: "false" },
  { key: "hide-url", type: "boolean", default: "false" },
  { key: "user-name", type: "string", default: "" },
  { key: "show-extensions", type: "boolean", default: "false" },
  { key: "display-request-duration", type: "boolean", default: "false" },
];
const GUEST_PARAM_KEYS = new Set(GUEST_PARAMS.map((p) => p.key));

/** Identifiants d'accès à une définition distante : jamais écrits dans le .md (l'extension reste alors préservée). */
const SECRET_PARAMS = new Set(["password", "token", "user-name"]);

/** Réglage portant la clé de l'app Forge, écrit seulement si elle diffère de {@link DEFAULT_SWAGGER_EXTENSION_KEY}. */
const EXTENSION_KEY_OPTION = "extension-key";

export interface OpenapiBlock {
  /** Définition OpenAPI (YAML ou JSON), texte brut. */
  content: string;
  /** Réglages différents de la valeur par défaut (clés `guest-params`, plus `extension-key`). */
  options: Record<string, string>;
  width?: BlockWidth;
}

const ATTR_RE = (key: string) => new RegExp(`<ac:adf-attribute key="${key}">([^<]*)</ac:adf-attribute>`);

/**
 * Extension swagger → bloc ; `undefined` si ce n'est pas l'extension swagger ou qu'elle porte un réglage inconnu
 * ou un identifiant (l'extension reste alors préservée telle quelle).
 * Ex. `parseSwaggerExtension('<ac:adf-extension><ac:adf-node type="extension">…open-api-content">openapi: 3.0.3…')`
 * → `{content: "openapi: 3.0.3…", options: {}}`
 */
export function parseSwaggerExtension(xml: string): OpenapiBlock | undefined {
  const fallbackAt = xml.indexOf("<ac:adf-fallback>");
  const node = fallbackAt >= 0 ? xml.slice(0, fallbackAt) : xml;
  if (!/^<ac:adf-extension>\s*<ac:adf-node type="extension">/.test(node)) return undefined;
  const extensionKey = node.match(ATTR_RE("extension-key"))?.[1]?.trim() ?? "";
  if (!SWAGGER_KEY_RE.test(extensionKey)) return undefined;

  const open = node.indexOf('<ac:adf-parameter key="guest-params">');
  if (open < 0) return undefined;
  const end = findElementEnd(node, open, "ac:adf-parameter");
  const inner = node.slice(open + '<ac:adf-parameter key="guest-params">'.length, end).replace(/<\/ac:adf-parameter>$/, "");

  const values = new Map<string, string>();
  const LEAF_RE = /<ac:adf-parameter key="([^"]+)"(?:\s+type="[^"]*")?\s*(?:\/>|>([^<]*)<\/ac:adf-parameter>)/g;
  let rest = inner;
  for (const m of inner.matchAll(LEAF_RE)) {
    values.set(m[1], decodeHtmlEntities(m[2] ?? ""));
    rest = rest.replace(m[0], "");
  }
  // Paramètre imbriqué ou inconnu, identifiants renseignés : non convertible.
  if (rest.trim()) return undefined;
  if ([...values.keys()].some((k) => !GUEST_PARAM_KEYS.has(k))) return undefined;
  if ([...SECRET_PARAMS].some((k) => values.get(k))) return undefined;

  const options: Record<string, string> = {};
  if (extensionKey !== DEFAULT_SWAGGER_EXTENSION_KEY) options[EXTENSION_KEY_OPTION] = extensionKey;
  for (const p of GUEST_PARAMS) {
    if (p.key === "open-api-content") continue;
    const value = values.get(p.key) ?? p.default;
    if (value !== p.default) options[p.key] = value;
  }

  // Largeur : attribut `layout` du nœud (le paramètre `layout` vaut toujours `extension`).
  const layout = node.match(ATTR_RE("layout"))?.[1];
  return {
    content: (values.get("open-api-content") ?? "").replace(/\r\n?/g, "\n"),
    options,
    width: layout && layout !== "default" ? { mode: layout } : undefined,
  };
}

/**
 * Texte de paramètre échappé, blancs de fin de ligne et lignes vides successives en entités : le nettoyage final du
 * publish (cf. markdownToConfluence `cleanup`) les retirerait, or ils comptent dans un bloc YAML.
 * Ex. `escapeText("a: |\n  x  \n\n\nb")` → `"a: |\n  x &#32;\n&#10;\n\nb"`
 */
function escapeText(value: string): string {
  return escapeXml(value)
    .replace(/[ \t](?=\r?\n|$)/g, (c) => (c === " " ? "&#32;" : "&#9;"))
    .replace(/\n(?=\n\n)/g, "&#10;");
}

/** Identifiant ADF stable (dérivé du contenu) : republier la même page ne change pas le XML. */
function stableLocalId(seed: string): string {
  const h = createHash("sha1").update(seed).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

/**
 * Bloc ```openapi → extension swagger (nœud + repli identique, comme les écrit Confluence).
 * Ex. `swaggerExtensionXml({content: "openapi: 3.0.3", options: {}})` → `<ac:adf-extension><ac:adf-node type="extension">…`
 */
export function swaggerExtensionXml(block: OpenapiBlock): string {
  const { [EXTENSION_KEY_OPTION]: key = DEFAULT_SWAGGER_EXTENSION_KEY, ...guest } = block.options;
  const param = (k: string, type: ParamType, value: string) => {
    const typeAttr = type === "string" ? "" : ` type="${type}"`;
    return value === "" ? `<ac:adf-parameter key="${k}"${typeAttr} />` : `<ac:adf-parameter key="${k}"${typeAttr}>${escapeText(value)}</ac:adf-parameter>`;
  };
  const guestParams = GUEST_PARAMS.map((p) =>
    param(p.key, p.type, p.key === "open-api-content" ? block.content : (guest[p.key] ?? p.default)),
  ).join("\n");
  const localId = stableLocalId(`${key}\n${formatOpenapiOptions(block.options)}\n${block.content}`);
  const node = [
    `<ac:adf-node type="extension">`,
    `<ac:adf-attribute key="extension-key">${escapeXml(key)}</ac:adf-attribute>`,
    `<ac:adf-attribute key="extension-type">com.atlassian.ecosystem</ac:adf-attribute>`,
    `<ac:adf-attribute key="parameters">`,
    `<ac:adf-parameter key="layout">extension</ac:adf-parameter>`,
    `<ac:adf-parameter key="guest-params">\n${guestParams}\n</ac:adf-parameter>`,
    `<ac:adf-parameter key="forge-environment">PRODUCTION</ac:adf-parameter>`,
    `<ac:adf-parameter key="local-id">${localId}</ac:adf-parameter>`,
    `<ac:adf-parameter key="extension-id">ari:cloud:ecosystem::extension/${escapeXml(key)}</ac:adf-parameter>`,
    `<ac:adf-parameter key="extension-title">${SWAGGER_TITLE}</ac:adf-parameter>`,
    `</ac:adf-attribute>`,
    `<ac:adf-attribute key="text">${SWAGGER_TITLE}</ac:adf-attribute>`,
    `<ac:adf-attribute key="layout">${block.width?.mode ?? "default"}</ac:adf-attribute>`,
    `<ac:adf-attribute key="local-id">${localId}</ac:adf-attribute>`,
    `</ac:adf-node>`,
  ].join("\n");
  return `<ac:adf-extension>\n${node}\n<ac:adf-fallback>\n${node}\n</ac:adf-fallback>\n</ac:adf-extension>`;
}

// Définition YAML aplatie sur une ligne (`openapi: 3.0.3 info: title: …`) : écrite par un pull codoc < 0.5.0, qui
// encodait les macros préservées après réduction des blancs par turndown. YAML invalide, irrécupérable hors ligne.
const FLATTENED_OPENAPI_RE = /^\s*(?:openapi|swagger)\s*:\s*["']?[\d.]+["']?\s+[\w$-]+\s*:/;

/** Définition aplatie (JSON sur une ligne exclu : il reste valide). Ex. `isFlattenedOpenapi("openapi: 3.0.3 info: title: A")` → true */
export function isFlattenedOpenapi(content: string): boolean {
  return !content.includes("\n") && FLATTENED_OPENAPI_RE.test(content);
}

/** Le XML contient une extension swagger dont la définition `open-api-content` a été aplatie. */
export function hasFlattenedSwagger(xml: string): boolean {
  if (!xml.includes("static/swagger-integration")) return false;
  return [...xml.matchAll(/<ac:adf-parameter key="open-api-content">([^<]*)<\/ac:adf-parameter>/g)].some((m) =>
    isFlattenedOpenapi(decodeHtmlEntities(m[1])),
  );
}

/** Plages [début, fin[ des extensions swagger convertibles d'un Storage Format, avec leur bloc. */
export function swaggerExtensionSpans(xml: string): Array<{ start: number; end: number; block: OpenapiBlock }> {
  const spans: Array<{ start: number; end: number; block: OpenapiBlock }> = [];
  for (const m of xml.matchAll(/<ac:adf-extension>\s*<ac:adf-node type="extension">/g)) {
    const end = findElementEnd(xml, m.index, "ac:adf-extension");
    const block = parseSwaggerExtension(xml.slice(m.index, end));
    if (block) spans.push({ start: m.index, end, block });
  }
  return spans;
}

/** Remplace chaque extension swagger convertible par `render(bloc)`. */
export function replaceSwaggerExtensions(xml: string, render: (block: OpenapiBlock) => string): string {
  let out = "";
  let pos = 0;
  for (const { start, end, block } of swaggerExtensionSpans(xml)) {
    out += xml.slice(pos, start) + render(block);
    pos = end;
  }
  return out + xml.slice(pos);
}
