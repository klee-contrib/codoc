package com.kleegroup.codoc;

import com.intellij.openapi.fileEditor.FileEditorPolicy;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.vfs.VirtualFile;
import com.intellij.ui.jcef.JBCefApp;
import org.jetbrains.annotations.NotNull;

/**
 * Fichiers de merge de {@code codoc sync} ({@code .codoc/merge-conflicts/…/<doc>.merge.md}) : leur ouverture affiche
 * la fenêtre de merge trois colonnes ; l'onglet « Codoc », placé avant l'éditeur texte, permet de la réafficher.
 */
public final class CodocMergeEditorProvider extends CodocFileEditorProvider {
    static final String EDITOR_TYPE_ID = "codoc-merge-view";

    public CodocMergeEditorProvider() {
        super(EDITOR_TYPE_ID, FileEditorPolicy.PLACE_BEFORE_DEFAULT_EDITOR, CodocMergeLauncher::new);
    }

    @Override
    public boolean accept(@NotNull Project project, @NotNull VirtualFile file) {
        return JBCefApp.isSupported() && MergeFiles.isMergeFile(file);
    }
}
