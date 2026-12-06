// Éléments proposés par le bouton « + » de l'éditeur visuel : blocs Markdown de base et composants codoc
// (catalogue partagé), développés avec leurs valeurs par défaut.
import { CODOC_COMPONENTS, expandSnippet } from "../../../src/editor-support/component-catalog.js";
import type { PaletteItem } from "./protocol.js";

const BASIC: PaletteItem[] = [
  { id: "paragraph", category: "Texte", label: "Paragraphe", description: "Texte simple", text: "Nouveau paragraphe", block: true },
  { id: "h1", category: "Texte", label: "Titre 1", description: "# Titre", text: "# Titre", block: true },
  { id: "h2", category: "Texte", label: "Titre 2", description: "## Titre", text: "## Titre", block: true },
  { id: "h3", category: "Texte", label: "Titre 3", description: "### Titre", text: "### Titre", block: true },
  { id: "bullets", category: "Texte", label: "Liste à puces", description: "- élément", text: "- Élément 1\n- Élément 2", block: true },
  { id: "numbers", category: "Texte", label: "Liste numérotée", description: "1. élément", text: "1. Élément 1\n2. Élément 2", block: true },
  {
    id: "table",
    category: "Texte",
    label: "Tableau",
    description: "Tableau 3 colonnes, éditable en place",
    text: "| Colonne 1 | Colonne 2 | Colonne 3 |\n| --------- | --------- | --------- |\n|           |           |           |\n|           |           |           |",
    block: true,
  },
  { id: "hr", category: "Texte", label: "Séparateur", description: "---", text: "---", block: true },
];

function snippetVariables(now = new Date()): Record<string, string> {
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    CURRENT_YEAR: String(now.getFullYear()),
    CURRENT_MONTH: pad(now.getMonth() + 1),
    CURRENT_DATE: pad(now.getDate()),
  };
}

export function paletteItems(now?: Date): PaletteItem[] {
  const variables = snippetVariables(now);
  return [
    ...BASIC,
    ...CODOC_COMPONENTS.map((c) => ({
      id: c.id,
      category: c.category,
      label: c.label,
      description: c.confluence.replace(/`/g, ""),
      text: expandSnippet(c.body.join("\n"), variables),
      block: c.block,
    })),
  ];
}
