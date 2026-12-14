// Diagrammes rendus par leurs moteurs officiels, chargés à la demande (fichiers posés à côté de webview.js) :
// - blocs ```mermaid : bibliothèque mermaid, SVG affiché sous le bloc (source masquée, éditée au double-clic) ;
// - PNG avec un `.drawio` voisin : visualiseur draw.io (le même que celui du pull), superposé à l'image.
// Liens des diagrammes (URL ou fichier relatif au document) : ouverts par l'hôte (`openLink`), comme ceux du texte.
// Mermaid : ancres SVG gérées par le clic de selection.ts ; draw.io : clic géré par le visualiseur (Graph.openLink).
import { isLocalPng } from "../diagram-src.js";
import { docEl, h } from "./dom.js";
import { send } from "./state.js";

/** Script de la webview : les bibliothèques sont à côté, chargées avec le même nonce (CSP des deux hôtes). */
const self = document.currentScript as HTMLScriptElement | null;
const libs = new Map<string, Promise<void>>();

function loadLib(file: string): Promise<void> {
  let lib = libs.get(file);
  if (!lib) {
    lib = new Promise((resolve, reject) => {
      if (!self?.src) return reject(new Error("emplacement de webview.js inconnu"));
      const script = h("script", { src: new URL(file, self.src).href, onload: () => resolve(), onerror: () => reject(new Error(`${file} introuvable`)) });
      script.nonce = self.nonce;
      document.head.append(script);
    });
    libs.set(file, lib);
  }
  return lib;
}

/** Après chaque rendu (render.ts). */
export function renderDiagrams(): void {
  renderMermaidIn(docEl);
  syncDrawio();
}

/** Blocs mermaid de `root` (la page, ou l'aperçu de la palette). */
export function renderMermaidIn(root: ParentNode): void {
  for (const code of root.querySelectorAll<HTMLElement>(".codoc-raw-block > pre > code.language-mermaid")) showMermaid(code);
}

// ─── Mermaid ─────────────────────────────────────────────────────────────────

interface Mermaid {
  initialize(config: object): void;
  render(id: string, text: string): Promise<{ svg: string }>;
}

type Result = { svg: string } | { error: string };
/** Rendu par source (vidé au changement de thème) : pas de re-rendu à chaque frappe ailleurs dans la page. */
const results = new Map<string, Result | Promise<Result>>();
let resultsTheme = "";
let mermaidTheme = "";
let queue: Promise<unknown> = Promise.resolve();
let seq = 0;

// Thème sombre = texte clair (la couleur du texte est toujours définie, le fond peut être transparent).
function isDark(): boolean {
  const [r, g, b] = (getComputedStyle(document.body).color.match(/\d+(\.\d+)?/g) ?? ["0", "0", "0"]).map(Number);
  return 0.299 * r + 0.587 * g + 0.114 * b >= 128;
}

function showMermaid(code: HTMLElement): void {
  const pre = code.parentElement!;
  const source = code.textContent ?? "";
  const theme = isDark() ? "dark" : "default";
  if (theme !== resultsTheme) {
    results.clear();
    resultsTheme = theme;
  }
  let result = results.get(source);
  if (!result) {
    result = renderMermaid(source, theme);
    results.set(source, result);
    void result.then((done) => results.get(source) === result && results.set(source, done));
  }
  if (result instanceof Promise) void result.then((done) => pre.isConnected && place(pre, done));
  else place(pre, result);
}

function place(pre: HTMLElement, result: Result): void {
  if ("svg" in result) {
    const box = h("div", { className: "codoc-mermaid" });
    box.innerHTML = result.svg;
    pre.hidden = true;
    pre.after(box);
  } else pre.after(h("div", { className: "codoc-diagram-error", textContent: `Diagramme mermaid non rendu : ${result.error}` }));
}

/** Rendus en série (mermaid n'aime pas les rendus concurrents). */
function renderMermaid(source: string, theme: string): Promise<Result> {
  const run = queue.then(async (): Promise<Result> => {
    const id = `codoc-mermaid-${++seq}`;
    try {
      await loadLib("mermaid.js");
      const mermaid = (window as unknown as { mermaid?: Mermaid }).mermaid;
      if (!mermaid) throw new Error("mermaid.js n'a pas défini mermaid");
      if (theme !== mermaidTheme) {
        // antiscript : liens `click X href "..."` actifs, scripts retirés (et bloqués par la CSP de toute façon).
        mermaid.initialize({ startOnLoad: false, securityLevel: "antiscript", theme });
        mermaidTheme = theme;
      }
      return { svg: (await mermaid.render(id, source)).svg };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    } finally {
      // Éléments temporaires laissés par mermaid dans body (surtout en cas d'erreur).
      document.getElementById(id)?.remove();
      document.getElementById(`d${id}`)?.remove();
    }
  });
  queue = run;
  return run;
}

// ─── draw.io ─────────────────────────────────────────────────────────────────

interface ViewerGraph {
  model: { cells: Record<string, unknown> };
  view: { getState(cell: unknown): { shape?: { node?: Element }; text?: { node?: Element } } | null };
  getLinkForCell(cell: unknown): string | null;
}
interface GraphViewerCtor {
  new (container: HTMLElement, xml: Element, config: object): { graph?: ViewerGraph };
}
interface DrawioGlobals {
  GraphViewer: GraphViewerCtor;
  Graph: { prototype: { openLink(href: string): unknown; getAbsoluteUrl(href: string): string } };
  mxUtils: { parseXml(xml: string): Document };
}

/**
 * Source `.drawio` par PNG (`null` : pas de `.drawio`), seul cache de la page (visualiseur et édition, drawio.ts) ;
 * redemandée au clic sur l'image et après enregistrement.
 */
const sources = new Map<string, string | null>();
const asked = new Set<string>();
/** Une vue par image : diagramme rendu à sa taille naturelle, mis à l'échelle sur la boîte de l'image. */
const views: { key: string; img: HTMLImageElement | undefined; el: HTMLElement; graph: HTMLElement; width: number; height: number }[] = [];
const layer = h("div", { className: "codoc-drawio-layer" });
document.body.prepend(layer);
let drawio: Promise<DrawioGlobals> | undefined;

/** Source connue de `src` (`undefined` : pas encore lue). */
export const drawioSource = (src: string): string | null | undefined => sources.get(src);

/** Redemande la source à l'hôte (`.drawio` modifié à côté ou enregistré) ; l'ancienne reste affichée d'ici là. */
export function refreshDrawioSource(src: string): void {
  asked.add(src);
  send({ type: "drawioLoad", src });
}

/** Réponse `drawioLoad` de l'hôte (reçue par drawio.ts). */
export function setDrawioSource(src: string, xml: string | null): void {
  asked.delete(src);
  if (sources.get(src) === xml) return;
  sources.set(src, xml);
  syncDrawio();
}

function loadDrawio(): Promise<DrawioGlobals> {
  drawio ??= loadLib("drawio-viewer.js").then(() => {
    const globals = window as unknown as DrawioGlobals;
    // Liens gardés tels qu'écrits (relatifs au document) et ouverts par l'hôte, pas par window.open.
    globals.Graph.prototype.getAbsoluteUrl = (href) => href;
    globals.Graph.prototype.openLink = (href) => {
      if (href && !/^(data|javascript):/i.test(href)) send({ type: "openLink", href });
      return null;
    };
    return globals;
  });
  return drawio;
}

function syncDrawio(): void {
  const imgs = [...docEl.querySelectorAll<HTMLImageElement>("img[data-src]")].filter((img) => isLocalPng(img.dataset.src!));
  for (const img of imgs) {
    const src = img.dataset.src!;
    if (!sources.has(src) && !asked.has(src)) refreshDrawioSource(src);
  }
  const wanted = imgs.filter((img) => sources.get(img.dataset.src!));
  if (!wanted.length && !views.length) return;
  void loadDrawio().then((globals) => {
    for (const view of views) view.img = undefined;
    for (const img of wanted) {
      if (!img.isConnected) continue;
      const key = `${img.dataset.src}\n${sources.get(img.dataset.src!)}`;
      const view = views.find((v) => v.key === key && !v.img) ?? createView(globals, key, sources.get(img.dataset.src!)!);
      if (view) view.img = img;
      img.addEventListener("load", layoutDrawio);
    }
    for (let i = views.length - 1; i >= 0; i--) if (!views[i].img) views.splice(i, 1)[0].el.remove();
    layoutDrawio();
  }, () => undefined);
}

function createView(globals: DrawioGlobals, key: string, xml: string): (typeof views)[number] | undefined {
  const graph = h("div", { className: "codoc-drawio-graph" });
  const el = h("div", { className: "codoc-drawio-view" }, graph);
  layer.append(el);
  try {
    const root = globals.mxUtils.parseXml(xml).documentElement;
    // check-visible-state : sinon le visualiseur attend que le conteneur (vide, donc de largeur nulle) soit visible.
    const viewer = new globals.GraphViewer(graph, root, { toolbar: null, nav: false, lightbox: false, "check-visible-state": false, "dark-mode": false });
    // Seules les formes à lien (et les liens des libellés, en CSS) reçoivent les clics, traités par le visualiseur ;
    // ailleurs le clic traverse jusqu'à l'image (sélection, barre de l'image).
    const g = viewer.graph;
    for (const cell of Object.values(g?.model.cells ?? {})) {
      if (!g!.getLinkForCell(cell)) continue;
      const cellState = g!.view.getState(cell);
      cellState?.shape?.node?.classList.add("codoc-drawio-link");
      cellState?.text?.node?.classList.add("codoc-drawio-link");
    }
  } catch {
    el.remove();
    return undefined;
  }
  const view = { key, img: undefined, el, graph, width: graph.offsetWidth, height: graph.offsetHeight };
  if (!view.width || !view.height) {
    el.remove();
    return undefined;
  }
  views.push(view);
  return view;
}

/** Recale chaque vue sur son image (rendu, chargement, redimensionnement, édition qui décale la page). */
export function layoutDrawio(): void {
  for (const { img, el, graph, width, height } of views) {
    const rect = img?.isConnected ? img.getBoundingClientRect() : undefined;
    if (!rect?.width || !rect.height) {
      el.style.display = "none";
      continue;
    }
    const scale = Math.min(rect.width / width, rect.height / height);
    Object.assign(el.style, { display: "", left: `${rect.left + window.scrollX}px`, top: `${rect.top + window.scrollY}px`, width: `${rect.width}px`, height: `${rect.height}px` });
    graph.style.transform = `translate(${(rect.width - width * scale) / 2}px, ${(rect.height - height * scale) / 2}px) scale(${scale})`;
  }
}

new ResizeObserver(layoutDrawio).observe(docEl);
window.addEventListener("resize", layoutDrawio);
