// Schéma JSON de codoc.yaml, tiré de CODOC_CONFIG_SCHEMA : servi par le plugin IntelliJ (complétion, documentation
// au survol / Ctrl+Q, validation du YAML). Généré par scripts/generate-schema.ts.
import { CODOC_CONFIG_SCHEMA, ConfigField } from "../../../src/config/codoc-config-schema.js";
import { fieldDoc } from "./config-assist.js";
import { Segment } from "./yaml-outline.js";

type JsonSchema = Record<string, unknown>;

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Markdown restreint de fieldDoc (gras, italique, code, blocs de code, listes) → HTML de la doc IntelliJ. */
export function markdownToHtml(md: string): string {
  const inline = (s: string) =>
    escapeHtml(s)
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
      .replace(/\*([^*]+)\*/g, "<i>$1</i>");
  return md
    .split(/\n{2,}/) // les exemples (blocs de code) n'ont pas de ligne vide
    .map((block) => {
      const code = block.match(/^```\w*\n([\s\S]*?)\n```$/);
      if (code) return `<pre>${escapeHtml(code[1])}</pre>`;
      if (block.startsWith("- ")) return `<ul>${block.split("\n").map((l) => `<li>${inline(l.replace(/^- /, ""))}</li>`).join("")}</ul>`;
      return `<p>${inline(block)}</p>`;
    })
    .join("");
}

/** Markdown → texte brut (repli `description`). */
const plain = (md: string) => md.replace(/```\w*\n?/g, "").replace(/[`*]/g, "");

function scalar(field: ConfigField): JsonSchema {
  switch (field.type) {
    case "boolean":
      return { type: "boolean" };
    case "number":
      return { type: "number" };
    case "id":
      return { type: ["string", "integer"] };
    case "url":
      return { type: "string", pattern: "^https?://" };
    case "stringList":
      return { anyOf: [{ type: "string" }, { type: "array", items: { type: "string" } }] };
    default:
      return field.enum && field.strictEnum ? { type: "string", enum: field.enum.map((e) => e.value) } : { type: "string" };
  }
}

function toSchema(field: ConfigField, path: Segment[]): JsonSchema {
  const md = path.length ? fieldDoc(path, field) : field.doc;
  const out: JsonSchema = { description: plain(field.doc), "x-intellij-html-description": markdownToHtml(md) };
  if (field.type) return { ...out, ...scalar(field) };
  if (field.items) return { ...out, type: "array", items: toSchema(field.items, [...path, 0]) };
  out.type = "object";
  if (field.values) {
    out.additionalProperties = toSchema(field.values, [...path, field.valuesKey ?? "<clé>"]);
    out.minProperties = field.required ? 1 : 0;
    return out;
  }
  const props = Object.entries(field.props ?? {});
  out.properties = Object.fromEntries(props.map(([k, f]) => [k, toSchema(f, [...path, k])]));
  const required = props.filter(([, f]) => f.required).map(([k]) => k);
  if (required.length) out.required = required;
  if (!field.open) out.additionalProperties = false;
  return out;
}

export function codocJsonSchema(): JsonSchema {
  return { $schema: "http://json-schema.org/draft-07/schema#", title: "codoc.yaml", ...toSchema(CODOC_CONFIG_SCHEMA, []) };
}
