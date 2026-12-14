package com.kleegroup.codoc;

import com.intellij.openapi.diagnostic.Logger;
import com.intellij.openapi.editor.Document;
import com.intellij.openapi.editor.EditorFactory;
import com.intellij.openapi.editor.event.DocumentEvent;
import com.intellij.openapi.editor.event.DocumentListener;
import com.intellij.openapi.fileEditor.FileDocumentManager;
import com.intellij.openapi.fileEditor.FileEditorManager;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.vfs.LocalFileSystem;
import com.intellij.openapi.vfs.VirtualFile;
import com.intellij.util.Alarm;
import org.jetbrains.annotations.NotNull;

import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * Première page de l'éditeur de merge codoc : {@code codoc sync} écrit {@code .codoc/merge-conflicts/conflits.json} (une
 * entrée par doc en conflit) et attend sa fermeture ({@code idea --wait conflits.json}). Double-clic sur une doc : son
 * merge s'ouvre dans sa fenêtre ({@link CodocMergeView}) ; « Terminer » (ou fermer la fenêtre) ferme tout et le sync
 * reprend.
 */
final class CodocMergeListView extends CodocPageView {
    private static final Logger LOG = Logger.getInstance(CodocMergeListView.class);
    /** Marqueur de début de conflit diff3 : la doc en a encore. */
    private static final Pattern CONFLICT = Pattern.compile("(?m)^<{7}(?: |$)");

    private record Item(String doc, String title, int conflicts, VirtualFile merge, Document document) {
    }

    private final Document list;
    private final Alarm alarm = new Alarm(Alarm.ThreadToUse.SWING_THREAD, this);
    private List<Item> items = List.of();

    CodocMergeListView(Project project, VirtualFile file) {
        super(project, file);
        this.list = FileDocumentManager.getInstance().getDocument(file);
        // Fichiers de merge modifiés (éditeur de merge, texte) ou liste réécrite : lignes recalculées.
        EditorFactory.getInstance().getEventMulticaster().addDocumentListener(new DocumentListener() {
            @Override
            public void documentChanged(@NotNull DocumentEvent event) {
                Document changed = event.getDocument();
                if (changed == list || items.stream().anyMatch(i -> i.document() == changed)) {
                    alarm.cancelAllRequests();
                    alarm.addRequest(CodocMergeListView.this::pushItems, 150);
                }
            }
        }, this);
        load(WebviewAssets.mergeListUrl());
    }

    @Override
    protected void onMessage(String type, Map<?, ?> message) {
        Item item = itemAt(intOf(message.get("index")));
        switch (type) {
            case "ready" -> {
                markReady();
                js("codocHost.init({" + themeOptions() + "})");
                pushItems();
            }
            case "open" -> {
                if (item != null && item.merge() != null) CodocMergeWindows.show(project, item.merge());
            }
            case "write" -> {
                if (item != null && item.document() != null && message.get("text") instanceof String text) {
                    writeDocument(item.document(), text);
                }
            }
            case "finish" -> finish(intOf(message.get("left")));
            default -> {
            }
        }
    }

    private Item itemAt(int index) {
        return index >= 0 && index < items.size() ? items.get(index) : null;
    }

    /** Relit la liste et pousse chaque doc avec le texte actuel de son fichier de merge. */
    private void pushItems() {
        if (isDisposed() || !isReady()) return;
        items = readItems();
        StringBuilder json = new StringBuilder("[");
        for (Item item : items) {
            if (json.length() > 1) json.append(',');
            json.append("{\"doc\":").append(Json.quote(item.doc()))
                    .append(",\"title\":").append(item.title() == null ? "null" : Json.quote(item.title()))
                    .append(",\"conflicts\":").append(item.conflicts())
                    .append(",\"text\":").append(item.document() == null ? "null" : Json.quote(item.document().getText()))
                    .append('}');
        }
        js("codocHost.setItems(" + json.append(']') + ")");
    }

    private List<Item> readItems() {
        List<Item> result = new ArrayList<>();
        VirtualFile dir = file.getParent();
        if (list == null || dir == null) return result;
        Object parsed;
        try {
            parsed = Json.parse(list.getText());
        } catch (RuntimeException e) {
            LOG.warn("Liste des docs en conflit illisible : " + file.getPath(), e);
            return result;
        }
        if (!(parsed instanceof Map<?, ?> root) || !(root.get("docs") instanceof List<?> docs)) return result;
        for (Object entry : docs) {
            if (!(entry instanceof Map<?, ?> e) || !(e.get("doc") instanceof String doc)
                    || !(e.get("merge") instanceof String merge)) continue;
            String title = e.get("title") instanceof String t ? t : null;
            // Fichiers écrits par le sync juste avant l'ouverture : rafraîchis dans le VFS au besoin.
            VirtualFile mergeFile = LocalFileSystem.getInstance()
                    .refreshAndFindFileByNioFile(Path.of(dir.getPath()).resolve(merge).normalize());
            Document document = mergeFile == null ? null : FileDocumentManager.getInstance().getDocument(mergeFile);
            result.add(new Item(doc, title, Math.max(0, intOf(e.get("conflicts"))), mergeFile, document));
        }
        return result;
    }

    /** « Terminer » : enregistre les merges, ferme les fenêtres et la liste ; {@code idea --wait} rend la main au sync. */
    private void finish(int left) {
        if (left > 0 && !confirm(remaining(left))) return;
        saveAll();
        FileEditorManager.getInstance(project).closeFile(file);
        closeWindows(file);
    }

    /** Fenêtre de la liste fermée par l'utilisateur : comme « Terminer ». Faux : la fenêtre reste ouverte. */
    boolean closeRequested() {
        long left = items.stream()
                .filter(i -> i.document() == null || CONFLICT.matcher(i.document().getText()).find()).count();
        if (left > 0 && !confirm(remaining((int) left))) return false;
        saveAll(); // sous verrou d'écriture : cf. CodocMergeWindows
        CodocMergeWindows.markClosing(file);
        CodocMergeWindows.closeWhere(f -> file.equals(MergeFiles.listOf(f)));
        FileEditorManager.getInstance(project).closeFile(file);
        return true;
    }

    /** Ferme la fenêtre de la liste et celles des merges de ses docs. */
    static void closeWindows(VirtualFile listFile) {
        CodocMergeWindows.closeWhere(f -> !f.equals(listFile) && listFile.equals(MergeFiles.listOf(f)));
        CodocMergeWindows.close(listFile);
    }

    private static String remaining(int left) {
        return left + (left > 1 ? " docs encore en conflit" : " doc encore en conflit")
                + " : codoc sync vous demandera quoi en faire.";
    }

    private void saveAll() {
        FileDocumentManager documents = FileDocumentManager.getInstance();
        for (Item item : items) {
            if (item.document() != null) documents.saveDocument(item.document());
        }
    }
}
