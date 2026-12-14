// Gestionnaire de conflits dans sa propre fenêtre (comme le plugin IntelliJ) : la liste, ou un merge ouvert seul par
// `code --wait`, passe dans une fenêtre auxiliaire de VS Code / Kiro. Les merges ouverts depuis la liste s'y ajoutent
// en onglets. Le fichier reste ouvert dans l'instance : `code --wait` continue d'attendre sa fermeture.
import * as vscode from "vscode";

import { customEditorTab } from "./vscode-host.js";

/** Fichiers déjà déplacés : le déplacement recrée la page de l'éditeur (nouvelle résolution), sans la redéplacer. */
const moved = new Set<string>();

/** Déplace l'éditeur de `panel` dans une nouvelle fenêtre, une fois par ouverture du fichier (réglage `codoc.merge.openInWindow`). */
export function openInOwnWindow(panel: vscode.WebviewPanel, uri: vscode.Uri): void {
  const key = uri.toString();
  panel.onDidDispose(() =>
    setTimeout(() => {
      if (!customEditorTab(key)) moved.delete(key);
    }, 1000),
  );
  if (moved.has(key) || !vscode.workspace.getConfiguration("codoc").get<boolean>("merge.openInWindow", true)) return;
  moved.add(key);
  const move = async () => {
    try {
      await vscode.commands.executeCommand("workbench.action.moveEditorToNewWindow");
    } catch {
      // VS Code < 1.86 ou fork sans fenêtres auxiliaires : l'éditeur reste dans un onglet.
    }
  };
  // La commande agit sur l'éditeur actif : attendre que celui-ci le soit (ouverture en arrière-plan : on le laisse).
  if (panel.active) {
    setTimeout(() => void (panel.active && move()), 0);
    return;
  }
  const sub = panel.onDidChangeViewState(() => {
    if (!panel.active) return;
    sub.dispose();
    clearTimeout(giveUp);
    void move();
  });
  const giveUp = setTimeout(() => sub.dispose(), 1000);
}
