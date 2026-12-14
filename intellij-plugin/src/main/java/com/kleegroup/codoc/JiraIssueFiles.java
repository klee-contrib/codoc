package com.kleegroup.codoc;

import com.intellij.openapi.editor.Document;
import com.intellij.openapi.fileEditor.FileDocumentManager;
import com.intellij.openapi.vfs.VirtualFile;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.regex.Pattern;

/** Tickets importés par {@code codoc jira pull} : {@code .md} dont le front matter commence par {@code jira:}. */
final class JiraIssueFiles {
    /** Même motif que {@code JIRA_HEAD_RE} (src/services/jira/issue-format.ts, partagé CLI / pages), sur le début du fichier. */
    private static final Pattern HEAD = Pattern.compile("^\\uFEFF?---\\r?\\njira:\\r?\\n");
    private static final int HEAD_CHARS = 32;

    private JiraIssueFiles() {
    }

    static boolean isJiraIssue(VirtualFile file) {
        if (file.isDirectory() || !"md".equalsIgnoreCase(file.getExtension())) return false;
        Document document = FileDocumentManager.getInstance().getCachedDocument(file);
        if (document != null) {
            CharSequence text = document.getImmutableCharSequence();
            return HEAD.matcher(text.subSequence(0, Math.min(HEAD_CHARS, text.length()))).find();
        }
        try (InputStream in = file.getInputStream()) {
            return HEAD.matcher(new String(in.readNBytes(HEAD_CHARS), StandardCharsets.UTF_8)).find();
        } catch (IOException e) {
            return false;
        }
    }
}
