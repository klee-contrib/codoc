package com.kleegroup.codoc;

import com.intellij.openapi.application.WriteIntentReadAction;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.ui.WindowWrapper;
import com.intellij.openapi.ui.WindowWrapperBuilder;
import com.intellij.openapi.util.Disposer;
import com.intellij.openapi.vfs.VirtualFile;
import com.intellij.openapi.wm.WindowManager;
import com.intellij.util.ui.JBUI;

import java.awt.Component;
import java.awt.Window;
import java.awt.event.WindowAdapter;
import java.awt.event.WindowEvent;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.BooleanSupplier;
import java.util.function.Predicate;

/**
 * Fenêtres de merge codoc, à part de l'IDE comme celles de l'outil de merge d'IntelliJ : la liste des docs en conflit
 * ({@code conflits.json}) et une fenêtre de merge par doc ({@code x.merge.md}). Une seule fenêtre par fichier, sur
 * l'EDT. Fenêtres non modales rattachées à l'IDE (la liste) ou à la liste (un merge) : elles restent devant, même
 * quand l'IDE reprend la main (« Texte », ouverture en ligne de commande).
 */
final class CodocMergeWindows {
    private record Entry(WindowWrapper wrapper, CodocPageView view) {
    }

    private static final Map<VirtualFile, Entry> OPEN = new HashMap<>();
    /** Fichiers dont la fenêtre est fermée par le code : sa confirmation de fermeture est sautée. */
    private static final Map<VirtualFile, Boolean> CLOSING = new HashMap<>();

    private CodocMergeWindows() {
    }

    static boolean isOpen(VirtualFile file) {
        return OPEN.containsKey(file);
    }

    /** Affiche la fenêtre du fichier (liste ou merge), créée au besoin. */
    static void show(Project project, VirtualFile file) {
        Entry entry = OPEN.get(file);
        if (entry != null) {
            toFront(entry);
            return;
        }
        boolean list = MergeFiles.isMergeList(file);
        CodocPageView view = list ? new CodocMergeListView(project, file) : new CodocMergeView(project, file);
        BooleanSupplier canClose = view instanceof CodocMergeListView l ? l::closeRequested : () -> true;
        Entry listEntry = list ? null : OPEN.get(MergeFiles.listOf(file));
        Component parent = listEntry != null && listEntry.wrapper().getWindow() != null
                ? listEntry.wrapper().getWindow() : WindowManager.getInstance().getFrame(project);
        WindowWrapper wrapper = new WindowWrapperBuilder(WindowWrapper.Mode.NON_MODAL, view.getComponent())
                .setProject(project)
                .setParent(parent)
                .setMaximizable(true)
                .setTitle(list ? "Codoc : docs en conflit" : "Codoc : merge de " + MergeFiles.docName(file))
                .setDimensionServiceKey(list ? "codoc.merge.list" : "codoc.merge.doc")
                .setInitialSize(list ? JBUI.size(960, 620) : JBUI.size(1500, 900))
                .setPreferredFocusedComponent(view.getComponent())
                // Bouton de fermeture : hors verrou d'écriture, requis pour enregistrer les documents.
                .setOnCloseHandler(() -> CLOSING.containsKey(file)
                        || WriteIntentReadAction.compute(canClose::getAsBoolean))
                .build();
        Disposer.register(wrapper, view);
        Disposer.register(wrapper, () -> {
            OPEN.remove(file);
            CLOSING.remove(file);
        });
        OPEN.put(file, new Entry(wrapper, view));
        wrapper.show();
        // Fenêtre fermée sans être libérée (selon l'implémentation) : libérée ici, la page et l'entrée avec.
        Window window = wrapper.getWindow();
        if (view instanceof CodocMergeView merge) merge.installShortcuts(window);
        if (window != null) {
            window.addWindowListener(new WindowAdapter() {
                @Override
                public void windowClosed(WindowEvent e) {
                    if (!wrapper.isDisposed()) Disposer.dispose(wrapper);
                }
            });
        }
    }

    /** Ferme la fenêtre du fichier, sans confirmation. */
    static void close(VirtualFile file) {
        Entry entry = OPEN.get(file);
        if (entry == null || CLOSING.containsKey(file)) return;
        CLOSING.put(file, true);
        entry.wrapper().close();
        // Selon l'implémentation, la fermeture ne libère pas toujours la fenêtre.
        if (!entry.wrapper().isDisposed()) Disposer.dispose(entry.wrapper());
    }

    /** Ferme les fenêtres des fichiers retenus, sans confirmation. */
    static void closeWhere(Predicate<VirtualFile> filter) {
        for (VirtualFile f : List.copyOf(OPEN.keySet())) {
            if (filter.test(f)) close(f);
        }
    }

    /** Fenêtre du fichier en cours de fermeture (par l'utilisateur) : un {@link #close} en retour ne fait rien. */
    static void markClosing(VirtualFile file) {
        if (OPEN.containsKey(file)) CLOSING.put(file, true);
    }

    /** Ramène la fenêtre du fichier au premier plan, si elle est ouverte. */
    static void toFront(VirtualFile file) {
        Entry entry = OPEN.get(file);
        if (entry != null) toFront(entry);
    }

    private static void toFront(Entry entry) {
        Window window = entry.wrapper().getWindow();
        if (window == null) return;
        if (window instanceof java.awt.Frame frame && (frame.getExtendedState() & java.awt.Frame.ICONIFIED) != 0) {
            frame.setExtendedState(frame.getExtendedState() & ~java.awt.Frame.ICONIFIED);
        }
        window.toFront();
        window.requestFocus();
    }
}
