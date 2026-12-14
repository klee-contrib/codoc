package com.kleegroup.codoc;

import com.intellij.openapi.application.ApplicationManager;
import com.intellij.openapi.command.WriteCommandAction;
import com.intellij.openapi.command.undo.UndoManager;
import com.intellij.openapi.diagnostic.Logger;
import com.intellij.openapi.editor.Document;
import com.intellij.openapi.editor.event.DocumentEvent;
import com.intellij.openapi.editor.event.DocumentListener;
import com.intellij.openapi.fileEditor.FileDocumentManager;
import com.intellij.openapi.fileEditor.FileEditor;
import com.intellij.openapi.fileEditor.FileEditorManager;
import com.intellij.openapi.fileEditor.FileEditorState;
import com.intellij.openapi.fileEditor.OpenFileDescriptor;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.util.UserDataHolderBase;
import com.intellij.openapi.vfs.VirtualFile;
import com.intellij.util.Alarm;
import org.jetbrains.annotations.NotNull;

import javax.swing.JComponent;
import java.beans.PropertyChangeListener;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;

/**
 * Éditeur visuel d'un fichier Markdown codoc : page JCEF partagée avec l'extension VS Code. La page fait le rendu et
 * calcule les modifications ; ici on pousse le texte du document et on applique les remplacements de lignes reçus
 * (commande annulable : Ctrl+Z de l'IDE).
 */
final class CodocVisualEditor extends UserDataHolderBase implements FileEditor {
    private static final Logger LOG = Logger.getInstance(CodocVisualEditor.class);

    private final Project project;
    private final VirtualFile file;
    private final Document document;
    private final CodocBrowser web;
    private final Alarm alarm = new Alarm(Alarm.ThreadToUse.SWING_THREAD, this);
    private long lastUndo;

    CodocVisualEditor(Project project, VirtualFile file) {
        this.project = project;
        this.file = file;
        this.document = FileDocumentManager.getInstance().getDocument(file);
        this.web = new CodocBrowser(this, project, this::onMessage);

        if (document != null) {
            document.addDocumentListener(new DocumentListener() {
                @Override
                public void documentChanged(@NotNull DocumentEvent event) {
                    alarm.cancelAllRequests();
                    alarm.addRequest(CodocVisualEditor.this::pushText, 150);
                }
            }, this);
        }
        web.load(WebviewAssets.indexUrl());
    }

    // ── Messages de la page ──────────────────────────────────────────────────────────────────────────────────────

    private void onMessage(String json) {
        if (web.disposed || project.isDisposed() || document == null) return;
        Object parsed;
        try {
            parsed = Json.parse(json);
        } catch (RuntimeException e) {
            LOG.warn("Message codoc illisible : " + json, e);
            return;
        }
        if (!(parsed instanceof Map<?, ?> message)) {
            LOG.warn("Message codoc inattendu : " + json);
            return;
        }
        switch (String.valueOf(message.get("type"))) {
            case "ready" -> {
                web.ready = true;
                VirtualFile parent = file.getParent();
                String base = parent == null ? "" : java.nio.file.Path.of(parent.getPath()).toUri().toString();
                if (!base.endsWith("/")) base += "/";
                js("codocHost.init({base:" + Json.quote(base) + "," + CodocBrowser.themeOptions() + "})");
                pushText();
            }
            case "edit" -> applyEdit(message);
            case "openSource" -> openSource(intValue(message.get("line")));
            case "openLink" -> CodocLinks.open(project, file, String.valueOf(message.get("href")));
            case "undo", "redo" -> undoRedo("undo".equals(message.get("type")));
            case "drawioLoad" -> drawioLoad(String.valueOf(message.get("src")));
            case "drawioSave" -> drawioSave(String.valueOf(message.get("src")), String.valueOf(message.get("xml")), String.valueOf(message.get("png")));
            default -> {
            }
        }
    }

    private void applyEdit(Map<?, ?> message) {
        // Message mal formé : on renvoie le texte courant, la page se remet d'aplomb (et libère son édition).
        if (!(message.get("stamp") instanceof Number stampValue) || !(message.get("lines") instanceof List<?> newLines)
                || !(message.get("start") instanceof Number) || !(message.get("end") instanceof Number)) {
            LOG.warn("Modification codoc mal formée : " + message);
            pushText();
            return;
        }
        long stamp = stampValue.longValue();
        if (stamp != document.getModificationStamp() || !FileDocumentManager.getInstance().requestWriting(document, project)) {
            pushText();
            return;
        }
        int start = intValue(message.get("start"));
        int end = intValue(message.get("end"));
        List<String> replacement = new ArrayList<>();
        for (Object line : newLines) replacement.add(String.valueOf(line));

        String text = document.getText();
        List<String> lines = new ArrayList<>(Arrays.asList(text.split("\n", -1)));
        start = Math.max(0, Math.min(start, lines.size()));
        end = Math.max(start, Math.min(end, lines.size()));
        lines.subList(start, end).clear();
        lines.addAll(start, replacement);
        String next = String.join("\n", lines);
        if (next.equals(text)) { // rien à changer : la page attend tout de même un rendu pour libérer son édition
            pushText();
            return;
        }

        // Remplacement minimal (préfixe / suffixe communs) : garde curseurs, repères et historique propres.
        int prefix = 0;
        int max = Math.min(text.length(), next.length());
        while (prefix < max && text.charAt(prefix) == next.charAt(prefix)) prefix++;
        int suffix = 0;
        while (suffix < max - prefix
                && text.charAt(text.length() - 1 - suffix) == next.charAt(next.length() - 1 - suffix)) suffix++;
        int from = prefix;
        int to = text.length() - suffix;
        String inserted = next.substring(prefix, next.length() - suffix);
        WriteCommandAction.runWriteCommandAction(project, "Codoc : modification", null,
                () -> document.replaceString(from, to, inserted));
        alarm.cancelAllRequests();
        pushText();
    }

    private void openSource(int line) {
        FileEditorManager manager = FileEditorManager.getInstance(project);
        manager.setSelectedEditor(file, "text-editor");
        int target = Math.max(0, Math.min(line, Math.max(0, document.getLineCount() - 1)));
        new OpenFileDescriptor(project, file, target, 0).navigate(true);
    }

    private void undoRedo(boolean undo) {
        long now = System.currentTimeMillis();
        if (now - lastUndo < 150) return; // même raccourci reçu deux fois (page + IDE)
        lastUndo = now;
        UndoManager manager = UndoManager.getInstance(project);
        if (undo && manager.isUndoAvailable(this)) manager.undo(this);
        else if (!undo && manager.isRedoAvailable(this)) manager.redo(this);
    }

    // ── Page ─────────────────────────────────────────────────────────────────────────────────────────────────────

    private void pushText() {
        if (web.disposed || !web.ready || document == null) return;
        js("codocHost.setText(" + Json.quote(document.getText()) + "," + document.getModificationStamp() + ")");
    }

    /**
     * PNG relatif au document et sa source `.drawio` voisine (convention du pull). Ex. `img/A%20B.png` → `img/A B.drawio`.
     * Les deux fichiers doivent rester dans le projet (sinon dans le dossier du document) : un `src` en `../../x.png`
     * ne doit pas permettre d'écrire ailleurs.
     */
    private java.nio.file.Path[] diagramFiles(String src) {
        String path = src.split("[?#]", 2)[0];
        VirtualFile parent = file.getParent();
        if (parent == null || !path.toLowerCase(java.util.Locale.ROOT).endsWith(".png") || path.matches("(?i)^([a-z][\\w+.-]*:|//).*")) return null;
        try {
            path = java.net.URLDecoder.decode(path.replace("+", "%2B"), java.nio.charset.StandardCharsets.UTF_8);
        } catch (IllegalArgumentException ignored) {
            // Chemin non encodé (ex. « 100% ») : gardé tel quel.
        }
        java.nio.file.Path dir = java.nio.file.Path.of(parent.getPath()).normalize();
        java.nio.file.Path png;
        java.nio.file.Path drawio;
        try {
            png = dir.resolve(path).normalize();
            drawio = dir.resolve(path.substring(0, path.length() - 4) + ".drawio").normalize();
        } catch (java.nio.file.InvalidPathException e) {
            return null;
        }
        java.nio.file.Path root = dir;
        String base = project.getBasePath();
        if (base != null && dir.startsWith(java.nio.file.Path.of(base).normalize())) root = java.nio.file.Path.of(base).normalize();
        return png.startsWith(root) && drawio.startsWith(root) ? new java.nio.file.Path[]{png, drawio} : null;
    }

    /** Lit le `.drawio` voisin du PNG et le renvoie à la page (`xml` absent : pas de diagramme modifiable). */
    private void drawioLoad(String src) {
        java.nio.file.Path[] files = diagramFiles(src);
        ApplicationManager.getApplication().executeOnPooledThread(() -> {
            String xml = null;
            try {
                if (files != null && java.nio.file.Files.isRegularFile(files[1])) xml = java.nio.file.Files.readString(files[1]);
            } catch (java.io.IOException e) {
                LOG.warn("Lecture du diagramme impossible : " + files[1], e);
            }
            String reply = "window.postMessage({type:\"drawio\",src:" + Json.quote(src) + (xml == null ? "" : ",xml:" + Json.quote(xml)) + "},\"*\")";
            ApplicationManager.getApplication().invokeLater(() -> js(reply));
        });
    }

    /** Enregistre le diagramme modifié dans draw.io : `.drawio` (XML) et PNG (data URL), puis rafraîchit le VFS. */
    private void drawioSave(String src, String xml, String png) {
        java.nio.file.Path[] files = diagramFiles(src);
        String prefix = "data:image/png;base64,";
        if (files == null || !png.startsWith(prefix)) return;
        ApplicationManager.getApplication().executeOnPooledThread(() -> {
            try {
                java.nio.file.Files.writeString(files[1], xml);
                java.nio.file.Files.write(files[0], java.util.Base64.getDecoder().decode(png.substring(prefix.length())));
            } catch (java.io.IOException | IllegalArgumentException e) {
                LOG.warn("Enregistrement du diagramme impossible : " + files[1], e);
                return;
            }
            com.intellij.openapi.vfs.LocalFileSystem.getInstance().refreshNioFiles(List.of(files[0], files[1]));
            ApplicationManager.getApplication().invokeLater(() -> js("window.postMessage({type:\"drawio\",src:" + Json.quote(src) + ",saved:true},\"*\")"));
        });
    }

    private void js(String code) {
        web.js(code);
    }

    private static int intValue(Object value) {
        return value instanceof Number n ? n.intValue() : 0;
    }

    // ── FileEditor ───────────────────────────────────────────────────────────────────────────────────────────────

    @Override
    public @NotNull JComponent getComponent() {
        return web.getComponent();
    }

    @Override
    public JComponent getPreferredFocusedComponent() {
        return web.getComponent();
    }

    @Override
    public @NotNull String getName() {
        return "Codoc";
    }

    @Override
    public void setState(@NotNull FileEditorState state) {
    }

    @Override
    public boolean isModified() {
        return false;
    }

    @Override
    public boolean isValid() {
        return file.isValid();
    }

    @Override
    public @NotNull VirtualFile getFile() {
        return file;
    }

    @Override
    public void addPropertyChangeListener(@NotNull PropertyChangeListener listener) {
    }

    @Override
    public void removePropertyChangeListener(@NotNull PropertyChangeListener listener) {
    }

    /** Le navigateur, le pont JS, l'alarme et les écouteurs sont des enfants Disposer de l'éditeur : libérés après. */
    @Override
    public void dispose() {
        web.close();
    }
}
