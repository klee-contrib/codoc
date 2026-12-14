/// <reference lib="dom" />
// DOM rendu (paragraphe, titre, cellule) → Markdown en ligne, grâce aux attributs posés par source-map.ts.
// Le texte n'est pas échappé : ce que l'utilisateur tape (`*`, `[`…) reste du Markdown.

/** Forme d'un saut de ligne forcé : deux espaces, barre oblique inverse, `<br>` (cellules). */
export type BreakStyle = "  " | "\\" | "<br>";

export function toMarkdown(root: Node, br: BreakStyle): string {
  let out = "";
  root.childNodes.forEach((node) => (out += nodeToMarkdown(node, br)));
  return out;
}

function nodeToMarkdown(node: Node, br: BreakStyle): string {
  if (node.nodeType === Node.TEXT_NODE) {
    let text = (node.nodeValue ?? "").replace(/ /g, " ");
    // `<br>\n` rendu par markdown-it : le `\n` fait partie du saut de ligne.
    if (node.previousSibling?.nodeName === "BR" && text.startsWith("\n")) text = text.slice(1);
    return text;
  }
  if (!(node instanceof HTMLElement)) return "";
  const el = node;
  const inner = () => toMarkdown(el, br);
  const md = el.dataset.md;
  if (el.dataset.href !== undefined) {
    const link = el.dataset.mdLink;
    if (link === "linkify") return inner();
    if (link === "autolink") return `<${el.dataset.href}>`;
    const title = el.dataset.title ? ` "${el.dataset.title}"` : "";
    return `[${inner()}](${el.dataset.href}${title})`;
  }
  if (el.classList.contains("codoc-esc")) return md ?? el.textContent ?? "";
  if (el.classList.contains("codoc-date")) return `📅 ${el.getAttribute("datetime")}`;
  if (el.classList.contains("codoc-emoji")) return el.title;
  switch (el.tagName) {
    case "BR":
      return br === "<br>" ? "<br>" : `${br}\n`;
    case "STRONG":
    case "B":
      return wrap(inner(), md ?? "**");
    case "EM":
    case "I":
      return wrap(inner(), md ?? "*");
    case "S":
    case "DEL":
    case "STRIKE":
      return wrap(inner(), md ?? "~~");
    case "CODE": {
      const text = el.textContent ?? "";
      const ticks = md ?? (text.includes("`") ? "``" : "`");
      return ticks.length > 1 && text.includes("`") ? `${ticks} ${text} ${ticks}` : `${ticks}${text}${ticks}`;
    }
    case "A":
      return `[${inner()}](${el.getAttribute("href") ?? ""})`;
    case "IMG": {
      const title = el.dataset.title ? ` "${el.dataset.title}"` : "";
      return `![${el.getAttribute("alt") ?? ""}](${el.dataset.src ?? el.getAttribute("src") ?? ""}${title})`;
    }
    case "INPUT":
      return el.classList.contains("codoc-task") ? ((el as HTMLInputElement).checked ? "[x]" : "[ ]") : el.outerHTML;
    case "SPAN":
    case "DIV":
      // Conteneurs ajoutés par l'édition (Chrome) : on garde le contenu.
      if (!el.attributes.length) return el.tagName === "DIV" ? `\n${inner()}` : inner();
      return el.outerHTML;
    default:
      return el.outerHTML;
  }
}

/** `**a **` → `**a** ` : les marqueurs ne doivent pas toucher d'espace. */
function wrap(text: string, marker: string): string {
  const m = text.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
  return m[2] ? `${m[1]}${marker}${m[2]}${marker}${m[3]}` : text;
}

/** HTML d'une cellule de tableau HTML éditée : on retire ce que l'éditeur a ajouté, on rend leur source aux images. */
export function cleanCellHtml(cell: HTMLElement): string {
  const copy = cell.cloneNode(true) as HTMLElement;
  copy.querySelectorAll<HTMLElement>("[data-src]").forEach((el) => {
    el.setAttribute("src", el.dataset.src!);
    el.removeAttribute("data-src");
  });
  copy.querySelectorAll("[contenteditable]").forEach((el) => el.removeAttribute("contenteditable"));
  // Rendu des tableaux compacts (cf. `viewTables`) : on rend la forme du source.
  copy.querySelectorAll("colgroup[data-codoc-view]").forEach((el) => el.remove());
  copy.querySelectorAll("[data-codoc-view]").forEach((el) => {
    el.removeAttribute("style");
    el.removeAttribute("data-codoc-view");
  });
  return copy.innerHTML.replace(/ /g, "&nbsp;").trim();
}
