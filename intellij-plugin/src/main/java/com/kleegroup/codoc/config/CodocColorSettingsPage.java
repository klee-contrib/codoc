package com.kleegroup.codoc.config;

import com.intellij.openapi.editor.colors.TextAttributesKey;
import com.intellij.openapi.fileTypes.PlainSyntaxHighlighter;
import com.intellij.openapi.fileTypes.SyntaxHighlighter;
import com.intellij.openapi.options.colors.AttributesDescriptor;
import com.intellij.openapi.options.colors.ColorDescriptor;
import com.intellij.openapi.options.colors.ColorSettingsPage;
import org.jetbrains.annotations.NotNull;
import org.jetbrains.annotations.Nullable;

import javax.swing.Icon;
import java.util.Map;

/** Settings › Editor › Color Scheme › Codoc : couleurs de codoc.yaml. */
public final class CodocColorSettingsPage implements ColorSettingsPage {
    private static final AttributesDescriptor[] DESCRIPTORS = {
            new AttributesDescriptor("Mot-clé de routage (keywords)", CodocColors.KEYWORD),
            new AttributesDescriptor("Clé keywords / keywordOverrides", CodocColors.KEYWORD_KEY),
            new AttributesDescriptor("Identifiant codocId", CodocColors.ID),
            new AttributesDescriptor("Chemin de doc (path)", CodocColors.DOC_PATH),
    };

    @Override
    public @Nullable Icon getIcon() {
        return null;
    }

    @Override
    public @NotNull SyntaxHighlighter getHighlighter() {
        return new PlainSyntaxHighlighter();
    }

    @Override
    public @NotNull String getDemoText() {
        return """
                docs:
                  - codocId: <id>a1b2c3d4</id>
                    path: <path>doc/guide.md</path>
                    maintainedIn: code
                    <kk>keywords</kk>: [<kw>"installation"</kw>, <kw>"configuration"</kw>]
                """;
    }

    @Override
    public @Nullable Map<String, TextAttributesKey> getAdditionalHighlightingTagToDescriptorMap() {
        return Map.of("kw", CodocColors.KEYWORD, "kk", CodocColors.KEYWORD_KEY, "id", CodocColors.ID,
                "path", CodocColors.DOC_PATH);
    }

    @Override
    public AttributesDescriptor @NotNull [] getAttributeDescriptors() {
        return DESCRIPTORS;
    }

    @Override
    public ColorDescriptor @NotNull [] getColorDescriptors() {
        return ColorDescriptor.EMPTY_ARRAY;
    }

    @Override
    public @NotNull String getDisplayName() {
        return "Codoc";
    }
}
