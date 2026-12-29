// Édition d'un diagramme mermaid depuis son rendu (diagrams.ts) :
// - clic sur un nœud d'un flowchart : barre texte / forme / couleurs, qui réécrit la source du bloc ```mermaid ;
// - « Convertir en draw.io » (flowchart, classDiagram) : même conversion qu'au publish, ouverte dans draw.io ;
//   au premier enregistrement le bloc devient `![mermaid-xxxx](img/mermaid-xxxx.png)` (+ `.drawio` voisin),
//   où position et taille des formes sont libres (mermaid les calcule, elles ne s'écrivent pas dans sa source).
import { mermaidToDrawio } from "../../../../src/services/conversion/markdownToConfluence/diagrams/mermaid-to-drawio.js";
import { isLocalPng } from "../diagram-src.js";
import {
  isConvertibleMermaid,
  isEditableMermaid,
  MERMAID_SHAPES,
  mermaidIdFromSvg,
  mermaidNode,
  updateMermaidNode,
  type MermaidNodeChange,
} from "../mermaid-source.js";
import { button, docEl, h, mermaidBar, parseRange, placeAbove } from "./dom.js";
import { openEditor } from "./drawio.js";
import { send, state } from "./state.js";

/** Bloc ```mermaid dans `state.lines` : lignes de clôture comprises (`close` absent si le bloc n'est pas fermé). */
interface Fence {
  open: number;
  /** Ligne après le contenu (clôture, ou fin de la plage). */
  close: number;
  indent: string;
}

const OPEN = /^( {0,3})(`{3,}|~{3,})\s*mermaid\b/i;

/** Bloc mermaid de source `source` entre les lignes `from` et `to` (exclue). */
function findFence(from: number, to: number, source: string): Fence | undefined {
  const lines = state.lines;
  for (let i = from; i < to; i++) {
    const m = lines[i].match(OPEN);
    if (!m) continue;
    const [, indent, fence] = m;
    const closeRe = new RegExp(`^\\s*${fence[0] === "`" ? "`" : "~"}{${fence.length},}\\s*$`);
    let close = i + 1;
    while (close < to && !closeRe.test(lines[close])) close++;
    if (inner(lines.slice(i + 1, close), indent).trim() === source.trim()) return { open: i, close, indent };
    i = close;
  }
  return undefined;
}

const inner = (lines: string[], indent: string) => lines.map((l) => (l.startsWith(indent) ? l.slice(indent.length) : l.trimStart())).join("\n");
const indented = (text: string, indent: string) => text.split("\n").map((l) => (l ? indent + l : l));

/** Remplace le contenu du bloc (lignes `open + 1` à `close`). */
function replaceInner(fence: Fence, text: string): void {
  const body = indented(text.replace(/\n+$/, ""), fence.indent);
  send({ type: "replace", version: state.version, start: fence.open + 1, end: fence.close, text: body.join("\n") });
}

// ─── Barre ───────────────────────────────────────────────────────────────────

/** Après une modification : nœud dont la barre est rouverte au prochain rendu de cette source. */
let reopen: { source: string; id: string } | undefined;
let highlighted: SVGElement | undefined;

function hideBar(): void {
  mermaidBar.style.display = "none";
  highlighted?.style.removeProperty("filter");
  highlighted = undefined;
}

/** Appelé par diagrams.ts pour chaque SVG mermaid posé dans la page (pas l'aperçu de la palette). */
export function attachMermaidEdit(box: HTMLElement, source: string): void {
  if (!docEl.contains(box)) return;
  box.addEventListener("click", (e) => {
    const target = e.target as Element;
    if (state.editing || e.ctrlKey || e.metaKey || e.shiftKey || target.closest("a")) return;
    showBar(box, source, target.closest<SVGGElement>("g.node") ?? undefined);
  });
  if (reopen?.source === source) {
    const id = reopen.id;
    reopen = undefined;
    showBar(box, source, nodeElement(box, id));
  }
}

const svgId = (g: Element) => mermaidIdFromSvg(g.getAttribute("data-id"), g.id);
const nodeElement = (box: HTMLElement, id: string) => [...box.querySelectorAll<SVGGElement>("g.node")].find((g) => svgId(g) === id);

function showBar(box: HTMLElement, source: string, nodeEl: SVGGElement | undefined): void {
  hideBar();
  const range = parseRange(box.closest<HTMLElement>("[data-block]")?.dataset.block);
  const fence = range && findFence(range[0], range[1], source);
  if (!fence) return;
  const id = nodeEl && isEditableMermaid(source) ? svgId(nodeEl) : undefined;
  const node = id ? mermaidNode(source, id) : undefined;
  const items: (Node | string)[] = [];

  if (node && nodeEl) {
    const apply = (change: MermaidNodeChange) => {
      const next = updateMermaidNode(source, node.id, change);
      if (next === source) return;
      reopen = { source: next, id: node.id };
      replaceInner(fence, next);
    };
    const text = h("textarea", { className: "codoc-mermaid-text", value: node.label, rows: Math.min(4, node.label.split("\n").length), title: "Texte du nœud (Entrée : appliquer, Maj+Entrée : retour à la ligne)" });
    Object.assign(text.style, { width: "14em", resize: "vertical", font: "inherit" });
    text.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        apply({ label: text.value });
      } else if (e.key === "Escape") hideBar();
    });
    const shape = h("select", { title: "Forme" });
    for (const s of MERMAID_SHAPES) shape.append(h("option", { value: s.shape, textContent: s.label, selected: s.shape === node.shape }));
    if (!MERMAID_SHAPES.some((s) => s.shape === node.shape)) shape.append(h("option", { value: node.shape, textContent: node.shape, selected: true }));
    shape.addEventListener("change", () => apply({ shape: shape.value as typeof node.shape, label: text.value }));
    items.push(text, button("OK", "Appliquer le texte", () => apply({ label: text.value })), shape);

    const current = computedColors(nodeEl);
    for (const [key, label] of [["fill", "Fond"], ["stroke", "Bordure"], ["color", "Texte"]] as const) {
      const input = h("input", { type: "color", title: `${label} du nœud`, value: toHex(node.style[key]) ?? current[key] ?? "#000000" });
      input.addEventListener("change", () => apply({ [key]: input.value }));
      items.push(h("span", { className: "codoc-hint", textContent: label }), input);
    }
    if (node.style.fill || node.style.stroke || node.style.color) {
      items.push(button("Sans couleur", "Couleurs par défaut du thème (retire fill, stroke et color du style du nœud)", () => apply({ fill: "", stroke: "", color: "" })));
    }
    highlighted = nodeEl;
    nodeEl.style.filter = "drop-shadow(0 0 3px var(--vscode-focusBorder))";
  }

  if (isConvertibleMermaid(source)) {
    items.push(
      button("Convertir en draw.io", "Position et taille libres : le bloc mermaid devient une image PNG + .drawio (même conversion qu'au publish)", () => convert(source),"codoc-btn codoc-primary"),
    );
  }
  if (!items.length) return;
  mermaidBar.replaceChildren(...items);
  mermaidBar.style.display = "flex";
  placeAbove(mermaidBar, nodeEl ?? box);
}

// Clic ailleurs (hors diagramme et hors barre) ou Échap : barre fermée.
document.addEventListener("click", (e) => {
  const target = e.target as Element;
  if (!target.closest?.(".codoc-mermaid, .codoc-mermaid-bar")) hideBar();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && mermaidBar.style.display !== "none") hideBar();
});

// ─── Couleurs ────────────────────────────────────────────────────────────────

const ctx = document.createElement("canvas").getContext("2d");

/** Couleur CSS quelconque (`#f9f`, `red`, `rgb(…)`) → `#rrggbb` (champ couleur), ou undefined. */
function toHex(value: string | undefined): string | undefined {
  if (!value || !ctx || value === "none" || value === "transparent") return undefined;
  ctx.fillStyle = "#000000";
  ctx.fillStyle = value;
  const out = String(ctx.fillStyle);
  if (/^#[0-9a-f]{6}$/i.test(out)) return out;
  const rgb = out.match(/\d+(\.\d+)?/g);
  if (!rgb || rgb.length < 3 || Number(rgb[3] ?? 1) === 0) return undefined;
  return `#${rgb.slice(0, 3).map((n) => Math.round(Number(n)).toString(16).padStart(2, "0")).join("")}`;
}

/** Couleurs affichées (thème mermaid) : valeur initiale des champs quand le nœud n'a pas de `style`. */
function computedColors(nodeEl: SVGGElement): { fill?: string; stroke?: string; color?: string } {
  const shape = nodeEl.querySelector("rect, polygon, circle, ellipse, path");
  const label = nodeEl.querySelector(".nodeLabel, text");
  const shapeStyle = shape && getComputedStyle(shape);
  const labelStyle = label && getComputedStyle(label);
  return {
    fill: toHex(shapeStyle?.fill),
    stroke: toHex(shapeStyle?.stroke),
    color: toHex(label?.tagName.toLowerCase() === "text" ? labelStyle?.fill : labelStyle?.color),
  };
}

// ─── Conversion draw.io ──────────────────────────────────────────────────────

function convert(source: string): void {
  const { xml, warnings } = mermaidToDrawio(source, "mermaid", { implicitNodes: true });
  if (!warnings.length) return openConverted(source, xml);
  // Éléments non convertis (ex. arêtes vers un nœud inconnu) : l'utilisateur décide.
  mermaidBar.replaceChildren(
    h("span", { className: "codoc-hint", textContent: `Conversion partielle : ${warnings.join(" ; ")}` }),
    button("Continuer", "Ouvrir quand même dans draw.io", () => openConverted(source, xml)),
    button("Annuler", "Garder le bloc mermaid", hideBar),
  );
}

function openConverted(source: string, xml: string): void {
  const name = `mermaid-${hash(source)}`;
  const src = `${imageDir()}${name}.png`;
  hideBar();
  openEditor(src, xml, (written) => {
    if (!written) return;
    // Relu à la fermeture : le document a pu changer pendant l'édition.
    const fence = findFence(0, state.lines.length, source);
    if (!fence) return;
    const end = fence.close < state.lines.length ? fence.close + 1 : fence.close;
    send({ type: "replace", version: state.version, start: fence.open, end, text: `${fence.indent}![${name}](${src})` });
  });
}

/** Dossier des images locales du document (`img/` du pull), sinon celui du document : il existe déjà. */
function imageDir(): string {
  for (const line of state.lines) {
    for (const m of line.matchAll(/!\[[^\]]*\]\(<?([^)\s>]+)|<img\b[^>]*\bsrc="([^"]+)"/g)) {
      const src = m[1] ?? m[2];
      if (isLocalPng(src) && src.includes("/")) return src.slice(0, src.lastIndexOf("/") + 1);
    }
  }
  return "";
}

/** Empreinte courte de la source : nom de fichier stable, sans collision entre diagrammes différents. */
function hash(text: string): string {
  let h1 = 5381;
  for (let i = 0; i < text.length; i++) h1 = ((h1 << 5) + h1 + text.charCodeAt(i)) >>> 0;
  return h1.toString(16).padStart(8, "0").slice(0, 8);
}
