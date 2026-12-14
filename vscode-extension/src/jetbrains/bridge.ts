/// <reference lib="dom" />
// Pont page ↔ plugin Java commun aux hôtes IntelliJ (JCEF). Le plugin injecte `codocBridge(json)` (JBCefJSQuery) une
// fois la page chargée, puis appelle `codocBridgeReady()` : les messages envoyés avant attendent dans une file.
// Le script commun de la page (celui de l'extension VS Code) parle à son hôte par `acquireVsCodeApi().postMessage`.

declare global {
  interface Window {
    codocBridge?: (json: string) => void;
    codocBridgeReady?: () => void;
  }
}

/** Fonction d'envoi des messages de la page vers Java (sérialisés en JSON, mis en file tant que le pont manque). */
export function javaBridge<T>(): (message: T) => void {
  const queue: string[] = [];
  window.codocBridgeReady = () => queue.splice(0).forEach((json) => window.codocBridge!(json));
  return (message) => {
    const json = JSON.stringify(message);
    if (window.codocBridge) window.codocBridge(json);
    else queue.push(json);
  };
}

/** `codocHost` : fonctions appelées par le plugin Java (`codocHost.setText(…)`, `codocHost.init(…)`…). */
export function setCodocHost<T>(host: T): void {
  (window as unknown as { codocHost: T }).codocHost = host;
}

/** `acquireVsCodeApi()` du script commun de la page : ses messages vont à `postMessage`. */
export function provideVsCodeApi<T>(postMessage: (message: T) => void): void {
  (window as unknown as { acquireVsCodeApi(): { postMessage(message: T): void } }).acquireVsCodeApi = () => ({ postMessage });
}

/** Chemin relatif (image, lien) résolu par rapport à l'URL `base` de la doc ; `undefined` sans base ou si invalide. */
export function resolveUrl(base: string, src: string): string | undefined {
  if (!base) return undefined;
  try {
    return new URL(src, base).toString();
  } catch {
    return undefined;
  }
}
