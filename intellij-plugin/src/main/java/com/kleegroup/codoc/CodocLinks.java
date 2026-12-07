package com.kleegroup.codoc;

import com.intellij.ide.BrowserUtil;
import com.intellij.openapi.fileEditor.FileEditorManager;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.vfs.VirtualFile;

import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;

/** Liens cliqués dans une page codoc (éditeur visuel, vue Jira). */
final class CodocLinks {
    private CodocLinks() {
    }

    /**
     * {@code http(s)}/{@code mailto} → navigateur ; chemin relatif à {@code from} → fichier ouvert dans l'IDE (un
     * {@code .md} dans sa vue codoc : vue Jira pour un ticket, éditeur visuel sinon) ; ancre et autres schémas ignorés.
     */
    static void open(Project project, VirtualFile from, String href) {
        if (href.matches("(?i)^(https?|mailto):.*")) {
            BrowserUtil.browse(href);
            return;
        }
        if (href.isEmpty() || href.startsWith("#") || href.matches("(?i)^[a-z][\\w+.-]*:.*")) return;
        String path = href.replaceFirst("[#?].*$", "");
        try {
            path = URLDecoder.decode(path.replace("+", "%2B"), StandardCharsets.UTF_8);
        } catch (IllegalArgumentException ignored) {
            // lien laissé tel quel
        }
        VirtualFile parent = from.getParent();
        VirtualFile target = parent == null ? null : parent.findFileByRelativePath(path);
        if (target == null || target.isDirectory()) return;
        FileEditorManager manager = FileEditorManager.getInstance(project);
        manager.openFile(target, true);
        if (!"md".equalsIgnoreCase(target.getExtension())) return;
        manager.setSelectedEditor(target, JiraIssueFiles.isJiraIssue(target)
                ? CodocJiraEditorProvider.EDITOR_TYPE_ID
                : CodocEditorProvider.EDITOR_TYPE_ID);
    }
}
