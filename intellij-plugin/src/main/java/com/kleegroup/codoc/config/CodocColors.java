package com.kleegroup.codoc.config;

import com.intellij.openapi.editor.DefaultLanguageHighlighterColors;
import com.intellij.openapi.editor.colors.TextAttributesKey;

/** Couleurs de codoc.yaml (valeurs par défaut : colorSchemes/Codoc*.xml ; modifiables dans Color Scheme › Codoc). */
public final class CodocColors {
    public static final TextAttributesKey KEYWORD =
            TextAttributesKey.createTextAttributesKey("CODOC_KEYWORD", DefaultLanguageHighlighterColors.METADATA);
    public static final TextAttributesKey KEYWORD_KEY =
            TextAttributesKey.createTextAttributesKey("CODOC_KEYWORD_KEY", DefaultLanguageHighlighterColors.METADATA);
    public static final TextAttributesKey ID =
            TextAttributesKey.createTextAttributesKey("CODOC_ID", DefaultLanguageHighlighterColors.LINE_COMMENT);
    public static final TextAttributesKey DOC_PATH =
            TextAttributesKey.createTextAttributesKey("CODOC_DOC_PATH", DefaultLanguageHighlighterColors.STRING);

    private CodocColors() {
    }
}
