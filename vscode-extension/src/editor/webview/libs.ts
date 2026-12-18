// Bibliothèques posées à côté de webview.js (cf. scripts/copy-diagram-libs.mjs), chargées à la demande avec le même
// nonce (CSP des deux hôtes : seuls les scripts portant le nonce s'exécutent).
import { h } from "./dom.js";

const self = document.currentScript as HTMLScriptElement | null;
const loaded = new Map<string, Promise<void>>();

function load(file: string, create: (href: string, done: () => void, fail: () => void) => HTMLElement): Promise<void> {
  let lib = loaded.get(file);
  if (!lib) {
    lib = new Promise((resolve, reject) => {
      if (!self?.src) return reject(new Error("emplacement de webview.js inconnu"));
      document.head.append(create(new URL(file, self.src).href, resolve, () => reject(new Error(`${file} introuvable`))));
    });
    loaded.set(file, lib);
  }
  return lib;
}

/** Script voisin de webview.js, exécuté une seule fois. */
export const loadLib = (file: string): Promise<void> =>
  load(file, (src, onload, onerror) => {
    const script = h("script", { src, onload, onerror });
    script.nonce = self?.nonce ?? "";
    return script;
  });

/** Feuille de style voisine de webview.js. */
export const loadStyle = (file: string): Promise<void> =>
  load(file, (href, onload, onerror) => h("link", { rel: "stylesheet", href, onload, onerror }));
