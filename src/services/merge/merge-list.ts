// Liste des docs en conflit d'un `codoc sync`, posée à la racine des dossiers de travail
// (`.codoc/merge-conflicts/conflits.json`) : l'éditeur de merge codoc (extension VS Code / Kiro) l'ouvre comme
// première page, une ligne par doc. Module pur, partagé avec l'extension.

/** Nom du fichier de liste, à la racine des dossiers de travail. */
export const MERGE_LIST_FILE = 'conflits.json'

export interface MergeListEntry {
  /** Chemin de la doc, relatif au projet. Ex. `docs/guide/install.md` */
  doc: string
  /** Titre (premier H1 de la version locale), s'il y en a un. */
  title?: string
  /** Fichier de merge (`x.merge.md`), relatif au fichier de liste, séparateurs `/`. */
  merge: string
  /** Nombre de conflits à l'ouverture. */
  conflicts: number
}

export interface MergeList {
  docs: MergeListEntry[]
}

/** Premier titre de niveau 1 d'un texte Markdown. Ex. `"# Guide\n…"` → `"Guide"` */
export function firstHeading(markdown: string): string | undefined {
  return /^# +(.+?)\s*#*\s*$/m.exec(markdown)?.[1]
}

/** Lit une liste ; `undefined` si le texte n'en est pas une (fichier vide en cours d'écriture, JSON invalide). */
export function parseMergeList(text: string): MergeList | undefined {
  try {
    const data = JSON.parse(text) as Partial<MergeList>
    if (!Array.isArray(data.docs)) return undefined
    return {
      docs: data.docs.filter(
        (d): d is MergeListEntry => typeof d?.doc === 'string' && typeof d.merge === 'string' && typeof d.conflicts === 'number',
      ),
    }
  } catch {
    return undefined
  }
}
