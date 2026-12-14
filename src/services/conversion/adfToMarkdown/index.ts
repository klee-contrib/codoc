// ADF (Atlassian Document Format, JSON de Jira Cloud : description, commentaires) → Markdown codoc.
// Même syntaxe que le pull Confluence : panneaux `> [info]`, `> [expand Titre]`, mentions `[@Nom](user:<id>)`,
// statuts `<span data-confluence-status>`, tâches `- [x]`. Conversion synchrone et pure : ce qui demande du
// réseau (pièces jointes, tickets liés) est résolu avant, puis fourni par le contexte.

import type { AdfNode } from "../../../clients/jira/jira-types.js";
import { JIRA_KEY_PATTERN } from "../shared/jira.js";
import { PANEL_MARKERS } from "../shared/macro-types.js";

/** Attributs d'un nœud `media` / `mediaInline` ADF. */
export interface AdfMediaAttrs {
  /** Id Media Services (UUID), différent de l'id de pièce jointe Jira. */
  id?: string;
  /** `file` (pièce jointe), `external` (URL), `link`. */
  type?: string;
  /** Nom du fichier le plus souvent : sert à retrouver la pièce jointe correspondante. */
  alt?: string;
  url?: string;
  collection?: string;
}

export interface AdfToMarkdownContext {
  /** URL de l'instance Jira : un lien `<baseUrl>/browse/CLÉ` est reconnu comme lien de ticket. */
  jiraBaseUrl?: string;
  /** Cible d'un lien de ticket (ex. `../DEP/DEP-920.md`) ; `undefined` → URL Jira d'origine conservée. */
  issueHref?: (key: string) => string | undefined;
  /** Cible d'un média (chemin local de la pièce jointe, URL) ; `undefined` → seul son nom est écrit. */
  mediaHref?: (attrs: AdfMediaAttrs) => string | undefined;
  /** Niveaux ajoutés aux titres (plafonnés à 6) : contenu inséré sous des titres du document hôte. */
  headingOffset?: number;
  /** Mentions en texte simple (`@Nom`), sans l'id du compte : `[@Nom](user:<id>)` sinon. */
  plainMentions?: boolean;
  /** Blocs de code tronqués au-delà de `maxLines` lignes, avec un lien vers la version complète (`url`). */
  truncateCode?: { maxLines: number; url: string };
}

/** Correspondance des panneaux ADF vers les marqueurs codoc ; `custom` et inconnus → `info`. */
const PANEL_MARKER: Record<string, string> = { info: "info", note: "note", warning: "warning", success: "success", error: "error", tip: "success" };

/** Couleurs des statuts ADF → couleurs de la macro `status` codoc. */
const STATUS_COLOUR: Record<string, string> = { neutral: "Grey", purple: "Purple", blue: "Blue", red: "Red", yellow: "Yellow", green: "Green" };

const LIST_TYPES = new Set(["bulletList", "orderedList", "taskList", "decisionList"]);

const ISSUE_KEY_IN_URL_RE = new RegExp(`/browse/(${JIRA_KEY_PATTERN})(?:[?#].*)?$`);

/**
 * Document ADF → Markdown (sans saut de ligne final). `null`/vide → `""`.
 * Ex. `adfToMarkdown({type: "doc", content: [{type: "paragraph", content: [{type: "text", text: "Bonjour", marks: [{type: "strong"}]}]}]})` → `"**Bonjour**"`
 */
export function adfToMarkdown(doc: AdfNode | null | undefined, ctx: AdfToMarkdownContext = {}): string {
  if (!doc) return "";
  const nodes = doc.type === "doc" ? (doc.content ?? []) : [doc];
  return new AdfRenderer(ctx).blocks(nodes).replace(/\n{3,}/g, "\n\n").trim();
}

class AdfRenderer {
  constructor(private readonly ctx: AdfToMarkdownContext) {}

  /** Ex. log de 200 lignes, `maxLines: 30` → 30 premières lignes, puis `*… 170 lignes de plus : [voir dans Jira](url)*` */
  private codeBlock(code: string, language: unknown): string {
    const max = this.ctx.truncateCode?.maxLines;
    const lines = code.split("\n");
    if (!max || lines.length <= max) return codeFence(code, language);
    const more = lines.length - max;
    const url = linkDestination(this.ctx.truncateCode?.url ?? "");
    return `${codeFence(lines.slice(0, max).join("\n"), language)}\n\n*… ${more} ligne(s) de plus : [voir dans Jira](${url})*`;
  }

  // ---- Blocs ---------------------------------------------------------------------------------------------

  /** Blocs séparés par une ligne vide ; une liste qui suit un paragraphe s'y colle (liste compacte dans un item). */
  blocks(nodes: readonly AdfNode[], compact = false): string {
    let out = "";
    for (const node of nodes) {
      const md = this.block(node);
      if (!md) continue;
      if (out) out += compact && LIST_TYPES.has(node.type) ? "\n" : "\n\n";
      out += md;
    }
    return out;
  }

  private block(node: AdfNode): string {
    const content = node.content ?? [];
    switch (node.type) {
      case "paragraph":
        return escapeLineStarts(this.inline(content));
      case "heading": {
        const text = this.inline(content);
        return text ? `${"#".repeat(clamp((Number(node.attrs?.level) || 1) + (this.ctx.headingOffset ?? 0), 1, 6))} ${text}` : "";
      }
      case "bulletList":
        return content.map((item) => this.listItem(item, "- ")).join("\n");
      case "orderedList": {
        const start = Number(node.attrs?.order) || 1;
        return content.map((item, i) => this.listItem(item, `${start + i}. `)).join("\n");
      }
      case "taskList":
        return content.map((item) => this.taskItem(item)).join("\n");
      case "decisionList":
        return content.map((item) => prefixLines(`✔ ${this.inline(item.content ?? [])}`, "- ", "  ")).join("\n");
      case "codeBlock":
        return this.codeBlock(textOf(node), node.attrs?.language);
      case "blockquote":
        return prefixLines(this.blocks(content), "> ", "> ");
      case "rule":
        return "---";
      case "panel": {
        const marker = PANEL_MARKER[node.attrs?.panelType] ?? "info";
        return quoteBlock(PANEL_MARKERS.includes(marker) ? marker : "info", this.blocks(content));
      }
      case "expand":
      case "nestedExpand":
        return quoteBlock(`expand ${oneLine(node.attrs?.title ?? "") || "Détails"}`, this.blocks(content));
      case "table":
        return this.table(node);
      case "mediaSingle":
        return content.map((m) => this.media(m.attrs ?? {}, true)).filter(Boolean).join("\n");
      case "mediaGroup":
        return content.map((m) => this.media(m.attrs ?? {}, false)).filter(Boolean).join("\n\n");
      case "media":
        return this.media(node.attrs ?? {}, true);
      case "blockCard":
      case "embedCard":
        return this.card(node.attrs?.url);
      case "extension":
        return ""; // macro tierce sans contenu exploitable
      case "bodiedExtension":
      case "layoutSection":
      case "layoutColumn":
        return this.blocks(content);
      default:
        // Nœud inconnu : son contenu, en bloc ou en ligne selon ce qu'il contient.
        if (node.text !== undefined || content.every((c) => !c.content || c.type === "text")) {
          return escapeLineStarts(this.inline(node.text !== undefined ? [node] : content));
        }
        return this.blocks(content);
    }
  }

  private listItem(item: AdfNode, marker: string): string {
    const body = this.blocks(item.content ?? [], true) || "";
    return prefixLines(body, marker, " ".repeat(marker.length));
  }

  private taskItem(item: AdfNode): string {
    // Une taskList peut en contenir une autre (sous-tâches imbriquées).
    if (item.type === "taskList") return prefixLines(this.block(item), "  ", "  ");
    const box = item.attrs?.state === "DONE" ? "[x]" : "[ ]";
    return prefixLines(this.inline(item.content ?? []), `- ${box} `, "      ");
  }

  /** Tableau GFM si chaque cellule tient sur une ligne sans fusion ; sinon tableau HTML (Markdown dans les cellules). */
  private table(node: AdfNode): string {
    const rows = (node.content ?? []).filter((r) => r.type === "tableRow");
    if (!rows.length) return "";
    const simple = rows.every((r) =>
      (r.content ?? []).every(
        (c) =>
          (c.attrs?.colspan ?? 1) === 1 &&
          (c.attrs?.rowspan ?? 1) === 1 &&
          (c.content ?? []).length <= 1 &&
          (c.content ?? []).every((p) => p.type === "paragraph"),
      ),
    );
    return simple ? this.gfmTable(rows) : this.htmlTable(rows);
  }

  private gfmTable(rows: AdfNode[]): string {
    const cells = rows.map((r) => (r.content ?? []).map((c) => this.inline(c.content?.[0]?.content ?? [], true)));
    const width = Math.max(...cells.map((r) => r.length));
    const line = (r: string[]) => `| ${Array.from({ length: width }, (_, i) => r[i] ?? "").join(" | ")} |`;
    const separator = `| ${Array.from({ length: width }, () => "---").join(" | ")} |`;
    return [line(cells[0]), separator, ...cells.slice(1).map(line)].join("\n");
  }

  private htmlTable(rows: AdfNode[]): string {
    const out = ["<table>"];
    for (const row of rows) {
      out.push("<tr>");
      for (const cell of row.content ?? []) {
        const tag = cell.type === "tableHeader" ? "th" : "td";
        const span = ["colspan", "rowspan"]
          .filter((a) => Number(cell.attrs?.[a]) > 1)
          .map((a) => ` ${a}="${Number(cell.attrs?.[a])}"`)
          .join("");
        const body = this.blocks(cell.content ?? []);
        out.push(body ? `<${tag}${span}>\n\n${body}\n\n</${tag}>` : `<${tag}${span}></${tag}>`);
      }
      out.push("</tr>");
    }
    out.push("</table>");
    return out.join("\n");
  }

  private media(attrs: AdfMediaAttrs, image: boolean): string {
    const href = attrs.type === "external" ? attrs.url : this.ctx.mediaHref?.(attrs);
    const label = escapeText(attrs.alt || fileNameOf(href) || "pièce jointe");
    if (!href) return `📎 ${label}`;
    return `${image ? "!" : ""}[${label}](${linkDestination(href)})`;
  }

  private card(url: string | undefined): string {
    if (!url) return "";
    return this.link(escapeText(this.issueKeyOf(url) ?? url), url);
  }

  // ---- En ligne ------------------------------------------------------------------------------------------

  /** Suite de nœuds en ligne. `inTable` : `|` échappé, sauts de ligne en `<br>`. */
  inline(nodes: readonly AdfNode[], inTable = false): string {
    let out = "";
    for (const group of groupByMarks(nodes)) {
      if (group.length > 1 || group[0].type === "text") out += this.text(group, inTable);
      else out += this.inlineNode(group[0], inTable);
    }
    return out;
  }

  /** Textes consécutifs de mêmes marques, rendus d'un bloc (évite `**a****b**`). */
  private text(nodes: AdfNode[], inTable: boolean): string {
    const raw = nodes.map((n) => n.text ?? "").join("");
    if (!raw) return "";
    const marks = nodes[0].marks ?? [];
    const has = (t: string) => marks.find((m) => m.type === t);

    let body = has("code") ? inlineCode(raw) : escapeText(raw);
    if (inTable) body = body.replace(/\|/g, "\\|");

    // Les espaces de bord sortent des délimiteurs : `** a **` ne serait pas du gras.
    const [, lead, core, trail] = body.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
    if (!core) return body;
    let md = core;
    if (!has("code")) {
      if (has("strong")) md = `**${md}**`;
      if (has("em")) md = `*${md}*`;
      if (has("strike")) md = `~~${md}~~`;
      if (has("underline")) md = `<u>${md}</u>`;
      const sub = has("subsup")?.attrs?.type;
      if (sub === "sub" || sub === "sup") md = `<${sub}>${md}</${sub}>`;
    }
    const link = has("link")?.attrs?.href;
    if (link) md = this.link(md, String(link));
    return lead + md + trail;
  }

  private inlineNode(node: AdfNode, inTable: boolean): string {
    const attrs = node.attrs ?? {};
    switch (node.type) {
      case "hardBreak":
        return inTable ? "<br>" : "\\\n";
      case "mention": {
        const name = String(attrs.text ?? "").replace(/^@/, "") || "utilisateur";
        return attrs.id && !this.ctx.plainMentions ? `[@${escapeText(name)}](user:${attrs.id})` : `@${escapeText(name)}`;
      }
      case "emoji":
        return attrs.text || attrs.shortName || "";
      case "date":
        return isoDate(attrs.timestamp);
      case "status": {
        const colour = STATUS_COLOUR[attrs.color] ?? "Grey";
        const text = escapeHtml(String(attrs.text ?? "").toUpperCase());
        return text ? `<span data-confluence-status="${colour}">${text}</span>` : "";
      }
      case "inlineCard":
        return this.card(attrs.url);
      case "mediaInline":
        return this.media(attrs, false);
      case "placeholder":
        return "";
      default:
        return node.content ? this.inline(node.content, inTable) : escapeText(node.text ?? "");
    }
  }

  /** Lien Markdown ; un lien vers un ticket Jira pointe vers son .md quand le contexte le connaît. */
  private link(label: string, href: string): string {
    const key = this.issueKeyOf(href);
    const target = (key && this.ctx.issueHref?.(key)) || href;
    return `[${label}](${linkDestination(target)})`;
  }

  /** Clé du ticket visé par une URL `<jiraBaseUrl>/browse/CLÉ`. Ex. `https://x.atlassian.net/browse/DEP-1` → `DEP-1` */
  private issueKeyOf(url: string): string | undefined {
    const base = this.ctx.jiraBaseUrl?.replace(/\/+$/, "");
    if (!base || !url.startsWith(`${base}/`)) return undefined;
    return url.slice(base.length).match(ISSUE_KEY_IN_URL_RE)?.[1];
  }
}

// ---- Utilitaires ---------------------------------------------------------------------------------------------

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

/** Préfixe la première ligne par `first`, les suivantes (non vides) par `rest`. */
function prefixLines(text: string, first: string, rest: string): string {
  const pad = rest.trimEnd();
  return text
    .split("\n")
    .map((l, i) => (i === 0 ? first + l : l ? rest + l : pad))
    .join("\n");
}

/** Panneau ou repli codoc : `> [marqueur]` puis le contenu en citation. */
function quoteBlock(header: string, body: string): string {
  return body ? `> [${header}]\n${prefixLines(body, "> ", "> ")}` : `> [${header}]`;
}

function oneLine(s: string): string {
  return String(s).replace(/\s+/g, " ").trim();
}

function textOf(node: AdfNode): string {
  return node.text ?? (node.content ?? []).map(textOf).join("");
}

/** Bloc de code délimité par plus de backticks qu'il n'en contient. */
function codeFence(code: string, language: unknown): string {
  const longest = Math.max(0, ...[...code.matchAll(/`+/g)].map((m) => m[0].length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  const lang = typeof language === "string" ? language.trim() : "";
  return `${fence}${lang}\n${code.replace(/\n$/, "")}\n${fence}`;
}

/** Code en ligne, délimiteur ajusté si le code contient des backticks. Ex. `` a`b `` → ``` `` a`b `` ``` */
function inlineCode(code: string): string {
  const longest = Math.max(0, ...[...code.matchAll(/`+/g)].map((m) => m[0].length));
  const ticks = "`".repeat(longest + 1);
  const pad = longest > 0 || /^\s|\s$/.test(code) ? " " : "";
  return `${ticks}${pad}${code}${pad}${ticks}`;
}

/**
 * Échappe la ponctuation Markdown d'un texte brut. `_` n'est échappé qu'en bord de mot (`snake_case` reste lisible).
 * Ex. `escapeText("*a* [b] _c_ d_e")` → `"\\*a\\* \\[b\\] \\_c\\_ d_e"`
 */
export function escapeText(text: string): string {
  return text
    .replace(/[\\`*[\]<>]/g, "\\$&")
    .replace(/(^|[^\p{L}\p{N}])_|_(?=[^\p{L}\p{N}]|$)/gu, (m) => m.replace("_", "\\_"));
}

/** Échappe en début de ligne ce qui ouvrirait un titre, une citation, une liste ou un trait. */
function escapeLineStarts(md: string): string {
  return md.replace(/^([ \t]*)(#{1,6}(?=\s|$)|>|[+-](?=\s|$)|=+(?=\s*$)|\d+(?=[.)](?:\s|$)))/gm, (_, sp: string, m: string) =>
    /^\d/.test(m) ? `${sp}${m}\\` : `${sp}\\${m}`,
  );
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Destination de lien : entre chevrons si elle contient espace ou parenthèse. */
function linkDestination(href: string): string {
  return /[\s()<>]/.test(href) ? `<${href.replace(/[<>]/g, encodeURIComponent)}>` : href;
}

function fileNameOf(href: string | undefined): string | undefined {
  return href?.split(/[?#]/)[0].split("/").pop() || undefined;
}

/** Horodatage ADF (ms, en chaîne) → `AAAA-MM-JJ` (UTC). Ex. `"1733529600000"` → `"2024-12-07"` */
function isoDate(timestamp: unknown): string {
  const ms = Number(timestamp);
  return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : "";
}

/** Regroupe les nœuds `text` consécutifs de marques identiques ; tout autre nœud forme son propre groupe. */
function groupByMarks(nodes: readonly AdfNode[]): AdfNode[][] {
  const groups: AdfNode[][] = [];
  let lastKey: string | undefined;
  for (const node of nodes) {
    const key = node.type === "text" ? JSON.stringify(node.marks ?? []) : undefined;
    if (key !== undefined && key === lastKey) groups[groups.length - 1].push(node);
    else groups.push([node]);
    lastKey = key;
  }
  return groups;
}
