// Génère, depuis le catalogue de composants codoc, les contributions statiques de l'extension :
// commandes, sous-menu contextuel « Codoc » et snippets. À relancer (npm run generate) quand le catalogue change.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { CODOC_COMPONENTS, COMPONENT_CATEGORIES } from "../../src/services/conversion/shared/component-catalog.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MARKDOWN = "editorLangId == markdown";
const SUBMENU = "codoc.context";

const commandId = (id: string) => `codoc.insert.${id}`;
const plain = (md: string) => md.replace(/`/g, "");

const contributes = {
  commands: [
    { command: "codoc.insertComponent", title: "Insérer un composant…", category: "Codoc" },
    ...CODOC_COMPONENTS.map((c) => ({ command: commandId(c.id), title: `Insérer ${c.label}`, category: "Codoc" })),
  ],
  submenus: [{ id: SUBMENU, label: "Codoc" }],
  menus: {
    "editor/context": [{ submenu: SUBMENU, when: MARKDOWN, group: "1_codoc" }],
    [SUBMENU]: [
      { command: "codoc.insertComponent", group: "0_all" },
      ...CODOC_COMPONENTS.map((c) => ({
        command: commandId(c.id),
        group: `${COMPONENT_CATEGORIES.indexOf(c.category) + 1}_${c.category}@${CODOC_COMPONENTS.indexOf(c)}`,
      })),
    ],
    commandPalette: [
      { command: "codoc.insertComponent", when: MARKDOWN },
      ...CODOC_COMPONENTS.map((c) => ({ command: commandId(c.id), when: MARKDOWN })),
    ],
  },
  snippets: [{ language: "markdown", path: "./snippets/codoc.code-snippets" }],
};

const snippets = Object.fromEntries(
  CODOC_COMPONENTS.map((c) => [
    `Codoc : ${c.label}`,
    { prefix: [`codoc-${c.id}`], body: c.body, description: `${plain(c.confluence)} - ${plain(c.description)}` },
  ]),
);

const manifestPath = resolve(root, "package.json");
const manifest = JSON.parse(readFileSync(manifestPath, "utf-8"));
manifest.contributes = contributes;
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

mkdirSync(resolve(root, "snippets"), { recursive: true });
writeFileSync(resolve(root, "snippets/codoc.code-snippets"), `${JSON.stringify(snippets, null, 2)}\n`);

console.log(`${CODOC_COMPONENTS.length} composants → package.json (contributes) + snippets/codoc.code-snippets`);
