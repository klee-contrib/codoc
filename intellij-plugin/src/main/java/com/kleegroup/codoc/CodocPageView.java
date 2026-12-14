package com.kleegroup.codoc;

import com.intellij.openapi.command.WriteCommandAction;
import com.intellij.openapi.diagnostic.Logger;
import com.intellij.openapi.Disposable;
import com.intellij.openapi.editor.Document;
import com.intellij.openapi.fileEditor.FileDocumentManager;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.ui.MessageDialogBuilder;
import com.intellij.openapi.ui.Messages;
import com.intellij.openapi.vfs.VirtualFile;

import javax.swing.JComponent;
import java.util.Map;

/**
 * Page JCEF de merge de codoc sync (liste et merge trois colonnes), partagée avec l'extension VS Code et affichée dans
 * une fenêtre dédiée ({@link CodocMergeWindows}) : pont page → Java ({@link CodocBrowser}), thème de l'IDE,
 * écriture des documents.
 */
abstract class CodocPageView implements Disposable {
    private static final Logger LOG = Logger.getInstance(CodocPageView.class);

    protected final Project project;
    protected final VirtualFile file;
    private final CodocBrowser web;

    CodocPageView(Project project, VirtualFile file) {
        this.project = project;
        this.file = file;
        this.web = new CodocBrowser(this, project, this::receive);
    }

    /** À appeler en fin de constructeur de la sous-classe : ses champs sont alors initialisés. */
    protected final void load(String url) {
        web.load(url);
    }

    /** Message de la page (sur l'EDT, vue ouverte). */
    protected abstract void onMessage(String type, Map<?, ?> message);

    private void receive(String json) {
        if (web.disposed || project.isDisposed()) return;
        Object parsed;
        try {
            parsed = Json.parse(json);
        } catch (RuntimeException e) {
            LOG.warn("Message codoc illisible : " + json, e);
            return;
        }
        if (parsed instanceof Map<?, ?> message) onMessage(String.valueOf(message.get("type")), message);
    }

    /** Options {@code codocHost.init} du thème : variables CSS de l'IDE et thème sombre ou non. */
    protected static String themeOptions() {
        return CodocBrowser.themeOptions();
    }

    protected static int intOf(Object value) {
        return value instanceof Number n ? n.intValue() : -1;
    }

    /** Remplace le texte du document (annulable) et l'enregistre : codoc sync relit le fichier. */
    protected final void writeDocument(Document document, String text) {
        if (document.getText().equals(text)) return;
        WriteCommandAction.runWriteCommandAction(project, "Codoc : merge", null, () -> document.setText(text));
        FileDocumentManager.getInstance().saveDocument(document);
    }

    /** Confirmation dans la fenêtre de la page (et non derrière, sur la fenêtre de l'IDE). */
    protected final boolean confirm(String message) {
        return MessageDialogBuilder.okCancel("Codoc", message).yesText("Terminer quand même").noText("Annuler")
                .icon(Messages.getWarningIcon()).ask(getComponent());
    }

    protected final void js(String code) {
        web.js(code);
    }

    /** La page a envoyé {@code ready}. */
    protected final void markReady() {
        web.ready = true;
    }

    protected final boolean isReady() {
        return web.ready;
    }

    protected final boolean isDisposed() {
        return web.disposed;
    }

    JComponent getComponent() {
        return web.getComponent();
    }

    /** Le navigateur, le pont JS et les écouteurs sont des enfants Disposer de la vue : libérés après. */
    @Override
    public void dispose() {
        web.close();
    }
}
