package com.kleegroup.codoc;

import com.intellij.openapi.fileEditor.FileEditorPolicy;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.vfs.VirtualFile;
import com.intellij.ui.jcef.JBCefApp;
import org.jetbrains.annotations.NotNull;

/** Onglet « Codoc » à côté de l'éditeur texte des fichiers Markdown. */
public final class CodocEditorProvider extends CodocFileEditorProvider {
    static final String EDITOR_TYPE_ID = "codoc-visual-editor";

    public CodocEditorProvider() {
        super(EDITOR_TYPE_ID, FileEditorPolicy.PLACE_AFTER_DEFAULT_EDITOR, CodocVisualEditor::new);
    }

    @Override
    public boolean accept(@NotNull Project project, @NotNull VirtualFile file) {
        // Ticket Jira importé : lecture seule, ouvert dans la vue Jira (CodocJiraEditorProvider), pas dans l'éditeur ;
        // fichier de merge de codoc sync : éditeur de merge (CodocMergeEditorProvider).
        return !file.isDirectory() && "md".equalsIgnoreCase(file.getExtension()) && JBCefApp.isSupported()
                && !JiraIssueFiles.isJiraIssue(file) && !MergeFiles.isMergeFile(file);
    }
}
