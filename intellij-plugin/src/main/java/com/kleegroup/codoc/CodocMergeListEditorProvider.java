package com.kleegroup.codoc;

import com.intellij.openapi.fileEditor.FileEditorPolicy;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.vfs.VirtualFile;
import com.intellij.ui.jcef.JBCefApp;
import org.jetbrains.annotations.NotNull;

/**
 * Liste écrite par {@code codoc sync} ({@code .codoc/merge-conflicts/conflits.json}) : son ouverture affiche la fenêtre
 * des docs en conflit ; l'onglet « Codoc », placé avant l'éditeur JSON, permet de la réafficher.
 */
public final class CodocMergeListEditorProvider extends CodocFileEditorProvider {
    static final String EDITOR_TYPE_ID = "codoc-merge-list";

    public CodocMergeListEditorProvider() {
        super(EDITOR_TYPE_ID, FileEditorPolicy.PLACE_BEFORE_DEFAULT_EDITOR, CodocMergeLauncher::new);
    }

    @Override
    public boolean accept(@NotNull Project project, @NotNull VirtualFile file) {
        return JBCefApp.isSupported() && MergeFiles.isMergeList(file);
    }
}
