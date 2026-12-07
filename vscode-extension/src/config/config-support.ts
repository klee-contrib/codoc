// Branche l'aide à la saisie de codoc.yaml (config-assist.ts) sur VS Code : complétion, survol et diagnostics.
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import * as path from "node:path";

import * as vscode from "vscode";

import { AssistContext, completionsAt, hoverAt, validate } from "./config-assist.js";
import { configHighlights, TextSpan } from "./config-highlight.js";

const CONFIG: vscode.DocumentSelector = { pattern: "**/codoc.yaml" };
const isConfig = (doc: vscode.TextDocument) => path.basename(doc.uri.fsPath) === "codoc.yaml" && doc.uri.scheme === "file";

/** `.md` du projet, relatifs au dossier de codoc.yaml. */
async function markdownFiles(doc: vscode.TextDocument): Promise<string[]> {
  const dir = path.dirname(doc.uri.fsPath);
  const uris = await vscode.workspace.findFiles(
    new vscode.RelativePattern(dir, "**/*.md"),
    "{**/node_modules/**,**/.git/**,**/dist/**,**/build/**,**/target/**}",
    2000,
  );
  return uris.map((u) => path.relative(dir, u.fsPath).split(path.sep).join("/")).sort();
}

function context(doc: vscode.TextDocument, files?: string[]): AssistContext {
  const dir = path.dirname(doc.uri.fsPath);
  return {
    markdownFiles: files,
    exists: (rel) => existsSync(path.join(dir, rel)),
    newCodocId: () => randomBytes(4).toString("hex"),
  };
}

const KINDS = {
  property: vscode.CompletionItemKind.Property,
  value: vscode.CompletionItemKind.Value,
  file: vscode.CompletionItemKind.File,
  snippet: vscode.CompletionItemKind.Snippet,
};

const completionProvider: vscode.CompletionItemProvider = {
  async provideCompletionItems(doc, pos) {
    const files = await markdownFiles(doc);
    return completionsAt(doc.getText(), pos.line, pos.character, context(doc, files)).map((c) => {
      const item = new vscode.CompletionItem(c.label, KINDS[c.kind]);
      item.insertText = new vscode.SnippetString(c.insert);
      item.range = new vscode.Range(pos.line, pos.character - c.replace, pos.line, pos.character);
      item.detail = c.detail;
      if (c.doc) item.documentation = new vscode.MarkdownString(c.doc);
      item.sortText = c.sort;
      return item;
    });
  },
};

const hoverProvider: vscode.HoverProvider = {
  provideHover(doc, pos) {
    const h = hoverAt(doc.getText(), pos.line, pos.character);
    return h && new vscode.Hover(new vscode.MarkdownString(h.markdown), new vscode.Range(pos.line, h.start, pos.line, h.end));
  },
};

// ─── Mise en valeur (config-highlight.ts) ────────────────────────────────────

const color = (id: string) => new vscode.ThemeColor(id);
const DECORATIONS = {
  keywords: vscode.window.createTextEditorDecorationType({
    color: color("codoc.keywordForeground"),
    backgroundColor: color("codoc.keywordBackground"),
    borderRadius: "3px",
  }),
  keywordKeys: vscode.window.createTextEditorDecorationType({ color: color("codoc.keywordForeground"), fontStyle: "italic" }),
  codocIds: vscode.window.createTextEditorDecorationType({ color: color("codoc.codocIdForeground") }),
  paths: vscode.window.createTextEditorDecorationType({ color: color("codoc.docPathForeground"), fontWeight: "bold" }),
};

const highlightEnabled = () => vscode.workspace.getConfiguration("codoc").get<boolean>("config.highlight", true);

function decorate(editor: vscode.TextEditor): void {
  if (!isConfig(editor.document)) return;
  const spans = highlightEnabled() ? configHighlights(editor.document.getText()) : undefined;
  const ranges = (list: TextSpan[] = []) => list.map((s) => new vscode.Range(s.line, s.start, s.line, s.end));
  for (const [key, type] of Object.entries(DECORATIONS)) editor.setDecorations(type, ranges(spans?.[key as keyof typeof DECORATIONS]));
}

export function registerConfigSupport(): vscode.Disposable[] {
  const diagnostics = vscode.languages.createDiagnosticCollection("codoc");
  const timers = new Map<string, NodeJS.Timeout>();

  const refresh = (doc: vscode.TextDocument) => {
    if (!isConfig(doc)) return;
    diagnostics.set(
      doc.uri,
      validate(doc.getText(), context(doc)).map((d) => {
        const diag = new vscode.Diagnostic(
          new vscode.Range(d.line, d.start, d.line, Math.max(d.end, d.start + 1)),
          d.message,
          d.severity === "error" ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning,
        );
        diag.source = "codoc";
        return diag;
      }),
    );
  };
  const debounced = (doc: vscode.TextDocument) => {
    if (!isConfig(doc)) return;
    const key = doc.uri.toString();
    clearTimeout(timers.get(key));
    timers.set(key, setTimeout(() => refresh(doc), 300));
  };

  vscode.workspace.textDocuments.forEach(refresh);
  vscode.window.visibleTextEditors.forEach(decorate);
  return [
    diagnostics,
    ...Object.values(DECORATIONS),
    vscode.window.onDidChangeVisibleTextEditors((editors) => editors.forEach(decorate)),
    vscode.workspace.onDidChangeTextDocument((e) =>
      vscode.window.visibleTextEditors.filter((ed) => ed.document === e.document).forEach(decorate),
    ),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("codoc.config.highlight")) vscode.window.visibleTextEditors.forEach(decorate);
    }),
    vscode.languages.registerCompletionItemProvider(CONFIG, completionProvider, ":", " ", "-"),
    vscode.languages.registerHoverProvider(CONFIG, hoverProvider),
    vscode.workspace.onDidOpenTextDocument(refresh),
    vscode.workspace.onDidChangeTextDocument((e) => debounced(e.document)),
    vscode.workspace.onDidSaveTextDocument(refresh),
    vscode.workspace.onDidCloseTextDocument((doc) => diagnostics.delete(doc.uri)),
  ];
}
