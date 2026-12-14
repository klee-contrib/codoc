// Forme compacte des tableaux HTML du markdown (écrite au pull, développée au publish), sans perte :
// - `<colgroup><col style="width: 226.0px;" />…</colgroup>` → `<table data-widths="226 …">` ;
// - `data-highlight-colour="var(--ds-surface, #FFFFFF)"` → `data-bg="surface #FFFFFF"` ;
// - `<tbody>` seule section du tableau → retiré (lignes directement sous `<table>`).
// Module pur (sans dépendance Node) : l'aperçu et l'éditeur de tableaux de l'extension lisent aussi cette forme.

// Section CDATA (code) : jamais touchée.
const CDATA_RE = /<!\[CDATA\[[\s\S]*?\]\]>/g;

// CDATA masquées pendant la transformation (un tableau peut contenir un bloc de code), puis restaurées.
function outsideCdata(s: string, transform: (masked: string) => string): string {
  const cdata: string[] = [];
  const masked = s.replace(CDATA_RE, (m) => `${cdata.push(m) - 1}`);
  return transform(masked).replace(/(\d+)/g, (_, i: string) => cdata[Number(i)]);
}

// ---------------------------------------------------------------------------
// Largeurs de colonnes
// ---------------------------------------------------------------------------

// Ex. `width: 226.0px;` → `226` ; `width: 226.5px;` → `226.5` ; `width: 226px;` → `226px` (gardé tel quel).
function compactColWidth(col: string): string | undefined {
  const m = col.match(/^<col\s+style="width:\s?(\d+(?:\.\d+)?)px;"\s*\/?>(?:<\/col>)?$/i);
  if (!m) return undefined;
  const [, n] = m;
  if (n.endsWith(".0")) return n.slice(0, -2);
  return n.includes(".") ? n : `${n}px`;
}

/** Largeurs d'un attribut `data-widths`. Ex. `" 226  50.5 "` → `["226", "50.5"]` */
export function parseWidths(value: string): string[] {
  return value.trim().split(/\s+/).filter(Boolean);
}

/** Largeur en pixels d'une valeur de `data-widths`. Ex. `226` → 226 ; `50.5` → 50.5 ; `226px` → 226 */
export function widthPx(token: string): number {
  return parseFloat(token);
}

function expandColWidth(token: string): string {
  if (token.endsWith("px")) return `width: ${token};`;
  return `width: ${token.includes(".") ? token : `${token}.0`}px;`;
}

/** Ex. `<table><colgroup><col style="width: 100.0px;" /><col style="width: 50.5px;" /></colgroup>` → `<table data-widths="100 50.5">` */
function compactColgroups(html: string): string {
  return html.replace(/(<table\b[^>]*?)(\s*\/?)>\s*<colgroup>((?:\s*<col\b[^>]*>(?:<\/col>)?)*)\s*<\/colgroup>/gi,
    (full, open: string, slash: string, cols: string) => {
      if (slash.includes("/") || /\sdata-widths=/i.test(open)) return full;
      const widths = (cols.match(/<col\b[^>]*>(?:<\/col>)?/gi) ?? []).map(compactColWidth);
      if (!widths.length || widths.some((w) => w === undefined)) return full;
      return `${open} data-widths="${widths.join(" ")}">`;
    });
}

/** Ex. `<table data-widths="100 50.5">` → `<table>\n<colgroup><col style="width: 100.0px;" /><col style="width: 50.5px;" /></colgroup>` */
function expandColgroups(xml: string): string {
  return xml.replace(/<table\b([^>]*?)\sdata-widths="([^"]*)"([^>]*)>/gi, (_, before: string, widths: string, after: string) => {
    const cols = parseWidths(widths).map((w) => `<col style="${expandColWidth(w)}" />`);
    return `<table${before}${after}>${cols.length ? `\n<colgroup>${cols.join("")}</colgroup>` : ""}`;
  });
}

// ---------------------------------------------------------------------------
// Couleurs de fond des cellules
// ---------------------------------------------------------------------------

// `var(--ds-TOKEN, repli)`, repli éventuellement lui-même `var(--ds-TOKEN, …)` (même jeton, doublé par l'éditeur).
const DS_VAR_RE = /^var\(\s*--ds-([\w-]+)\s*,\s*([\s\S]*)\)$/;

/**
 * Valeur compacte d'une couleur de fond Confluence, `undefined` si elle n'a pas de forme compacte sûre.
 * Ex. `#fffae6` → `#fffae6` ; `var(--ds-surface, #FFFFFF)` → `surface #FFFFFF` ;
 * `var(--ds-x,var(--ds-x,#f1f2f4))` → `x #f1f2f4`
 */
export function compactHighlight(value: string): string | undefined {
  const v = value.trim();
  if (/^#[0-9a-f]{3,8}$/i.test(v)) return v;
  let m = v.match(DS_VAR_RE);
  if (!m) return undefined;
  const token = m[1];
  let fallback = m[2].trim();
  while ((m = fallback.match(DS_VAR_RE)) && m[1] === token) fallback = m[2].trim();
  return /^#[0-9a-f]{3,8}$/i.test(fallback) ? `${token} ${fallback}` : undefined;
}

/** Ex. `surface #FFFFFF` → `var(--ds-surface, #FFFFFF)` ; `#fffae6` → `#fffae6` */
export function expandHighlight(value: string): string {
  const m = value.trim().match(/^([\w-]+)\s+(#[0-9a-f]{3,8})$/i);
  return m ? `var(--ds-${m[1]}, ${m[2]})` : value.trim();
}

/** Couleur affichable d'une valeur de `data-bg`, `undefined` sinon. Ex. `surface #FFFFFF` → `#FFFFFF` ; `#fffae6` → `#fffae6` */
export function highlightHex(value: string): string | undefined {
  return /^(?:[\w-]+\s+)?(#[0-9a-f]{3,8})$/i.exec(value.trim())?.[1];
}

/** Forme canonique d'une couleur de fond, pour comparer deux écritures équivalentes. */
export function canonicalHighlight(value: string): string {
  const compact = compactHighlight(value);
  return (compact ? expandHighlight(compact) : value.trim()).toLowerCase();
}

function compactHighlights(html: string): string {
  return html.replace(/\sdata-highlight-colour="([^"]*)"/gi, (full, value: string) => {
    const compact = compactHighlight(value);
    return compact === undefined ? full : ` data-bg="${compact}"`;
  });
}

function expandHighlights(xml: string): string {
  return xml.replace(/\sdata-bg="([^"]*)"/gi, (_, value: string) => ` data-highlight-colour="${expandHighlight(value)}"`);
}

// ---------------------------------------------------------------------------
// <tbody>
// ---------------------------------------------------------------------------

const STRUCTURE_RE = /<(\/?)(table|thead|tbody|tfoot|tr|colgroup)\b[^>]*>/gi;

interface TableScan {
  /** Fin de la balise ouvrante `<table>` (et de son colgroup). */
  bodyStart: number;
  /** Sections directes : balise ouvrante (début, fin, texte) et fermante. */
  sections: Array<{ name: string; open: [number, number, string]; close?: [number, number] }>;
  /** Début de la première ligne directe (hors section). */
  firstRow?: number;
  close?: number;
}

/** Tableaux du texte, du plus profond au plus externe (ordre de fermeture). */
function scanTables(s: string): TableScan[] {
  const stack: TableScan[] = [];
  const done: TableScan[] = [];
  let section: string | undefined;
  const sectionStack: Array<string | undefined> = [];
  for (const m of s.matchAll(STRUCTURE_RE)) {
    const [tag, slash, rawName] = m;
    const name = rawName.toLowerCase();
    const at = m.index;
    const table = stack.at(-1);
    if (name === "table") {
      if (!slash) {
        sectionStack.push(section);
        section = undefined;
        stack.push({ bodyStart: at + tag.length, sections: [] });
      } else if (table) {
        table.close = at;
        done.push(stack.pop()!);
        section = sectionStack.pop();
      }
    } else if (!table) {
      continue;
    } else if (name === "colgroup") {
      if (slash && !table.sections.length && table.firstRow === undefined) table.bodyStart = at + tag.length;
    } else if (name === "tr") {
      if (!slash && !section && table.firstRow === undefined) table.firstRow = at;
    } else if (!slash) {
      section = name;
      table.sections.push({ name, open: [at, at + tag.length, tag] });
    } else {
      const last = table.sections.at(-1);
      if (last && !last.close) last.close = [at, at + tag.length];
      section = undefined;
    }
  }
  return done;
}

interface Edit { start: number; end: number; text: string }

function applyEdits(s: string, edits: Edit[]): string {
  return edits
    .sort((a, b) => b.start - a.start)
    .reduce((acc, e) => acc.slice(0, e.start) + e.text + acc.slice(e.end), s);
}

/** `<table><tbody><tr>…</tr></tbody></table>` → `<table><tr>…</tr></table>` (tbody sans attribut, seule section). */
function dropLoneTbodies(html: string): string {
  const edits: Edit[] = [];
  for (const t of scanTables(html)) {
    const [only] = t.sections;
    if (t.sections.length !== 1 || t.firstRow !== undefined || t.close === undefined) continue;
    if (only.name !== "tbody" || !/^<tbody>$/i.test(only.open[2]) || !only.close) continue;
    if (html.slice(t.bodyStart, only.open[0]).trim() || html.slice(only.close[1], t.close).trim()) continue;
    edits.push({ start: only.open[0], end: only.open[1], text: "" }, { start: only.close[0], end: only.close[1], text: "" });
  }
  return applyEdits(html, edits);
}

/** Lignes directement sous `<table>` (sans section) → enveloppées dans `<tbody>`. */
function wrapBareRows(xml: string): string {
  const edits: Edit[] = [];
  for (const t of scanTables(xml)) {
    if (t.sections.length || t.firstRow === undefined || t.close === undefined) continue;
    edits.push({ start: t.firstRow, end: t.firstRow, text: "<tbody>\n" }, { start: t.close, end: t.close, text: "</tbody>\n" });
  }
  return applyEdits(xml, edits);
}

// ---------------------------------------------------------------------------
// Marque de fragment (source de données d'un graphique Confluence)
// ---------------------------------------------------------------------------

const FRAGMENT_MARK_RE =
  /(<table\b[^>]*?)(\s*\/?)>\s*<ac:adf-fragment-mark>\s*<ac:adf-fragment-mark-detail\b([^>]*?)\s*\/?>(?:<\/ac:adf-fragment-mark-detail>)?\s*<\/ac:adf-fragment-mark>/gi;

/** Pull : marque de fragment ADF du tableau → attributs (sinon perdue avec les balises `ac:`).
 * Ex. `<table><ac:adf-fragment-mark><ac:adf-fragment-mark-detail name="Table 2" local-id="abc" /></ac:adf-fragment-mark>`
 * → `<table data-fragment="abc" data-fragment-name="Table 2">` */
export function markTableFragments(html: string): string {
  if (!html.includes("<ac:adf-fragment-mark>")) return html;
  return html.replace(FRAGMENT_MARK_RE, (full, open: string, slash: string, attrs: string) => {
    const id = attrs.match(/\slocal-id="([^"]*)"/)?.[1];
    if (slash.includes("/") || !id || /\sdata-fragment=/i.test(open)) return full;
    const name = attrs.match(/\sname="([^"]*)"/)?.[1];
    return `${open} data-fragment="${id}"${name === undefined ? "" : ` data-fragment-name="${name}"`}>`;
  });
}

/** Publish : inverse de {@link markTableFragments}, marque émise juste après la balise ouvrante. */
function expandFragments(xml: string): string {
  return xml.replace(/<table\b([^>]*?)\sdata-fragment="([^"]*)"((?:\sdata-fragment-name="[^"]*")?)([^>]*)>/gi,
    (_, before: string, id: string, named: string, after: string) => {
      const name = /"([^"]*)"/.exec(named)?.[1];
      const detail = `<ac:adf-fragment-mark-detail${name === undefined ? "" : ` name="${name}"`} local-id="${id}" />`;
      return `<table${before}${after}><ac:adf-fragment-mark>${detail}</ac:adf-fragment-mark>`;
    });
}

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

/** Pull : tableaux HTML → forme compacte. */
export function compactTables(html: string): string {
  if (!/<table\b/i.test(html)) return html;
  return outsideCdata(html, (part) => dropLoneTbodies(compactHighlights(compactColgroups(part))));
}

/** Publish : forme compacte → tableaux Storage Format complets (l'ancienne forme passe telle quelle). */
export function expandTables(xml: string): string {
  if (!/<table\b/i.test(xml)) return xml;
  return outsideCdata(xml, (part) => expandFragments(wrapBareRows(expandHighlights(expandColgroups(part)))));
}
