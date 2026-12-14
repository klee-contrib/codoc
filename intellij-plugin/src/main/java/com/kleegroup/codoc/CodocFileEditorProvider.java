package com.kleegroup.codoc;

import com.intellij.openapi.fileEditor.FileEditor;
import com.intellij.openapi.fileEditor.FileEditorPolicy;
import com.intellij.openapi.fileEditor.FileEditorProvider;
import com.intellij.openapi.project.DumbAware;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.vfs.VirtualFile;
import java.util.function.BiFunction;
import org.jetbrains.annotations.NotNull;

/** Base des onglets codoc : identifiant de l'éditeur, place par rapport à l'éditeur texte et vue créée. */
abstract class CodocFileEditorProvider implements FileEditorProvider, DumbAware {
    private final String editorTypeId;
    private final FileEditorPolicy policy;
    private final BiFunction<Project, VirtualFile, FileEditor> factory;

    CodocFileEditorProvider(String editorTypeId, FileEditorPolicy policy,
            BiFunction<Project, VirtualFile, FileEditor> factory) {
        this.editorTypeId = editorTypeId;
        this.policy = policy;
        this.factory = factory;
    }

    @Override
    public final @NotNull FileEditor createEditor(@NotNull Project project, @NotNull VirtualFile file) {
        return factory.apply(project, file);
    }

    @Override
    public final @NotNull String getEditorTypeId() {
        return editorTypeId;
    }

    @Override
    public final @NotNull FileEditorPolicy getPolicy() {
        return policy;
    }
}
