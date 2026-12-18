// Copie les moteurs de diagrammes et Swagger UI à côté du script de la webview (chargés à la demande par src/editor/webview/diagrams.ts).
// Usage : node scripts/copy-diagram-libs.mjs <dossier>   (dist pour VS Code, dist/jetbrains pour IntelliJ)
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, process.argv[2] ?? "dist");
const libs = [
  // Bundle IIFE (définit window.mermaid).
  [join(root, "node_modules/mermaid/dist/mermaid.min.js"), "mermaid.js"],
  // Visualiseur draw.io vendorisé du CLI (Apache 2.0), le même que pour les PNG du pull.
  [join(root, "../assets/drawio-viewer/viewer-static.min.js"), "drawio-viewer.js"],
  // Swagger UI (Apache 2.0), pour les blocs ```openapi : bundle autonome (définit window.SwaggerUIBundle) et sa feuille.
  [join(root, "node_modules/swagger-ui-dist/swagger-ui-bundle.js"), "swagger-ui.js"],
  [join(root, "node_modules/swagger-ui-dist/swagger-ui.css"), "swagger-ui.css"],
];

mkdirSync(out, { recursive: true });
for (const [from, name] of libs) {
  if (!existsSync(from)) {
    console.error(`copy-diagram-libs : ${from} introuvable (npm install ?)`);
    process.exit(1);
  }
  copyFileSync(from, join(out, name));
}
