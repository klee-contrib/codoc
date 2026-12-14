package com.kleegroup.codoc;

import com.intellij.openapi.fileEditor.FileEditorPolicy;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.vfs.VirtualFile;
import com.intellij.ui.jcef.JBCefApp;
import org.jetbrains.annotations.NotNull;

/**
 * Onglet « Jira » des tickets importés par {@code codoc jira pull}, placé avant l'éditeur texte : un ticket s'ouvre
 * dans sa vue Jira, la source Markdown reste à un onglet (bouton « Source »).
 */
public final class CodocJiraEditorProvider extends CodocFileEditorProvider {
    static final String EDITOR_TYPE_ID = "codoc-jira-view";

    public CodocJiraEditorProvider() {
        super(EDITOR_TYPE_ID, FileEditorPolicy.PLACE_BEFORE_DEFAULT_EDITOR, CodocJiraView::new);
    }

    @Override
    public boolean accept(@NotNull Project project, @NotNull VirtualFile file) {
        return JBCefApp.isSupported() && JiraIssueFiles.isJiraIssue(file);
    }
}
