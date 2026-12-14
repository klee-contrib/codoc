package com.kleegroup.codoc;

import com.intellij.openapi.actionSystem.ActionManager;
import com.intellij.openapi.actionSystem.IdeActions;
import com.intellij.openapi.editor.Document;
import com.intellij.openapi.editor.event.DocumentEvent;
import com.intellij.openapi.editor.event.DocumentListener;
import com.intellij.openapi.fileEditor.FileDocumentManager;
import com.intellij.openapi.fileEditor.FileEditorManager;
import com.intellij.openapi.fileEditor.OpenFileDescriptor;
import com.intellij.openapi.project.DumbAwareAction;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.vfs.VirtualFile;
import com.intellij.util.Alarm;
import org.jetbrains.annotations.NotNull;

import javax.swing.JComponent;
import javax.swing.RootPaneContainer;
import java.awt.Window;
import java.nio.file.Path;
import java.util.Map;

/**
 * Éditeur de merge codoc d'une doc en conflit ({@code .codoc/merge-conflicts/…/<doc>.merge.md}) : Local | Résultat |
 * Confluence, dans sa fenêtre ({@link CodocMergeWindows}). Les choix sont appliqués dans la page (cf.
 * jetbrains/merge-host.ts), qui renvoie le texte à écrire ; « Terminer » revient à la liste des docs en conflit, ou
 * ferme le fichier ({@code idea --wait} rend la main au sync).
 */
final class CodocMergeView extends CodocPageView {
    private final Document document;
    private final Alarm alarm = new Alarm(Alarm.ThreadToUse.SWING_THREAD, this);

    CodocMergeView(Project project, VirtualFile file) {
        super(project, file);
        this.document = FileDocumentManager.getInstance().getDocument(file);
        if (document != null) {
            document.addDocumentListener(new DocumentListener() {
                @Override
                public void documentChanged(@NotNull DocumentEvent event) {
                    alarm.cancelAllRequests();
                    alarm.addRequest(CodocMergeView.this::pushText, 200);
                }
            }, this);
        }
        load(WebviewAssets.mergeUrl());
    }

    @Override
    protected void onMessage(String type, Map<?, ?> message) {
        switch (type) {
            case "ready" -> {
                markReady();
                VirtualFile parent = file.getParent();
                String base = parent == null ? "" : Path.of(parent.getPath()).toUri().toString();
                if (!base.endsWith("/")) base += "/";
                js("codocHost.init({base:" + Json.quote(base) + "," + themeOptions()
                        + ",fromList:" + fromList() + "})");
                pushText();
            }
            case "write" -> {
                if (document != null && message.get("text") instanceof String text) writeDocument(document, text);
            }
            case "finish" -> finish(intOf(message.get("left")));
            case "openSource" -> {
                // Texte ouvert dans l'IDE, sans lui donner le focus : la fenêtre de merge reste devant.
                FileEditorManager.getInstance(project).openTextEditor(new OpenFileDescriptor(project, file), false);
                CodocMergeWindows.toFront(file);
            }
            case "openLink" -> CodocLinks.open(project, file, String.valueOf(message.get("href")));
            default -> {
            }
        }
    }

    /**
     * Annuler / Rétablir de l'IDE dans la fenêtre : appliqués aux choix de la page (et non à une action de l'IDE,
     * le projet n'ayant pas d'éditeur actif ici). La page les reçoit aussi du clavier : elle ignore le doublon.
     */
    void installShortcuts(Window window) {
        JComponent target = window instanceof RootPaneContainer c ? c.getRootPane() : getComponent();
        ActionManager actions = ActionManager.getInstance();
        DumbAwareAction.create(e -> js("codocHost.undo()"))
                .registerCustomShortcutSet(actions.getAction(IdeActions.ACTION_UNDO).getShortcutSet(), target, this);
        DumbAwareAction.create(e -> js("codocHost.redo()"))
                .registerCustomShortcutSet(actions.getAction(IdeActions.ACTION_REDO).getShortcutSet(), target, this);
    }

    /** Ouvert depuis la liste des docs en conflit, dont la fenêtre est encore là. */
    private boolean fromList() {
        VirtualFile list = MergeFiles.listOf(file);
        return list != null && CodocMergeWindows.isOpen(list);
    }

    /** Enregistre et ferme la fenêtre ; depuis la liste, la ramène devant, sinon ferme aussi le fichier. */
    private void finish(int left) {
        boolean fromList = fromList();
        if (left > 0 && !fromList && !confirm(left + (left > 1 ? " conflits non résolus" : " conflit non résolu")
                + " : codoc sync vous demandera quoi faire de cette doc.")) return;
        if (document != null) FileDocumentManager.getInstance().saveDocument(document);
        VirtualFile list = MergeFiles.listOf(file);
        if (!fromList) FileEditorManager.getInstance(project).closeFile(file);
        CodocMergeWindows.close(file);
        if (fromList) CodocMergeWindows.toFront(list);
    }

    private void pushText() {
        if (isDisposed() || !isReady() || document == null) return;
        js("codocHost.setText(" + Json.quote(document.getText()) + ")");
    }
}
