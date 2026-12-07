package com.kleegroup.codoc;

import com.intellij.openapi.fileEditor.FileEditor;
import com.intellij.openapi.fileEditor.FileEditorPolicy;
import com.intellij.openapi.fileEditor.FileEditorProvider;
import com.intellij.openapi.project.DumbAware;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.vfs.VirtualFile;
import com.intellij.ui.jcef.JBCefApp;
import org.jetbrains.annotations.NotNull;

/** Onglet « Codoc » à côté de l'éditeur texte des fichiers Markdown. */
public final class CodocEditorProvider implements FileEditorProvider, DumbAware {
    static final String EDITOR_TYPE_ID = "codoc-visual-editor";

    @Override
    public boolean accept(@NotNull Project project, @NotNull VirtualFile file) {
        // Ticket Jira importé : lecture seule, ouvert dans la vue Jira (CodocJiraEditorProvider), pas dans l'éditeur.
        return !file.isDirectory() && "md".equalsIgnoreCase(file.getExtension()) && JBCefApp.isSupported()
                && !JiraIssueFiles.isJiraIssue(file);
    }

    @Override
    public @NotNull FileEditor createEditor(@NotNull Project project, @NotNull VirtualFile file) {
        return new CodocVisualEditor(project, file);
    }

    @Override
    public @NotNull String getEditorTypeId() {
        return EDITOR_TYPE_ID;
    }

    @Override
    public @NotNull FileEditorPolicy getPolicy() {
        return FileEditorPolicy.PLACE_AFTER_DEFAULT_EDITOR;
    }
}
