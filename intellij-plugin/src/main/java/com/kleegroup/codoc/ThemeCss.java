package com.kleegroup.codoc;

import com.intellij.openapi.editor.colors.EditorColors;
import com.intellij.openapi.editor.colors.EditorColorsManager;
import com.intellij.openapi.editor.colors.EditorColorsScheme;
import com.intellij.ui.JBColor;
import com.intellij.util.ui.JBUI;
import com.intellij.util.ui.UIUtil;

import javax.swing.UIManager;
import java.awt.Color;
import java.awt.Font;

/**
 * Variables CSS {@code --vscode-*} attendues par la page, déduites du thème de l'IDE (clair, sombre, contraste).
 */
final class ThemeCss {
    private ThemeCss() {
    }

    static String css() {
        EditorColorsScheme scheme = EditorColorsManager.getInstance().getGlobalScheme();
        Color background = scheme.getDefaultBackground();
        Color foreground = scheme.getDefaultForeground();
        Color panel = UIUtil.getPanelBackground();
        Color border = JBColor.border();
        Color link = JBUI.CurrentTheme.Link.Foreground.ENABLED;
        Color focus = JBUI.CurrentTheme.Focus.focusColor();
        Color selection = or(scheme.getColor(EditorColors.SELECTION_BACKGROUND_COLOR), focus);
        Color button = or(UIManager.getColor("Button.default.startBackground"), link);
        Color buttonText = or(UIManager.getColor("Button.default.foreground"), Color.WHITE);
        Color secondary = or(UIManager.getColor("Button.startBackground"), panel);
        Color secondaryText = or(UIManager.getColor("Button.foreground"), foreground);
        Color listSelection = UIUtil.getListSelectionBackground(true);
        Color listSelectionText = UIUtil.getListSelectionForeground(true);
        Color muted = UIUtil.getContextHelpForeground();
        Color code = mix(background, foreground, 0.06);
        Font ui = UIUtil.getLabelFont();

        StringBuilder css = new StringBuilder(":root {\n");
        var(css, "font-family", "'" + ui.getFamily() + "', system-ui, sans-serif");
        var(css, "markdown-font-family", "'" + ui.getFamily() + "', system-ui, sans-serif");
        var(css, "markdown-font-size", Math.round(ui.getSize2D() + 1) + "px");
        var(css, "markdown-line-height", "1.6");
        var(css, "editor-font-family", "'" + scheme.getEditorFontName() + "', monospace");
        var(css, "editor-font-size", scheme.getEditorFontSize() + "px");
        var(css, "editor-background", hex(background));
        var(css, "editor-foreground", hex(foreground));
        var(css, "editor-selectionBackground", hex(selection));
        var(css, "editorWidget-background", hex(panel));
        var(css, "editorWidget-border", hex(border));
        var(css, "widget-border", hex(border));
        var(css, "widget-shadow", "rgba(0, 0, 0, 0.25)");
        var(css, "focusBorder", hex(focus));
        var(css, "textLink-foreground", hex(link));
        var(css, "descriptionForeground", hex(muted));
        var(css, "errorForeground", hex(UIUtil.getErrorForeground()));
        var(css, "button-background", hex(button));
        var(css, "button-foreground", hex(buttonText));
        var(css, "button-hoverBackground", hex(mix(button, foreground, 0.12)));
        var(css, "button-secondaryBackground", hex(secondary));
        var(css, "button-secondaryForeground", hex(secondaryText));
        var(css, "button-secondaryHoverBackground", hex(mix(secondary, foreground, 0.1)));
        var(css, "input-background", hex(background));
        var(css, "input-foreground", hex(foreground));
        var(css, "input-border", hex(border));
        var(css, "list-activeSelectionBackground", hex(listSelection));
        var(css, "list-activeSelectionForeground", hex(listSelectionText));
        var(css, "menu-background", hex(panel));
        var(css, "menu-foreground", hex(foreground));
        var(css, "menu-border", hex(border));
        var(css, "quickInput-background", hex(panel));
        var(css, "quickInput-foreground", hex(foreground));
        var(css, "textBlockQuote-background", hex(code));
        var(css, "textBlockQuote-border", hex(border));
        var(css, "textCodeBlock-background", hex(code));
        css.append("}\nbody { background: var(--vscode-editor-background); color: var(--vscode-editor-foreground); }\n");
        return css.toString();
    }

    private static void var(StringBuilder css, String name, String value) {
        css.append("  --vscode-").append(name).append(": ").append(value).append(";\n");
    }

    private static Color or(Color color, Color fallback) {
        return color != null ? color : fallback;
    }

    private static Color mix(Color a, Color b, double ratio) {
        return new Color(
                (int) Math.round(a.getRed() * (1 - ratio) + b.getRed() * ratio),
                (int) Math.round(a.getGreen() * (1 - ratio) + b.getGreen() * ratio),
                (int) Math.round(a.getBlue() * (1 - ratio) + b.getBlue() * ratio));
    }

    private static String hex(Color c) {
        return String.format("#%02x%02x%02x", c.getRed(), c.getGreen(), c.getBlue());
    }
}
