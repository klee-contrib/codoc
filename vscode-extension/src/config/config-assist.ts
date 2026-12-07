// Aide à la saisie de codoc.yaml, indépendante de VS Code (testable) : champ à une position, complétions, survol et
// diagnostics. Les champs viennent de CODOC_CONFIG_SCHEMA (src/config/codoc-config-schema.ts).
import yaml from "js-yaml";

import { CODOC_CONFIG_SCHEMA, ConfigField } from "../../../src/config/codoc-config-schema.js";
import { containerAt, OutlineLine, parseOutline, pathKey, Segment } from "./yaml-outline.js";

// ─── Schéma ──────────────────────────────────────────────────────────────────

/** Champ décrit par le schéma pour un chemin (`["docs", 0, "path"]`), sinon `undefined`. */
export function fieldAt(path: Segment[]): ConfigField | undefined {
  let field: ConfigField | undefined = CODOC_CONFIG_SCHEMA;
  for (const seg of path) {
    if (!field) return undefined;
    field = typeof seg === "number" ? field.items : (field.props?.[seg] ?? field.values);
  }
  return field;
}

/** `["docs", 0, "path"]` → `docs[].path` ; `["atlassian", "environments", "prod"]` → `atlassian.environments.<clé>`. */
export function displayPath(path: Segment[]): string {
  let out = "";
  let field: ConfigField | undefined = CODOC_CONFIG_SCHEMA;
  for (const seg of path) {
    if (typeof seg === "number") {
      out += "[]";
      field = field?.items;
      continue;
    }
    const known = field?.props?.[seg];
    out += `${out ? "." : ""}${known || !field?.values ? seg : (field.valuesKey ?? "<clé>")}`;
    field = known ?? field?.values;
  }
  return out;
}

const TYPE_LABELS: Record<string, string> = {
  string: "texte",
  number: "nombre",
  boolean: "booléen",
  id: "identifiant (texte ou nombre)",
  url: "URL",
  stringList: "texte ou liste de textes",
};

function typeLabel(field: ConfigField): string {
  if (field.type) return TYPE_LABELS[field.type];
  if (field.items) return "liste";
  if (field.values) return `dictionnaire (${field.valuesKey ?? "<clé>"} → objet)`;
  return "objet";
}

/** Documentation markdown d'un champ (survol, complétion). */
export function fieldDoc(path: Segment[], field: ConfigField): string {
  const parts = [`**${displayPath(path)}** · ${typeLabel(field)}${field.required ? " · **obligatoire**" : ""}`, field.doc];
  if (field.enum) parts.push(field.enum.map((e) => `- \`${e.value}\` : ${e.doc}`).join("\n"));
  if (field.default) parts.push(`*Absent :* ${field.default}.`);
  if (field.example) parts.push(`*Exemple :*\n\n\`\`\`yaml\n${field.example}\n\`\`\``);
  return parts.join("\n\n");
}

// ─── Contexte du document ────────────────────────────────────────────────────

export interface AssistContext {
  /** Fichiers `.md` du projet, chemins relatifs à codoc.yaml. */
  markdownFiles?: string[];
  /** Vrai si le chemin (relatif à codoc.yaml) existe. */
  exists?: (relPath: string) => boolean;
  /** Génère un codocId. */
  newCodocId?: () => string;
}

/** Clés d'environnement déclarées (lecture tolérante, même si le YAML est invalide). */
function envKeys(outline: OutlineLine[]): string[] {
  return outline
    .filter((l) => l.keyPath?.length === 3 && l.keyPath[0] === "atlassian" && l.keyPath[1] === "environments")
    .map((l) => l.key!);
}

const unquoteValue = (v: string) => (/^(["']).*\1$/.test(v) ? v.slice(1, -1) : v);

// ─── Complétion ──────────────────────────────────────────────────────────────

export interface AssistCompletion {
  label: string;
  kind: "property" | "value" | "file" | "snippet";
  /** Texte inséré, au format snippet VS Code. */
  insert: string;
  /** Nombre de caractères avant le curseur remplacés. */
  replace: number;
  detail?: string;
  doc?: string;
  sort?: string;
}

const escapeSnippet = (s: string) => s.replace(/[$}\\]/g, "\\$&");

/** Complétions à la position (ligne, colonne) de `text`. */
export function completionsAt(text: string, line: number, character: number, ctx: AssistContext = {}): AssistCompletion[] {
  const lineText = text.split(/\r?\n/)[line] ?? "";
  const before = lineText.slice(0, character);
  const outline = parseOutline(text);

  // Position de clé : `  `, `  ma`, `  - `, `  - co`
  const keyPos = before.match(/^(\s*)((?:-[ \t]+)?)([\w$.-]*)$/);
  if (keyPos) {
    const [, indent, dash, word] = keyPos;
    const col = indent.length + dash.length;
    const parent = containerAt(text, line, col, Boolean(dash));
    const items = keyCompletions(parent, outline, word.length, line);
    if (dash && parent.length === 2 && parent[0] === "docs") items.push(...newDocCompletions(outline, word.length, ctx));
    return items;
  }

  // Position de valeur : `clé: va`
  const rec = outline.find((l) => l.line === line);
  if (rec?.keyPath && character >= rec.keyEnd) {
    const typed = before.slice(rec.valueStart).replace(/^["']/, "");
    if (before.length < rec.valueStart && !/:\s*$/.test(before)) return [];
    return valueCompletions(rec.keyPath, outline, typed.length + (/^["']/.test(before.slice(rec.valueStart)) ? 1 : 0), ctx);
  }
  return [];
}

function keyCompletions(parent: Segment[], outline: OutlineLine[], replace: number, line: number): AssistCompletion[] {
  const field = fieldAt(parent);
  if (!field?.props) return [];
  const present = new Set(
    outline.filter((l) => l.line !== line && l.keyPath && pathKey(l.keyPath.slice(0, -1)) === pathKey(parent)).map((l) => l.key),
  );
  return Object.entries(field.props)
    .filter(([key]) => !present.has(key))
    .map(([key, f], i) => {
      const leaf = Boolean(f.type);
      const insert = leaf ? `${key}: ${f.enum && f.strictEnum ? `\${1|${f.enum.map((e) => e.value).join(",")}|}` : "$0"}` : `${key}:${f.snippet ?? "\n  $0"}`;
      return {
        label: key,
        kind: "property" as const,
        insert,
        replace,
        detail: `${typeLabel(f)}${f.required ? " · obligatoire" : ""}`,
        doc: fieldDoc([...parent, key], f),
        sort: `${f.required ? 0 : 1}${String(i).padStart(2, "0")}`,
      };
    });
}

/** Sous `docs:` après `- ` : une entrée complète pour chaque `.md` du projet pas encore déclaré. */
function newDocCompletions(outline: OutlineLine[], replace: number, ctx: AssistContext): AssistCompletion[] {
  const declared = new Set(outline.filter((l) => l.keyPath?.length === 3 && l.keyPath[0] === "docs" && l.key === "path").map((l) => unquoteValue(l.value)));
  return (ctx.markdownFiles ?? [])
    .filter((f) => !declared.has(f))
    .map((file, i) => ({
      label: file,
      kind: "file" as const,
      insert: `codocId: \${1:${ctx.newCodocId?.() ?? "mon-doc"}}\n  path: ${escapeSnippet(file)}\n  maintainedIn: \${2|both,code,confluence|}`,
      replace,
      detail: "Nouvelle entrée docs",
      doc: `Déclare \`${file}\` dans codoc.yaml (codocId généré).`,
      sort: `2${String(i).padStart(4, "0")}`,
    }));
}

function valueCompletions(path: Segment[], outline: OutlineLine[], replace: number, ctx: AssistContext): AssistCompletion[] {
  const field = fieldAt(path);
  if (!field) return [];
  const value = (value: string, doc?: string, kind: AssistCompletion["kind"] = "value"): AssistCompletion => ({ label: value, kind, insert: escapeSnippet(value), replace, doc });
  if (field.enum) return field.enum.map((e) => value(e.value, e.doc));
  if (field.type === "boolean") return [value("true"), value("false")];
  const last = path.at(-1);
  if (last === "env" && path[0] === "docs") return envKeys(outline).map((k) => value(k, `Environnement \`atlassian.environments.${k}\``));
  if (last === "path" && path[0] === "docs") {
    const files = ctx.markdownFiles ?? [];
    const dirs = [...new Set(files.map((f) => f.split("/").slice(0, -1).join("/")).filter(Boolean))];
    return [...files.map((f) => value(f, undefined, "file")), ...dirs.map((d) => value(`${d}/**`, "Tous les `.md` du dossier (une page par fichier).", "file"))];
  }
  return [];
}

// ─── Survol ──────────────────────────────────────────────────────────────────

export interface AssistHover {
  markdown: string;
  start: number;
  end: number;
}

export function hoverAt(text: string, line: number, character: number): AssistHover | undefined {
  const outline = parseOutline(text);
  const rec = outline.find((l) => l.line === line);
  if (!rec?.keyPath) return undefined;
  const field = fieldAt(rec.keyPath);
  if (character >= rec.keyStart && character <= rec.keyEnd) {
    if (!field) return { markdown: `**${rec.key}** : champ inconnu de codoc (ignoré).`, start: rec.keyStart, end: rec.keyEnd };
    return { markdown: fieldDoc(rec.keyPath, field), start: rec.keyStart, end: rec.keyEnd };
  }
  const valueEnd = rec.valueStart + rec.value.length;
  if (!rec.value || character < rec.valueStart || character > valueEnd) return undefined;
  const v = unquoteValue(rec.value);
  const option = field?.enum?.find((e) => e.value === v);
  if (option) return { markdown: `\`${v}\` : ${option.doc}`, start: rec.valueStart, end: valueEnd };
  if (rec.key === "env" && rec.keyPath[0] === "docs") {
    const env = outline.filter((l) => l.keyPath?.length === 4 && l.keyPath[1] === "environments" && l.keyPath[2] === v);
    const lines = env.map((l) => `- ${l.key} : \`${l.value}\``).join("\n");
    return { markdown: env.length ? `Environnement **${v}**\n\n${lines}` : `Environnement **${v}** non déclaré.`, start: rec.valueStart, end: valueEnd };
  }
  return undefined;
}

// ─── Diagnostics ─────────────────────────────────────────────────────────────

export interface AssistDiagnostic {
  line: number;
  start: number;
  end: number;
  severity: "error" | "warning";
  message: string;
}

/** Erreurs de syntaxe YAML, de structure (types, champs obligatoires, valeurs) et de cohérence (env, codocId, fichiers). */
export function validate(text: string, ctx: AssistContext = {}): AssistDiagnostic[] {
  let data: unknown;
  try {
    data = yaml.load(text);
  } catch (e) {
    const mark = (e as { mark?: { line: number; column: number } }).mark;
    const reason = (e as { reason?: string }).reason ?? String(e);
    const line = mark?.line ?? 0;
    const len = text.split(/\r?\n/)[line]?.length ?? 0;
    return [{ line, start: Math.min(mark?.column ?? 0, len), end: Math.max(len, (mark?.column ?? 0) + 1), severity: "error", message: `YAML invalide : ${reason}` }];
  }

  const outline = parseOutline(text);
  const byKey = new Map<string, OutlineLine>();
  const byItem = new Map<string, OutlineLine>();
  for (const l of outline) {
    if (l.keyPath) byKey.set(pathKey(l.keyPath), l);
    if (l.itemPath) byItem.set(pathKey(l.itemPath), l);
  }
  const out: AssistDiagnostic[] = [];
  const firstLine = outline[0]?.line ?? 0;

  /** Position de la clé (ou de l'élément de liste) du chemin ; `value` : la valeur plutôt que la clé. */
  const at = (path: Segment[], severity: AssistDiagnostic["severity"], message: string, value = false) => {
    const key = byKey.get(pathKey(path));
    const item = byItem.get(pathKey(path));
    if (key) {
      const onValue = value && key.value;
      out.push({
        line: key.line,
        start: onValue ? key.valueStart : key.keyStart,
        end: onValue ? key.valueStart + key.value.length : key.keyEnd,
        severity,
        message,
      });
    } else if (item) out.push({ line: item.line, start: item.dashCol!, end: item.dashCol! + 1, severity, message });
    else if (path.length) at(path.slice(0, -1), severity, message);
    else out.push({ line: firstLine, start: 0, end: (text.split(/\r?\n/)[firstLine] ?? "").length || 1, severity, message });
  };

  if (data === undefined || data === null) {
    at([], "error", "codoc.yaml est vide : `atlassian` et `docs` sont obligatoires.");
    return out;
  }
  checkField(data, [], CODOC_CONFIG_SCHEMA, at);
  if (isObject(data)) checkConsistency(data, at, ctx);
  return out;
}

type Report = (path: Segment[], severity: AssistDiagnostic["severity"], message: string, value?: boolean) => void;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function describe(v: unknown): string {
  if (v === null || v === undefined) return "vide";
  if (Array.isArray(v)) return "une liste";
  if (typeof v === "object") return "un objet";
  return `\`${String(v)}\``;
}

function checkField(value: unknown, path: Segment[], field: ConfigField, report: Report): void {
  const name = displayPath(path) || "codoc.yaml";
  if (field.type) {
    const ok = checkScalar(value, field);
    if (ok !== true) report(path, "error", `${name} : ${ok}`, true);
    else if (field.strictEnum && field.enum && !field.enum.some((e) => e.value === String(value).trim().toLowerCase()))
      report(path, "error", `${name} : valeur \`${String(value)}\` inconnue. Attendu : ${field.enum.map((e) => `\`${e.value}\``).join(", ")}.`, true);
    return;
  }
  if (field.items) {
    if (!Array.isArray(value)) return report(path, "error", `${name} : liste attendue (éléments \`- …\`), trouvé ${describe(value)}.`, true);
    if (field.required && value.length === 0) report(path, "error", `${name} : au moins un élément est requis.`);
    value.forEach((v, i) => checkField(v, [...path, i], field.items!, report));
    return;
  }
  if (!isObject(value)) return report(path, "error", `${name} : objet attendu (clés \`clé: valeur\`), trouvé ${describe(value)}.`, true);
  if (field.values) {
    if (field.required && Object.keys(value).length === 0) report(path, "error", `${name} : au moins une entrée est requise.`);
    for (const [k, v] of Object.entries(value)) checkField(v, [...path, k], field.values, report);
    return;
  }
  for (const [k, f] of Object.entries(field.props ?? {})) {
    if (f.required && (value[k] === undefined || value[k] === null || value[k] === "")) {
      if (value[k] === undefined) report(path, "error", `Champ obligatoire manquant : ${displayPath([...path, k])}.`);
      else report([...path, k], "error", `${displayPath([...path, k])} : valeur obligatoire.`);
    } else if (value[k] !== undefined && value[k] !== null) checkField(value[k], [...path, k], f, report);
  }
  if (!field.open) {
    for (const k of Object.keys(value)) {
      if (!field.props?.[k]) report([...path, k], "warning", `Champ inconnu \`${k}\` : ignoré par codoc.${suggest(k, Object.keys(field.props ?? {}))}`);
    }
  }
}

/** `true` si la valeur convient au type, sinon le message d'erreur. */
function checkScalar(value: unknown, field: ConfigField): true | string {
  switch (field.type) {
    case "boolean":
      return typeof value === "boolean" || `\`true\` ou \`false\` attendu, trouvé ${describe(value)}.`;
    case "number":
      return typeof value === "number" || `nombre attendu, trouvé ${describe(value)}.`;
    case "id":
      return typeof value === "string" || typeof value === "number" || `identifiant attendu, trouvé ${describe(value)}.`;
    case "stringList":
      return typeof value === "string" || (Array.isArray(value) && value.every((v) => typeof v === "string" || typeof v === "number")) || `texte ou liste de textes attendu, trouvé ${describe(value)}.`;
    case "url":
      if (typeof value !== "string") return `URL attendue, trouvé ${describe(value)}.`;
      return /^https?:\/\/[^\s/]+/.test(value) || `URL invalide \`${value}\` (attendu : https://…).`;
    default:
      return typeof value === "string" || typeof value === "number" || typeof value === "boolean" || `texte attendu, trouvé ${describe(value)}.`;
  }
}

/** Suggestion de faute de frappe (distance d'édition ≤ 2). */
function suggest(key: string, known: string[]): string {
  const dist = (a: string, b: string) => {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++)
      for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1].toLowerCase() === b[j - 1].toLowerCase() ? 0 : 1));
    return d[a.length][b.length];
  };
  const best = known.map((k) => ({ k, d: dist(key, k) })).sort((x, y) => x.d - y.d)[0];
  return best && best.d <= 2 ? ` Vouliez-vous dire \`${best.k}\` ?` : "";
}

/** Cohérence entre champs : environnements référencés, codocId et chemins uniques, fichiers existants. */
function checkConsistency(data: Record<string, unknown>, report: Report, ctx: AssistContext): void {
  const envs = isObject(data.atlassian) && isObject(data.atlassian.environments) ? Object.keys(data.atlassian.environments) : [];
  const docs = Array.isArray(data.docs) ? data.docs : [];
  const ids = new Map<string, number>();
  const paths = new Map<string, number>();
  docs.forEach((doc, i) => {
    if (!isObject(doc)) return;
    if (typeof doc.env === "string" && envs.length && !envs.includes(doc.env))
      report(["docs", i, "env"], "error", `Environnement \`${doc.env}\` inconnu. Déclarés : ${envs.map((e) => `\`${e}\``).join(", ")}.`, true);
    if (doc.env === undefined && envs.length > 1)
      report(["docs", i], "error", `docs[].env obligatoire : plusieurs environnements déclarés (${envs.map((e) => `\`${e}\``).join(", ")}).`);
    if (doc.codocId !== undefined && doc.codocId !== null) {
      const id = String(doc.codocId);
      if (ids.has(id)) report(["docs", i, "codocId"], "error", `codocId \`${id}\` déjà utilisé (docs[${ids.get(id)}]) : il doit être unique.`, true);
      else ids.set(id, i);
    }
    if (typeof doc.path === "string" && doc.path) {
      if (paths.has(doc.path)) report(["docs", i, "path"], "warning", `Chemin déjà déclaré (docs[${paths.get(doc.path)}]).`, true);
      else paths.set(doc.path, i);
      const base = doc.path.replace(/\/\*\*?$/, "");
      const maintainedIn = typeof doc.maintainedIn === "string" ? doc.maintainedIn.trim().toLowerCase() : "both";
      if (maintainedIn === "code" && ctx.exists && !ctx.exists(base))
        report(["docs", i, "path"], "warning", `Fichier introuvable : \`${base}\` (doc maintenue dans le code).`, true);
    }
  });
}
