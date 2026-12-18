// Bloc ```openapi : langage et réglages écrits après lui (`clé=valeur`). Sans dépendance : partagé avec les webviews
// des extensions VS Code / IntelliJ (cf. openapi-extension.ts pour la conversion Confluence).

/** Langage du bloc Markdown (`swagger` accepté en alias). */
export const OPENAPI_LANGUAGE = "openapi";
const OPENAPI_LANGUAGES = new Set([OPENAPI_LANGUAGE, "swagger"]);

/** Ex. `isOpenapiLanguage("openapi")` → true */
export const isOpenapiLanguage = (lang: string | undefined): boolean => OPENAPI_LANGUAGES.has((lang ?? "").toLowerCase());

/** Ex. `{"doc-expansion": "list", "supported-submit-methods": "get, post"}` → `doc-expansion=list supported-submit-methods="get, post"` */
export function formatOpenapiOptions(options: Record<string, string>): string {
  return Object.entries(options)
    .map(([k, v]) => (v === "" || /[\s"]/.test(v) ? `${k}="${v.replace(/"/g, "&quot;")}"` : `${k}=${v}`))
    .join(" ");
}

/** Inverse de {@link formatOpenapiOptions}. Ex. `doc-expansion=list url="a b"` → `{"doc-expansion": "list", url: "a b"}` */
export function parseOpenapiOptions(text: string): Record<string, string> {
  const options: Record<string, string> = {};
  for (const m of text.matchAll(/([\w-]+)=(?:"([^"]*)"|(\S+))/g)) {
    options[m[1]] = (m[2] ?? m[3]).replace(/&quot;/g, '"');
  }
  return options;
}
