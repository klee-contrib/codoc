package com.kleegroup.codoc;

import com.intellij.openapi.application.ApplicationManager;
import com.intellij.openapi.fileEditor.FileEditor;
import com.intellij.openapi.fileEditor.FileEditorState;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.util.UserDataHolderBase;
import com.intellij.openapi.vfs.VirtualFile;
import com.intellij.ui.components.JBLabel;
import com.intellij.util.ui.JBUI;
import com.intellij.util.ui.UIUtil;
import org.jetbrains.annotations.NotNull;

import javax.swing.Box;
import javax.swing.BoxLayout;
import javax.swing.JButton;
import javax.swing.JComponent;
import javax.swing.JPanel;
import java.awt.Component;
import java.awt.GridBagLayout;
import java.beans.PropertyChangeListener;

/**
 * Onglet « Codoc » de {@code conflits.json} et des {@code x.merge.md} : à l'ouverture du fichier ({@code idea --wait}),
 * ouvre sa fenêtre de merge ({@link CodocMergeWindows}) et propose de la réafficher. Fermer l'onglet de la liste ferme
 * ses fenêtres : {@code idea --wait} rend alors la main à codoc sync.
 */
final class CodocMergeLauncher extends UserDataHolderBase implements FileEditor {
    private final VirtualFile file;
    private final boolean list;
    private final JComponent component;

    CodocMergeLauncher(Project project, VirtualFile file) {
        this.file = file;
        this.list = MergeFiles.isMergeList(file);
        JBLabel label = new JBLabel(list
                ? "Les docs en conflit de codoc sync sont ouvertes dans une fenêtre dédiée."
                : "Le merge de cette doc est ouvert dans une fenêtre dédiée.");
        label.setForeground(UIUtil.getContextHelpForeground());
        JButton show = new JButton("Afficher la fenêtre");
        show.addActionListener(e -> CodocMergeWindows.show(project, file));
        JPanel box = new JPanel();
        box.setLayout(new BoxLayout(box, BoxLayout.Y_AXIS));
        label.setAlignmentX(Component.CENTER_ALIGNMENT);
        show.setAlignmentX(Component.CENTER_ALIGNMENT);
        box.add(label);
        box.add(Box.createVerticalStrut(JBUI.scale(12)));
        box.add(show);
        component = new JPanel(new GridBagLayout());
        component.add(box);
        // Fenêtre déjà ouverte (ex. « Voir le source » depuis le merge) : laissée où elle est.
        if (!CodocMergeWindows.isOpen(file)) {
            ApplicationManager.getApplication().invokeLater(() -> CodocMergeWindows.show(project, file),
                    o -> project.isDisposed() || !file.isValid());
        }
    }

    @Override
    public @NotNull JComponent getComponent() {
        return component;
    }

    @Override
    public JComponent getPreferredFocusedComponent() {
        return null;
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

    /** Onglet de la liste fermé : le sync reprend, ses fenêtres n'ont plus lieu d'être. */
    @Override
    public void dispose() {
        if (list) CodocMergeListView.closeWindows(file);
    }
}
