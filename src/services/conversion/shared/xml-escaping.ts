// Échappement XML - `&` traité EN PREMIER à l'échappement, `&amp;` EN DERNIER au déséchappement
// (sinon on ré-échappe/décode les entités qu'on vient de produire).

/** Échappe le contenu XML : `&` `<` `>`. */
export function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** Échappe une valeur d'attribut XML : `&` `<` `>` `"`. */
export function escapeAttr(text: string): string {
  return escapeXml(text).replace(/"/g, "&quot;");
}

/** Inverse exact d'{@link escapeXml} : `&lt;` `&gt;` `&amp;`. */
export function unescapeXml(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

/** Inverse exact d'{@link escapeAttr} : `&quot;` puis {@link unescapeXml}. */
export function unescapeAttr(text: string): string {
  return unescapeXml(text.replace(/&quot;/g, "\""));
}

const HTML_ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", laquo: "«", raquo: "»",
  hellip: "…", mdash: "—", ndash: "–", bull: "•", middot: "·", euro: "€",
  times: "×", copy: "©", reg: "®", trade: "™", deg: "°", rarr: "→", larr: "←",
  eacute: "é", egrave: "è", ecirc: "ê", euml: "ë", agrave: "à", acirc: "â", ccedil: "ç", icirc: "î", iuml: "ï",
  ocirc: "ô", ugrave: "ù", ucirc: "û", uuml: "ü", Eacute: "É", Egrave: "È", Agrave: "À", Ccedil: "Ç",
};

/** Entités HTML nommées courantes + numériques → caractères ; entité inconnue laissée telle quelle.
 * Ex. `decodeHtmlEntities("a&nbsp;&amp;&#233;")` → `"a &é"` */
export function decodeHtmlEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, e: string) => {
    if (e[0] !== "#") return HTML_ENTITIES[e] ?? HTML_ENTITIES[e.toLowerCase()] ?? m;
    const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
  });
}

/** Neutralise les séquences de fin de CDATA `]]>` dans un contenu destiné à `<![CDATA[…]]>`. */
export function escapeCdata(text: string): string {
  return text.replace(/]]>/g, "]]]]><![CDATA[>");
}

/**
 * Motif (source de RegExp) des zones XML dont le texte n'est jamais du contenu de page : CDATA (code), paramètres
 * de macro, attributs et repli ADF, plus les balises `extraTags` (ex. `["code"]`). Groupe nommé `opaque`.
 */
export function opaqueXmlPattern(extraTags: readonly string[] = []): string {
  const tags = [...extraTags, "ac:parameter", "ac:adf-attribute", "ac:adf-fallback"].join("|");
  return String.raw`<!\[CDATA\[[\s\S]*?\]\]>|<(?<opaque>${tags})\b[^>]*>[\s\S]*?<\/\k<opaque>>`;
}
