// Mise en forme de la sélection : commandes `codoc.format.*`, sous-menu contextuel et ampoule (Ctrl+.).
// Les transformations de texte sont dans selection-format.ts (pures, testées côté codoc).
import * as vscode from "vscode";

import {
  CODOC_COMPONENTS,
  STATUS_COLOURS,
  type CodocComponent,
  escapeSnippetText,
} from "../../src/editor-support/component-catalog.js";
import {
  FORMAT_ACTIONS,
  type FormatGroup,
  type InlineStyleId,
  JIRA_KEY_RE,
  type ListKind,
  TEXT_COLOURS,
  clearFormatting,
  colorize,
  emptyInlineMarkers,
  jiraIssueLink,
  markdownLink,
  markersAround,
  pageLink,
  setHeading,
  statusBadge,
  toConfluenceDate,
  toggleInline,
  toggleList,
} from "../../src/editor-support/selection-format.js";
import { insertComponent } from "./insert.js";

const GROUP_LABELS: Record<FormatGroup, string> = {
  "1_Texte": "Texte",
  "2_Liens": "Liens et éléments",
  "3_Paragraphe": "Paragraphe",
  "4_Blocs": "Blocs",
};

const STATUS_LABELS: Record<string, string> = {
  Green: "Vert", Yellow: "Jaune", Red: "Rouge", Blue: "Bleu", Purple: "Violet", Grey: "Gris",
};

const SPACE_KEY = "codoc.format.pageSpace";
const JIRA_URL_KEY = "codoc.format.jiraBaseUrl";

let memento: vscode.Memento | undefined;

// ---------------------------------------------------------------------------------------------------------------
// Plages visées
// ---------------------------------------------------------------------------------------------------------------

/** La sélection ; vide : le mot sous le curseur, sinon le curseur lui-même. */
const targetRange = (doc: vscode.TextDocument, sel: vscode.Selection): vscode.Range =>
  sel.isEmpty ? (doc.getWordRangeAtPosition(sel.active) ?? sel) : sel;

/** Lignes entières couvertes par la sélection (une fin de sélection en colonne 0 n'inclut pas sa ligne). */
function lineRange(doc: vscode.TextDocument, sel: vscode.Selection): vscode.Range {
  const endLine = sel.end.character === 0 && sel.end.line > sel.start.line ? sel.end.line - 1 : sel.end.line;
  return new vscode.Range(sel.start.line, 0, endLine, doc.lineAt(endLine).text.length);
}

/** Plages de lignes des sélections, fusionnées quand elles se chevauchent (deux curseurs sur une même ligne). */
function lineRanges(editor: vscode.TextEditor): vscode.Range[] {
  const ranges = editor.selections.map((s) => lineRange(editor.document, s)).sort((a, b) => a.start.line - b.start.line);
  const merged: vscode.Range[] = [];
  for (const r of ranges) {
    const last = merged.at(-1);
    if (last && r.start.line <= last.end.line) merged[merged.length - 1] = last.union(r);
    else merged.push(r);
  }
  return merged;
}

/** Remplace le texte de chaque sélection (ou du mot sous le curseur) par `transform(texte)`. */
async function replaceEach(transform: (text: string) => string, ranges?: readonly vscode.Range[]): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) return;
  const doc = editor.document;
  const targets = ranges ?? editor.selections.map((s) => targetRange(doc, s));
  await editor.edit((edit) => {
    for (const range of targets) {
      const text = doc.getText(range);
      const next = transform(text);
      if (next !== text) edit.replace(range, next);
    }
  });
}

/** Applique `transform` aux lignes entières de chaque sélection. */
async function replaceLines(transform: (lines: string[]) => string[]): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) return;
  const eol = editor.document.eol === vscode.EndOfLine.CRLF ? "\r\n" : "\n";
  await replaceEach((text) => transform(text.split(/\r?\n/)).join(eol), lineRanges(editor));
}

const firstSelectedText = (editor: vscode.TextEditor): string =>
  editor.document.getText(targetRange(editor.document, editor.selection)).trim();

// ---------------------------------------------------------------------------------------------------------------
// Transformations
// ---------------------------------------------------------------------------------------------------------------

/** Gras, italique… : retire les marqueurs s'ils entourent déjà la sélection, sinon bascule le style. */
async function toggleInlineStyle(id: InlineStyleId): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) return;
  const doc = editor.document;
  const targets = editor.selections.map((s) => targetRange(doc, s));

  if (targets.every((r) => r.isEmpty)) {
    const [open, close] = emptyInlineMarkers(id);
    await editor.insertSnippet(new vscode.SnippetString(`${escapeSnippetText(open)}$0${escapeSnippetText(close)}`));
    return;
  }

  await editor.edit((edit) => {
    for (const range of targets) {
      if (range.isEmpty) continue;
      const before = doc.lineAt(range.start.line).text.slice(0, range.start.character);
      const after = doc.lineAt(range.end.line).text.slice(range.end.character);
      const around = markersAround(before, after, id);
      if (around) {
        edit.delete(new vscode.Range(range.start.translate(0, -around[0]), range.start));
        edit.delete(new vscode.Range(range.end, range.end.translate(0, around[1])));
        continue;
      }
      const text = doc.getText(range);
      const next = toggleInline(text, id);
      if (next !== text) edit.replace(range, next);
    }
  });
}

async function pickColour(): Promise<void> {
  type Pick = vscode.QuickPickItem & { hex?: string };
  const items: Pick[] = [
    ...TEXT_COLOURS.map((c) => ({ label: c.label, description: c.hex, hex: c.hex })),
    { label: "", kind: vscode.QuickPickItemKind.Separator },
    { label: "Retirer la couleur" },
  ];
  const picked = await vscode.window.showQuickPick(items, { title: "Codoc : couleur du texte", matchOnDescription: true });
  if (picked) await replaceEach((t) => colorize(t, picked.hex));
}

async function pickStatus(): Promise<void> {
  const picked = await vscode.window.showQuickPick(
    STATUS_COLOURS.map((c) => ({ label: STATUS_LABELS[c] ?? c, description: c, colour: c })),
    { title: "Codoc : statut", placeHolder: "Couleur de la pastille (le texte sélectionné devient son libellé)" },
  );
  if (picked) await replaceEach((t) => statusBadge(t, picked.colour));
}

const isUrl = (s: string): boolean => /^(https?:\/\/|mailto:)\S+$/i.test(s);

async function addLink(): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) return;
  const selected = firstSelectedText(editor);
  if (isUrl(selected)) {
    await replaceEach((t) => (isUrl(t.trim()) ? `<${t.trim()}>` : t)); // URL sélectionnée → smart link
    return;
  }
  const clipboard = (await vscode.env.clipboard.readText()).trim();
  const url = await vscode.window.showInputBox({
    title: "Codoc : lien",
    prompt: selected ? `Adresse du lien « ${selected} »` : "Adresse du lien",
    value: isUrl(clipboard) ? clipboard : "https://",
    validateInput: (v) => (v.trim() ? undefined : "Adresse vide"),
  });
  if (url) await replaceEach((t) => markdownLink(t, url.trim()));
}

async function addPageLink(): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor || !memento) return;
  const title = await vscode.window.showInputBox({
    title: "Codoc : lien vers une page Confluence (1/2)",
    prompt: "Titre exact de la page cible",
    value: firstSelectedText(editor),
    validateInput: (v) => (v.trim() ? undefined : "Titre vide"),
  });
  if (!title) return;
  const space = await vscode.window.showInputBox({
    title: "Codoc : lien vers une page Confluence (2/2)",
    prompt: "Clé de l'espace (vide : même espace que la page)",
    value: memento.get<string>(SPACE_KEY, ""),
  });
  if (space === undefined) return;
  await memento.update(SPACE_KEY, space.trim());
  await replaceEach((t) => pageLink(t, title, space));
}

async function addJiraIssue(): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor || !memento) return;
  const selected = firstSelectedText(editor);
  const key = JIRA_KEY_RE.test(selected)
    ? selected
    : await vscode.window.showInputBox({
        title: "Codoc : ticket Jira",
        prompt: "Clé du ticket",
        placeHolder: "PROJ-123",
        validateInput: (v) => (JIRA_KEY_RE.test(v.trim()) ? undefined : "Clé attendue : PROJ-123"),
      });
  if (!key) return;
  const baseUrl = await vscode.window.showInputBox({
    title: "Codoc : ticket Jira",
    prompt: "Adresse du serveur Jira (retenue pour les prochains tickets)",
    value: memento.get<string>(JIRA_URL_KEY, "https://"),
    validateInput: (v) => (/^https?:\/\/[^/\s]+/.test(v.trim()) ? undefined : "Adresse attendue : https://jira.exemple.com"),
  });
  if (!baseUrl) return;
  await memento.update(JIRA_URL_KEY, baseUrl.trim());
  // Chaque sélection qui est une clé garde la sienne ; les autres reçoivent la clé saisie.
  await replaceEach((t) => jiraIssueLink(JIRA_KEY_RE.test(t.trim()) ? t.trim() : key.trim(), baseUrl.trim()));
}

async function toDate(): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) return;
  if (editor.selections.every((s) => s.isEmpty)) {
    const today = new Date();
    const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    await editor.insertSnippet(new vscode.SnippetString(`📅 \${1:${iso}}`));
    return;
  }
  const unknown: string[] = [];
  await replaceEach((t) => {
    const date = toConfluenceDate(t);
    if (!date) unknown.push(t.trim());
    return date ? t.replace(t.trim(), date) : t;
  }, editor.selections);
  if (unknown.length) {
    vscode.window.showWarningMessage(`Codoc : date non reconnue (« ${unknown.join(" », « ")} »). Formats : 15/12/2026, 2026-12-15, 15 décembre 2026.`);
  }
}

async function pickHeading(): Promise<void> {
  const items = [
    ...[1, 2, 3, 4, 5, 6].map((level) => ({ label: `Titre ${level}`, description: "#".repeat(level), level })),
    { label: "Paragraphe", description: "retire le titre", level: 0 },
  ];
  const picked = await vscode.window.showQuickPick(items, { title: "Codoc : titre" });
  if (picked) await replaceLines((lines) => setHeading(lines, picked.level));
}

const component = (id: string): CodocComponent | undefined => CODOC_COMPONENTS.find((c) => c.id === id);

/** Insère un composant bloc autour des lignes sélectionnées (étendues aux lignes entières). */
async function wrapInComponent(c: CodocComponent | undefined): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor || !c) return;
  if (!editor.selection.isEmpty) {
    const range = lineRange(editor.document, editor.selection);
    editor.selection = new vscode.Selection(range.start, range.end);
  }
  await insertComponent(c);
}

async function pickPanel(): Promise<void> {
  const items = CODOC_COMPONENTS.filter((c) => c.category === "Panneaux").map((c) => ({
    label: c.label,
    description: c.confluence.replace(/`/g, ""),
    component: c,
  }));
  const picked = await vscode.window.showQuickPick(items, { title: "Codoc : entourer la sélection", matchOnDescription: true });
  if (picked) await wrapInComponent(picked.component);
}

const ACTIONS: Record<string, () => Promise<void>> = {
  bold: () => toggleInlineStyle("bold"),
  italic: () => toggleInlineStyle("italic"),
  underline: () => toggleInlineStyle("underline"),
  strike: () => toggleInlineStyle("strike"),
  code: () => toggleInlineStyle("code"),
  color: pickColour,
  clear: () => replaceEach(clearFormatting),
  link: addLink,
  "page-link": addPageLink,
  "jira-issue": addJiraIssue,
  date: toDate,
  status: pickStatus,
  heading: pickHeading,
  ...Object.fromEntries(
    (["bullet-list", "ordered-list", "task-list"] as ListKind[]).map((kind) => [kind, () => replaceLines((l) => toggleList(l, kind))]),
  ),
  panel: pickPanel,
  "code-block": () => wrapInComponent(component("code")),
  excerpt: () => wrapInComponent(component("excerpt")),
};

/** Liste de toutes les mises en forme, groupées, puis exécution. */
async function pickFormat(): Promise<void> {
  type Pick = vscode.QuickPickItem & { id?: string };
  const groups = [...new Set(FORMAT_ACTIONS.map((a) => a.group))];
  const items: Pick[] = groups.flatMap((group) => [
    { label: GROUP_LABELS[group], kind: vscode.QuickPickItemKind.Separator },
    ...FORMAT_ACTIONS.filter((a) => a.group === group).map((a) => ({
      label: a.label,
      description: a.key && process.platform !== "darwin" ? a.key.replace(/\b\w/g, (ch) => ch.toUpperCase()) : a.mac,
      id: a.id,
    })),
  ]);
  const picked = await vscode.window.showQuickPick(items, { title: "Codoc : mettre en forme la sélection" });
  if (picked?.id) await ACTIONS[picked.id]();
}

// ---------------------------------------------------------------------------------------------------------------
// Ampoule (Ctrl+.)
// ---------------------------------------------------------------------------------------------------------------

const FORMAT_KIND = vscode.CodeActionKind.RefactorRewrite.append("codoc");

const codeActionProvider: vscode.CodeActionProvider = {
  provideCodeActions(_doc, range) {
    if (range.isEmpty || !vscode.workspace.getConfiguration("codoc.format").get<boolean>("codeActions", true)) return [];
    const action = (title: string, command: string): vscode.CodeAction => {
      const ca = new vscode.CodeAction(title, FORMAT_KIND);
      ca.command = { command, title };
      return ca;
    };
    return [
      ...FORMAT_ACTIONS.filter((a) => a.quick).map((a) => action(`Codoc : ${a.label}`, `codoc.format.${a.id}`)),
      action("Codoc : autres mises en forme…", "codoc.format"),
    ];
  },
};

export function registerFormatting(context: vscode.ExtensionContext, selector: vscode.DocumentSelector): vscode.Disposable[] {
  memento = context.workspaceState;
  return [
    vscode.commands.registerCommand("codoc.format", pickFormat),
    ...FORMAT_ACTIONS.map((a) => vscode.commands.registerCommand(`codoc.format.${a.id}`, ACTIONS[a.id])),
    vscode.languages.registerCodeActionsProvider(selector, codeActionProvider, { providedCodeActionKinds: [FORMAT_KIND] }),
  ];
}
