package com.kleegroup.codoc;

import com.intellij.ide.ui.LafManagerListener;
import com.intellij.openapi.application.ApplicationManager;
import com.intellij.openapi.diagnostic.Logger;
import com.intellij.openapi.editor.Document;
import com.intellij.openapi.editor.event.DocumentEvent;
import com.intellij.openapi.editor.event.DocumentListener;
import com.intellij.openapi.fileEditor.FileDocumentManager;
import com.intellij.openapi.fileEditor.FileEditor;
import com.intellij.openapi.fileEditor.FileEditorManager;
import com.intellij.openapi.fileEditor.FileEditorState;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.util.Disposer;
import com.intellij.openapi.util.UserDataHolderBase;
import com.intellij.openapi.vfs.VirtualFile;
import com.intellij.ui.jcef.JBCefBrowser;
import com.intellij.ui.jcef.JBCefBrowserBase;
import com.intellij.ui.jcef.JBCefJSQuery;
import com.intellij.util.Alarm;
import org.cef.browser.CefBrowser;
import org.cef.browser.CefFrame;
import org.cef.handler.CefLoadHandlerAdapter;
import org.jetbrains.annotations.NotNull;

import javax.swing.JComponent;
import java.beans.PropertyChangeListener;
import java.nio.file.Path;
import java.util.Map;

/**
 * Vue Jira (lecture seule) d'un ticket importé par {@code codoc jira pull} : page JCEF partagée avec l'extension
 * VS Code, qui fait le rendu ; ici on lui pousse le texte du document et on traite ses clics (source, liens).
 */
final class CodocJiraView extends UserDataHolderBase implements FileEditor {
    private static final Logger LOG = Logger.getInstance(CodocJiraView.class);

    private final Project project;
    private final VirtualFile file;
    private final Document document;
    private final JBCefBrowser browser;
    private final JBCefJSQuery query;
    private final Alarm alarm = new Alarm(Alarm.ThreadToUse.SWING_THREAD, this);
    private boolean ready;
    /** Vue fermée : messages de la page et rafraîchissements encore en file ignorés. */
    private volatile boolean disposed;

    CodocJiraView(Project project, VirtualFile file) {
        this.project = project;
        this.file = file;
        this.document = FileDocumentManager.getInstance().getDocument(file);
        // Page chargée seulement une fois le pont (JSQuery) et le load handler en place : aucun message perdu.
        this.browser = JBCefBrowser.createBuilder().build();
        this.query = JBCefJSQuery.create((JBCefBrowserBase) browser);
        Disposer.register(this, browser);
        Disposer.register(this, query);

        query.addHandler(json -> {
            if (!disposed) {
                ApplicationManager.getApplication().invokeLater(() -> onMessage(json),
                        o -> disposed || project.isDisposed());
            }
            return null;
        });
        browser.getJBCefClient().addLoadHandler(new CefLoadHandlerAdapter() {
            @Override
            public void onLoadEnd(CefBrowser cef, CefFrame frame, int status) {
                if (!frame.isMain()) return;
                js("window.codocBridge=function(json){" + query.inject("json") + "};"
                        + "window.codocBridgeReady&&window.codocBridgeReady();");
            }
        }, browser.getCefBrowser());

        if (document != null) {
            document.addDocumentListener(new DocumentListener() {
                @Override
                public void documentChanged(@NotNull DocumentEvent event) {
                    alarm.cancelAllRequests();
                    alarm.addRequest(CodocJiraView.this::pushText, 200);
                }
            }, this);
        }
        ApplicationManager.getApplication().getMessageBus().connect(this)
                .subscribe(LafManagerListener.TOPIC, (LafManagerListener) source -> {
                    if (ready) js("codocHost.init({css:" + Json.quote(ThemeCss.css()) + "})");
                });
        browser.loadURL(WebviewAssets.jiraUrl());
    }

    private void onMessage(String json) {
        if (disposed || project.isDisposed()) return;
        Object parsed;
        try {
            parsed = Json.parse(json);
        } catch (RuntimeException e) {
            LOG.warn("Message codoc illisible : " + json, e);
            return;
        }
        if (!(parsed instanceof Map<?, ?> message)) return;
        switch (String.valueOf(message.get("type"))) {
            case "ready" -> {
                ready = true;
                VirtualFile parent = file.getParent();
                String base = parent == null ? "" : Path.of(parent.getPath()).toUri().toString();
                if (!base.endsWith("/")) base += "/";
                js("codocHost.init({base:" + Json.quote(base) + ",css:" + Json.quote(ThemeCss.css()) + "})");
                pushText();
            }
            case "openSource" -> FileEditorManager.getInstance(project).setSelectedEditor(file, "text-editor");
            case "openLink" -> CodocLinks.open(project, file, String.valueOf(message.get("href")));
            default -> {
            }
        }
    }

    private void pushText() {
        if (disposed || !ready || document == null) return;
        js("codocHost.setText(" + Json.quote(document.getText()) + ",0)");
    }

    private void js(String code) {
        if (disposed) return;
        CefBrowser cef = browser.getCefBrowser();
        cef.executeJavaScript(code, cef.getURL(), 0);
    }

    // ── FileEditor ───────────────────────────────────────────────────────────────────────────────────────────────

    @Override
    public @NotNull JComponent getComponent() {
        return browser.getComponent();
    }

    @Override
    public JComponent getPreferredFocusedComponent() {
        return browser.getComponent();
    }

    @Override
    public @NotNull String getName() {
        return "Jira";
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

    /** Le navigateur, le pont JS, l'alarme et les écouteurs sont des enfants Disposer de la vue : libérés après. */
    @Override
    public void dispose() {
        disposed = true;
        ready = false;
    }
}
