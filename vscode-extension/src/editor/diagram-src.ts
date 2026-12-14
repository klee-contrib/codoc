// Convention du pull pour draw.io : un PNG relatif au document peut avoir sa source `.drawio` voisine.
// Partagé par la webview (visualiseur, édition) et l'hôte VS Code ; sans dépendance (pas de markdown-it dans la webview).

/** PNG relatif au document (ni URL, ni `//hôte`) : seul candidat à un `.drawio` voisin. Ex. `img/Archi.png?x`. */
export const isLocalPng = (src: string): boolean => /\.png$/i.test(src.split(/[?#]/)[0]) && !/^[a-z][\w+.-]*:|^\/\//i.test(src);

/** Chemin du `.drawio` voisin. Ex. `img/Archi.png` → `img/Archi.drawio`. */
export const drawioPathOf = (png: string): string => png.replace(/\.png$/i, ".drawio");
