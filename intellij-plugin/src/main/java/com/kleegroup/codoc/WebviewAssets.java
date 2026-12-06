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
    private static final String[] FILES = {"webview.js", "codoc-preview.css", "codoc-editor.css"};
    /**
     * Le document rendu peut contenir du HTML brut : seul {@code webview.js} (nonce) s'exécute, jamais un script ni
     * un gestionnaire {@code on…=} venu du Markdown (il appellerait {@code codocBridge}). Le JS poussé par le plugin
     * ({@code executeJavaScript}) n'est pas soumis à la CSP. Le style inline reste permis (thème injecté).
     */
    private static final String INDEX = """
            <!DOCTYPE html>
            <html lang="fr">
            <head>
            <meta charset="UTF-8">
            <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-%1$s'; \
            style-src file: 'unsafe-inline'; img-src file: https: data:; media-src file: https: data:; \
            font-src file: data:; base-uri 'none'; form-action 'none'">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <link rel="stylesheet" href="codoc-preview.css">
            <link rel="stylesheet" href="codoc-editor.css">
            </head>
            <body class="codoc-jetbrains">
            <div id="toolbar"></div>
            <main id="doc" class="markdown-body"></main>
            <script nonce="%1$s" src="webview.js"></script>
            </body>
            </html>
            """;

    private static String indexUrl;

    private WebviewAssets() {
    }

    /** URL de la page, extraite au premier appel de la session (réécrite à chaque démarrage : mise à jour du plugin). */
    static synchronized String indexUrl() {
        if (indexUrl != null) return indexUrl;
        Path dir = Path.of(PathManager.getSystemPath(), "codoc-webview");
        try {
            Files.createDirectories(dir);
            for (String name : FILES) {
                try (InputStream in = WebviewAssets.class.getResourceAsStream("/codoc-webview/" + name)) {
                    if (in == null) throw new IOException("Ressource manquante dans le plugin : " + name);
                    Files.copy(in, dir.resolve(name), StandardCopyOption.REPLACE_EXISTING);
                }
            }
            byte[] nonce = new byte[16];
            new SecureRandom().nextBytes(nonce);
            String index = INDEX.formatted(Base64.getEncoder().encodeToString(nonce));
            Files.writeString(dir.resolve("index.html"), index, StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        indexUrl = dir.resolve("index.html").toUri().toString();
        return indexUrl;
    }
}
