// Réglages d'un bloc ```openapi (noms de l'extension Confluence) → configuration Swagger UI. Sans DOM : testable.

/** Réglages du bloc (noms de l'extension Confluence) → configuration Swagger UI. */
export function swaggerConfig(options: Record<string, string>): Record<string, unknown> {
  const bool = (k: string) => options[k] === "true";
  const int = (k: string, fallback?: number) => (options[k] && Number.isFinite(Number(options[k])) ? Number(options[k]) : fallback);
  const sorter = (k: string, allowed: string[]) => (allowed.includes(options[k]) ? options[k] : undefined);
  return {
    docExpansion: sorter("doc-expansion", ["list", "full", "none"]) ?? "none",
    defaultModelRendering: sorter("default-model-rendering", ["example", "model"]) ?? "example",
    defaultModelExpandDepth: int("default-model-expand-depth", 2),
    defaultModelsExpandDepth: int("default-models-expand-depth", 2),
    displayOperationId: bool("display-operation-id"),
    displayRequestDuration: bool("display-request-duration"),
    showExtensions: bool("show-extensions"),
    showCommonExtensions: bool("show-common-extensions"),
    filter: options.filter ? options.filter : false,
    maxDisplayedTags: int("max-displayed-tags"),
    tagsSorter: sorter("tags-sorter", ["alpha"]),
    operationsSorter: sorter("operations-sorter", ["alpha", "method"]),
    // Hors ligne : pas d'appel de l'API depuis l'éditeur, pas de validateur en ligne, pas de lien profond.
    supportedSubmitMethods: [],
    validatorUrl: null,
    deepLinking: false,
    queryConfigEnabled: false,
  };
}
