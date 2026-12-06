export function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

// Titre Confluence → nom de dossier local lisible (casse, accents et espaces gardés) : seuls les caractères
// interdits sur Windows/Unix sont remplacés, et les points/espaces de fin (refusés par Windows) retirés.
// Ex. `dirName("Front-end / Back office : écrans")` → `"Front-end - Back office - écrans"`
export function dirName(title: string): string {
  const name = [...title]
    .filter((c) => c.charCodeAt(0) >= 0x20)
    .join("")
    .replace(/\s*[<>:"/\\|?*]+\s*/g, " - ")
    .replace(/\s+/g, " ")
    .replace(/^[\s.-]+|[\s.-]+$/g, "");
  return name || slugify(title) || "dossier";
}
