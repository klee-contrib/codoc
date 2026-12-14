package com.kleegroup.codoc;

import com.intellij.openapi.vfs.VirtualFile;

/**
 * Fichiers de l'éditeur de merge de {@code codoc sync}, dans {@code .codoc/merge-conflicts/} : un fichier à marqueurs
 * diff3 par doc ({@code <doc>.merge.md}) et la liste des docs en conflit ({@code conflits.json}, cf.
 * src/services/merge/merge-list.ts).
 */
final class MergeFiles {
    static final String LIST_FILE = "conflits.json";

    private MergeFiles() {
    }

    static boolean isMergeFile(VirtualFile file) {
        return !file.isDirectory() && file.getName().toLowerCase().endsWith(".merge.md") && conflictsDir(file) != null;
    }

    static boolean isMergeList(VirtualFile file) {
        VirtualFile parent = file.getParent();
        return !file.isDirectory() && LIST_FILE.equals(file.getName()) && parent != null && isConflictsDir(parent);
    }

    /** Liste des docs en conflit du sync en cours pour un fichier de merge, si elle existe. */
    static VirtualFile listOf(VirtualFile mergeFile) {
        VirtualFile dir = conflictsDir(mergeFile);
        if (dir == null) return null;
        VirtualFile list = dir.findChild(LIST_FILE);
        return list != null && list.isValid() ? list : null;
    }

    /** Nom de la doc d'un fichier de merge. Ex. `2eme page.merge.md` → `2eme page` */
    static String docName(VirtualFile mergeFile) {
        String name = mergeFile.getName();
        return name.toLowerCase().endsWith(".merge.md") ? name.substring(0, name.length() - ".merge.md".length()) : name;
    }

    private static VirtualFile conflictsDir(VirtualFile file) {
        for (VirtualFile dir = file.getParent(); dir != null; dir = dir.getParent()) {
            if (isConflictsDir(dir)) return dir;
        }
        return null;
    }

    private static boolean isConflictsDir(VirtualFile dir) {
        VirtualFile parent = dir.getParent();
        return "merge-conflicts".equals(dir.getName()) && parent != null && ".codoc".equals(parent.getName());
    }
}
