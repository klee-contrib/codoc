package com.kleegroup.codoc;

import com.intellij.openapi.fileEditor.FileEditor;
import com.intellij.openapi.fileEditor.FileEditorPolicy;
import com.intellij.openapi.fileEditor.FileEditorProvider;
import com.intellij.openapi.project.DumbAware;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.vfs.VirtualFile;
import com.intellij.ui.jcef.JBCefApp;
import org.jetbrains.annotations.NotNull;

/**
 * Onglet « Jira » des tickets importés par {@code codoc jira pull}, placé avant l'éditeur texte : un ticket s'ouvre
 * dans sa vue Jira, la source Markdown reste à un onglet (bouton « Source »).
 */
public final class CodocJiraEditorProvider implements FileEditorProvider, DumbAware {
    static final String EDITOR_TYPE_ID = "codoc-jira-view";

    @Override
    public boolean accept(@NotNull Project project, @NotNull VirtualFile file) {
        return JBCefApp.isSupported() && JiraIssueFiles.isJiraIssue(file);
    }

    @Override
    public @NotNull FileEditor createEditor(@NotNull Project project, @NotNull VirtualFile file) {
        return new CodocJiraView(project, file);
    }

    @Override
    public @NotNull String getEditorTypeId() {
        return EDITOR_TYPE_ID;
    }

    @Override
    public @NotNull FileEditorPolicy getPolicy() {
        return FileEditorPolicy.PLACE_BEFORE_DEFAULT_EDITOR;
    }
}
