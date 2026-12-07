package com.kleegroup.codoc.config;

import com.intellij.openapi.project.Project;
import com.intellij.openapi.vfs.VirtualFile;
import com.jetbrains.jsonSchema.extension.JsonSchemaFileProvider;
import com.jetbrains.jsonSchema.extension.JsonSchemaProviderFactory;
import com.jetbrains.jsonSchema.extension.SchemaType;
import org.jetbrains.annotations.NotNull;
import org.jetbrains.annotations.Nullable;

import java.util.List;

/**
 * Schéma JSON de codoc.yaml (généré depuis la description des champs du CLI) : complétion, documentation au
 * survol / Ctrl+Q et validation dans l'éditeur YAML.
 */
public final class CodocSchemaProviderFactory implements JsonSchemaProviderFactory {
    @Override
    public @NotNull List<JsonSchemaFileProvider> getProviders(@NotNull Project project) {
        return List.of(new Provider());
    }

    private static final class Provider implements JsonSchemaFileProvider {
        @Override
        public boolean isAvailable(@NotNull VirtualFile file) {
            return "codoc.yaml".equals(file.getName());
        }

        @Override
        public @NotNull String getName() {
            return "codoc.yaml";
        }

        @Override
        public @Nullable VirtualFile getSchemaFile() {
            return JsonSchemaProviderFactory.getResourceFile(CodocSchemaProviderFactory.class, "/schemas/codoc.schema.json");
        }

        @Override
        public @NotNull SchemaType getSchemaType() {
            return SchemaType.embeddedSchema;
        }
    }
}
