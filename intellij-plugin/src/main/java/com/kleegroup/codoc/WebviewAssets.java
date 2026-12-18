package com.kleegroup.codoc;

import com.intellij.openapi.application.PathManager;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.SecureRandom;
import java.util.Base64;

/**
 * Page de l'éditeur visuel, extraite des ressources du plugin vers le dossier système de l'IDE : chargée en
 * {@code file://}, elle peut afficher les images relatives du document (aussi en {@code file://}).
 */
final class WebviewAssets {
    private static final String[] FILES = {
            "webview.js", "codoc-preview.css", "codoc-editor.css", "jira-webview.js", "codoc-jira.css",
            "merge-webview.js", "merge-list-webview.js", "codoc-merge.css",
            // Moteurs de diagrammes et Swagger UI, chargés à la demande par webview.js (même dossier, même nonce).
            "mermaid.js", "drawio-viewer.js", "swagger-ui.js", "swagger-ui.css"};
    /**
     * Le document rendu peut contenir du HTML brut : seul {@code webview.js} (nonce) s'exécute, jamais un script ni
     * un gestionnaire {@code on…=} venu du Markdown (il appellerait {@code codocBridge}). Le JS poussé par le plugin
     * ({@code executeJavaScript}) n'est pas soumis à la CSP. Le style inline reste permis (thème injecté).
     * Paramètres : nonce, feuille de style propre à la page, contenu du body avant {@code #doc}, script.
     */
    private static final String PAGE = """
            <!DOCTYPE html>
            <html lang="fr">
            <head>
            <meta charset="UTF-8">
            <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-%1$s'; \
            style-src file: 'unsafe-inline'; img-src file: https: data:; media-src file: https: data:; \
            font-src file: data:; frame-src https://embed.diagrams.net; base-uri 'none'; form-action 'none'">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <link rel="stylesheet" href="codoc-preview.css">
            <link rel="stylesheet" href="%2$s">
            </head>
            <body class="codoc-jetbrains">
            %3$s<main id="doc" class="markdown-body"></main>
            <script nonce="%1$s" src="%4$s"></script>
            </body>
            </html>
            """;

    /**
     * Pages de merge de codoc sync (liste et trois colonnes), comme dans l'extension VS Code : pas de
     * {@code .markdown-body} englobant. Paramètres : nonce, feuilles de style, classe du body, script.
     */
    private static final String MERGE_PAGE = """
            <!DOCTYPE html>
            <html lang="fr">
            <head>
            <meta charset="UTF-8">
            <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-%1$s'; \
            style-src file: 'unsafe-inline'; img-src file: https: data:; media-src file: https: data:; \
            font-src file: data:; base-uri 'none'; form-action 'none'">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            %2$s</head>
            <body class="codoc-jetbrains %3$s">
            <div id="doc"></div>
            <script nonce="%1$s" src="%4$s"></script>
            </body>
            </html>
            """;

    private static Path dir;

    private WebviewAssets() {
    }

    /** URL de la page de l'éditeur visuel. */
    static String indexUrl() {
        return extracted().resolve("index.html").toUri().toString();
    }

    /** URL de la page de la vue Jira. */
    static String jiraUrl() {
        return extracted().resolve("jira.html").toUri().toString();
    }

    /** URL de l'éditeur de merge codoc d'une doc en conflit. */
    static String mergeUrl() {
        return extracted().resolve("merge.html").toUri().toString();
    }

    /** URL de la liste des docs en conflit du sync. */
    static String mergeListUrl() {
        return extracted().resolve("merge-list.html").toUri().toString();
    }

    /** Pages extraites au premier appel de la session (réécrites à chaque démarrage : mise à jour du plugin). */
    private static synchronized Path extracted() {
        if (dir != null) return dir;
        Path target = Path.of(PathManager.getSystemPath(), "codoc-webview");
        try {
            Files.createDirectories(target);
            for (String name : FILES) {
                try (InputStream in = WebviewAssets.class.getResourceAsStream("/codoc-webview/" + name)) {
                    if (in == null) throw new IOException("Ressource manquante dans le plugin : " + name);
                    Files.copy(in, target.resolve(name), StandardCopyOption.REPLACE_EXISTING);
                }
            }
            byte[] nonce = new byte[16];
            new SecureRandom().nextBytes(nonce);
            String encoded = Base64.getEncoder().encodeToString(nonce);
            Files.writeString(target.resolve("index.html"),
                    PAGE.formatted(encoded, "codoc-editor.css", "<div id=\"toolbar\"></div>\n", "webview.js"),
                    StandardCharsets.UTF_8);
            // Vue Jira (lecture seule) d'un ticket importé par `codoc jira pull`.
            Files.writeString(target.resolve("jira.html"),
                    PAGE.formatted(encoded, "codoc-jira.css", "", "jira-webview.js"), StandardCharsets.UTF_8);
            // Merge de codoc sync : liste des docs en conflit, puis éditeur trois colonnes.
            String mergeCss = "<link rel=\"stylesheet\" href=\"codoc-merge.css\">\n";
            Files.writeString(target.resolve("merge.html"),
                    MERGE_PAGE.formatted(encoded, "<link rel=\"stylesheet\" href=\"codoc-preview.css\">\n" + mergeCss, "",
                            "merge-webview.js"), StandardCharsets.UTF_8);
            Files.writeString(target.resolve("merge-list.html"),
                    MERGE_PAGE.formatted(encoded, mergeCss, "merge-list-page", "merge-list-webview.js"),
                    StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        dir = target;
        return dir;
    }
}
