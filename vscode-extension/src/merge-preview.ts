import * as vscode from "vscode";

// Éditeur de merge natif ouvert par `codoc sync` (`code --merge nom.local.md nom.confluence.md nom.base.md nom.md`) :
// bouton et notification pour afficher l'aperçu codoc (rendu Confluence) des deux versions.

/** Onglet de l'éditeur de merge (`TabInputTextMerge`, absent des types `@types/vscode` utilisés). */
interface MergeInput {
  base: vscode.Uri;
  input1: vscode.Uri;
  input2: vscode.Uri;
  result: vscode.Uri;
}

const isMerge = (i: unknown): i is MergeInput =>
  typeof i === "object" && i !== null && ["base", "input1", "input2", "result"].every((k) => (i as Record<string, unknown>)[k] instanceof vscode.Uri);

const isCodocMerge = (i: unknown): i is MergeInput => isMerge(i) && /\.local\.md$/i.test(i.input1.path);

function mergeInputs(): MergeInput | undefined {
  const active = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  if (isMerge(active)) return active;
  return vscode.window.tabGroups.all.flatMap((g) => g.tabs.map((t) => t.input)).find(isCodocMerge);
}

/** Aperçus local et Confluence dans un groupe à droite (deux onglets). */
async function previewSides(): Promise<void> {
  const merge = mergeInputs();
  if (!merge) {
    void vscode.window.showInformationMessage("Codoc : aucun éditeur de merge ouvert.");
    return;
  }
  await vscode.commands.executeCommand("markdown.showPreviewToSide", merge.input1);
  await vscode.commands.executeCommand("markdown.showPreview", merge.input2);
}

async function offerPreview(inputs: readonly unknown[]): Promise<void> {
  if (!inputs.some(isCodocMerge)) return;
  const choice = await vscode.window.showInformationMessage(
    "Conflit codoc : local à gauche, Confluence à droite, résultat en dessous. « Complete Merge » reprend le sync.",
    "Aperçu local / Confluence",
  );
  if (choice) await previewSides();
}

export function registerMergePreview(): vscode.Disposable[] {
  // Extension activée par l'ouverture du merge lui-même : l'onglet est déjà là.
  void offerPreview(vscode.window.tabGroups.all.flatMap((g) => g.tabs.map((t) => t.input)));
  return [
    vscode.commands.registerCommand("codoc.merge.preview", previewSides),
    vscode.window.tabGroups.onDidChangeTabs(({ opened }) => offerPreview(opened.map((t) => t.input))),
  ];
}
