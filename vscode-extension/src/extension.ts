import * as vscode from "vscode";

import { CODOC_COMPONENTS } from "../../src/services/conversion/shared/component-catalog.js";
import { COMPLETION_TRIGGERS, completionProvider } from "./completion.js";
import { hoverProvider } from "./hover.js";
import { insertComponent, pickAndInsertComponent } from "./insert.js";

const MARKDOWN: vscode.DocumentSelector = { language: "markdown" };

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.commands.registerCommand("codoc.insertComponent", pickAndInsertComponent),
    ...CODOC_COMPONENTS.map((c) => vscode.commands.registerCommand(`codoc.insert.${c.id}`, () => insertComponent(c))),
    vscode.languages.registerCompletionItemProvider(MARKDOWN, completionProvider, ...COMPLETION_TRIGGERS),
    vscode.languages.registerHoverProvider(MARKDOWN, hoverProvider),
  );
}

export function deactivate(): void {}
