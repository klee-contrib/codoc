package com.kleegroup.codoc.config;

import com.intellij.lang.annotation.AnnotationHolder;
import com.intellij.lang.annotation.Annotator;
import com.intellij.lang.annotation.HighlightSeverity;
import com.intellij.openapi.editor.colors.TextAttributesKey;
import com.intellij.openapi.util.TextRange;
import com.intellij.psi.PsiElement;
import com.intellij.psi.PsiFile;
import org.jetbrains.annotations.NotNull;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Mise en valeur de codoc.yaml : mots-clés de routage en étiquettes discrètes, codocId estompés, chemins des docs
 * en relief. Mêmes règles que vscode-extension/src/config/config-highlight.ts (garder les deux alignés).
 */
public final class CodocYamlAnnotator implements Annotator {
    private static final Pattern KEY_LINE =
            Pattern.compile("^(\\s*)(?:-\\s+)?(keywords|keywordOverrides|codocId|path)(\\s*):(\\s*)(.*)$");
    private static final Pattern FLOW_ITEM = Pattern.compile("\"[^\"]*\"|'[^']*'|[^,\\[\\]\\s][^,\\[\\]]*");
    private static final Pattern BLOCK_ITEM = Pattern.compile("^(\\s*-\\s+)(.*)$");
    private static final Pattern NESTED_KEY = Pattern.compile("^[\\w.-]+\\s*:(\\s|$)");

    @Override
    public void annotate(@NotNull PsiElement element, @NotNull AnnotationHolder holder) {
        if (!(element instanceof PsiFile file) || !"codoc.yaml".equals(file.getName())) return;
        String text = file.getText();
        String[] lines = text.split("\\r?\\n", -1);
        int[] offsets = new int[lines.length];
        for (int i = 0, pos = 0; i < lines.length; i++) {
            offsets[i] = pos;
            pos += lines[i].length();
            if (pos < text.length() && text.charAt(pos) == '\r') pos++;
            pos++;
        }
        new Pass(lines, offsets, holder).run();
    }

    private record Pass(String[] lines, int[] offsets, AnnotationHolder holder) {
        void mark(int line, int start, int end, TextAttributesKey key) {
            if (end <= start) return;
            holder.newSilentAnnotation(HighlightSeverity.INFORMATION)
                    .range(new TextRange(offsets[line] + start, offsets[line] + end))
                    .textAttributes(key)
                    .create();
        }

        /** Valeur entre start et end, blancs de fin retirés. */
        void markTrimmed(int line, int start, int end, TextAttributesKey key) {
            String value = lines[line].substring(start, end).stripTrailing();
            mark(line, start, start + value.length(), key);
        }

        void flowItems(int line, int from, int to) {
            Matcher m = FLOW_ITEM.matcher(lines[line]);
            m.region(from, lines[line].length());
            while (m.find() && m.start() < to) {
                mark(line, m.start(), m.start() + m.group().stripTrailing().length(), CodocColors.KEYWORD);
            }
        }

        void run() {
            for (int i = 0; i < lines.length; i++) {
                Matcher m = KEY_LINE.matcher(lines[i]);
                if (!m.matches()) continue;
                String key = m.group(2);
                int keyStart = m.start(2);
                int valueStart = m.start(5);
                int end = valueEnd(lines[i], valueStart);
                if (key.equals("codocId") || key.equals("path")) {
                    markTrimmed(i, valueStart, end, key.equals("codocId") ? CodocColors.ID : CodocColors.DOC_PATH);
                    continue;
                }
                mark(i, keyStart, keyStart + key.length(), CodocColors.KEYWORD_KEY);
                if (key.equals("keywordOverrides")) continue;
                String value = lines[i].substring(valueStart, end).trim();
                if (value.startsWith("[")) {
                    // Liste en ligne, éventuellement sur plusieurs lignes jusqu'au `]`.
                    for (int j = i, from = lines[i].indexOf('[', valueStart) + 1; j < lines.length; j++, from = 0) {
                        int close = lines[j].indexOf(']', from);
                        flowItems(j, from, close >= 0 ? close : valueEnd(lines[j], from));
                        if (close >= 0) {
                            i = j;
                            break;
                        }
                    }
                } else if (!value.isEmpty()) {
                    markTrimmed(i, valueStart, end, CodocColors.KEYWORD);
                } else {
                    // Liste en blocs : lignes `- mot` indentées au moins comme la clé.
                    for (int j = i + 1; j < lines.length; j++) {
                        if (lines[j].isBlank() || lines[j].trim().startsWith("#")) continue;
                        Matcher item = BLOCK_ITEM.matcher(lines[j]);
                        if (!item.matches() || item.group(1).indexOf('-') < keyStart
                                || NESTED_KEY.matcher(item.group(2)).find()) break;
                        int start = item.end(1);
                        markTrimmed(j, start, valueEnd(lines[j], start), CodocColors.KEYWORD);
                        i = j;
                    }
                }
            }
        }
    }

    /** Fin de la valeur hors commentaire `#` (précédé d'un blanc, hors guillemets). */
    private static int valueEnd(String text, int from) {
        char quote = 0;
        for (int i = from; i < text.length(); i++) {
            char c = text.charAt(i);
            if (quote != 0) {
                if (c == quote) quote = 0;
            } else if (c == '"' || c == '\'') quote = c;
            else if (c == '#' && (i == from || Character.isWhitespace(text.charAt(i - 1)))) return i;
        }
        return text.length();
    }
}
