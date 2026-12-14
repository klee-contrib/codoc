import * as vscode from "vscode";

import { CODOC_COMPONENTS } from "../../src/editor-support/component-catalog.js";
import { COMPLETION_TRIGGERS, completionProvider } from "./completion.js";
import { registerFormatting } from "./format-selection.js";
import { hoverProvider } from "./hover.js";
import { registerMergePreview } from "./merge-preview.js";
import { insertComponent, pickAndInsertComponent } from "./insert.js";
import { registerConfigSupport } from "./config/config-support.js";
import { codocMarkdownIt } from "./preview/codoc-markdown-it.js";
import { generateToc, updateTocOnSave } from "./toc.js";
import { registerVisualEditor } from "./editor/visual-editor.js";
import { registerJiraView } from "./jira/jira-view.js";
import { registerMergeEditor } from "./merge/merge-editor.js";

const MARKDOWN: vscode.DocumentSelector = { language: "markdown" };

export function activate(context: vscode.ExtensionContext) {
  context.subscriptions.push(
    vscode.commands.registerCommand("codoc.insertComponent", pickAndInsertComponent),
    ...CODOC_COMPONENTS.map((c) => vscode.commands.registerCommand(`codoc.insert.${c.id}`, () => insertComponent(c))),
    vscode.languages.registerCompletionItemProvider(MARKDOWN, completionProvider, ...COMPLETION_TRIGGERS),
    vscode.languages.registerHoverProvider(MARKDOWN, hoverProvider),
    vscode.commands.registerCommand("codoc.toc.generate", generateToc),
    vscode.workspace.onWillSaveTextDocument(updateTocOnSave),
    ...registerFormatting(context, MARKDOWN),
    ...registerConfigSupport(),
    ...registerMergePreview(),
    ...registerVisualEditor(context),
    ...registerJiraView(context),
    ...registerMergeEditor(context),
  );
  // Aperçu Markdown : rendu des composants codoc (contributes."markdown.markdownItPlugins")
  return { extendMarkdownIt: codocMarkdownIt };
}

export function deactivate(): void {}
