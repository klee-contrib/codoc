// Blocs ```openapi (extension Confluence « Open API (Swagger) Integration ») rendus par Swagger UI, comme dans la page
// Confluence : bibliothèque embarquée (swagger-ui.js / swagger-ui.css à côté de webview.js), chargée à la demande, sans
// accès réseau (« Try it out » masqué, pas de validateur en ligne, définition distante non chargée).
// La carte rendue par codoc-markdown-it.ts porte la définition (repliée) et les réglages ; Swagger UI la remplace.
// Une vue par définition et réglages, gardée d'un rendu à l'autre : sections dépliées conservées pendant l'édition.
import { docEl, h } from "./dom.js";
import { loadLib, loadStyle } from "./libs.js";
import { swaggerConfig } from "../swagger-config.js";

interface SwaggerUi {
  specActions: { updateSpec(spec: string): void };
}
type SwaggerUiBundle = (config: Record<string, unknown>) => SwaggerUi;

let bundle: Promise<SwaggerUiBundle> | undefined;
/** Vues de la page, par clé (réglages + définition) ; réutilisées au rendu suivant. */
let views = new Map<string, HTMLElement[]>();

function loadSwagger(): Promise<SwaggerUiBundle> {
  bundle ??= Promise.all([loadStyle("swagger-ui.css"), loadLib("swagger-ui.js")]).then(() => {
    const ctor = (window as unknown as { SwaggerUIBundle?: SwaggerUiBundle }).SwaggerUIBundle;
    if (!ctor) throw new Error("swagger-ui.js n'a pas défini SwaggerUIBundle");
    return ctor;
  });
  return bundle;
}

function parseOptions(json: string | undefined): Record<string, string> {
  try {
    const value = JSON.parse(json ?? "{}") as unknown;
    return value && typeof value === "object" ? (value as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function createView(source: string, options: Record<string, string>): HTMLElement {
  const view = h("div", { className: "codoc-swagger" });
  if (options["source-type"] === "url") {
    view.append(h("div", { className: "codoc-swagger-note", textContent: `Définition distante non chargée dans l'éditeur : ${options.url ?? ""}` }));
    return view;
  }
  if (!source.trim()) {
    view.append(h("div", { className: "codoc-swagger-note", textContent: "Définition OpenAPI vide." }));
    return view;
  }
  const loading = h("div", { className: "codoc-swagger-note", textContent: "Chargement de Swagger UI…" });
  const root = h("div");
  view.append(loading, root);
  loadSwagger().then(
    (SwaggerUIBundle) => {
      loading.remove();
      // Pas d'option `url` (même vide) : Swagger UI tenterait de la télécharger et remplacerait la définition.
      const ui = SwaggerUIBundle({ domNode: root, ...swaggerConfig(options) });
      ui.specActions.updateSpec(source);
    },
    (e: unknown) => {
      loading.className = "codoc-diagram-error";
      loading.textContent = `Swagger non rendu : ${e instanceof Error ? e.message : String(e)}`;
    },
  );
  return view;
}

/** Monte Swagger UI dans les cartes ```openapi de `root` ; `keep` : vues de la page, réutilisées d'un rendu à l'autre. */
export function renderSwaggerIn(root: ParentNode, keep = false): void {
  const next = new Map<string, HTMLElement[]>();
  for (const card of root.querySelectorAll<HTMLElement>(".codoc-openapi")) {
    const source = card.querySelector(".codoc-openapi-source code")?.textContent ?? "";
    const optionsJson = card.dataset.openapiOptions ?? "{}";
    const key = `${optionsJson}\n${source}`;
    const view = (keep ? views.get(key)?.shift() : undefined) ?? createView(source, parseOptions(optionsJson));
    for (const el of card.querySelectorAll<HTMLElement>(".codoc-openapi-source, .codoc-openapi-settings")) el.hidden = true;
    card.classList.add("codoc-openapi-rendered");
    card.append(view);
    if (keep) next.set(key, [...(next.get(key) ?? []), view]);
  }
  if (keep) views = next;
}

/** Après chaque rendu de la page (render.ts). */
export const renderSwagger = (): void => renderSwaggerIn(docEl, true);
