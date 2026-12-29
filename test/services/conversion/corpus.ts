/**
 * Corpus de test - couvre chaque élément de conversion.
 *
 * Ce fichier n'est PAS du code de production : il sert uniquement à capturer
 * la sortie exacte des convertisseurs avant/après refactoring afin de garantir
 * qu'aucune conversion ne change.
 */

export interface MdCase {
  name: string;
  markdown: string;
  /** Si true, exécute aussi avec la config Jira (serverId/server). */
  jira?: boolean;
}

export interface XmlCase {
  name: string;
  xml: string;
  imgRelPath?: string;
  baseUrl?: string;
}

// ---------------------------------------------------------------------------
// Markdown → Confluence
// ---------------------------------------------------------------------------

export const MD_CASES: MdCase[] = [
  { name: "heading-levels", markdown: "# H1\n\n## H2\n\n### H3\n\n#### H4\n\n##### H5\n\n###### H6" },
  { name: "paragraph-simple", markdown: "Un paragraphe simple avec du texte." },
  { name: "inline-strong", markdown: "Texte **gras** et normal." },
  { name: "inline-em", markdown: "Texte *italique* et normal." },
  { name: "inline-del", markdown: "Texte ~~barré~~ et normal." },
  { name: "inline-code", markdown: "Texte avec `code inline` ici." },
  { name: "inline-mixed", markdown: "**Gras** *italique* `code` ~~barré~~ mélangés." },
  { name: "inline-br", markdown: "Ligne 1  \nLigne 2" },
  { name: "inline-escape", markdown: "Caractères échappés \\* \\_ \\# ici." },
  { name: "entities", markdown: "Caractères & < > \" ' spéciaux." },
  { name: "link-external", markdown: "Voir [le site](https://example.com) ici." },
  { name: "link-relative", markdown: "Voir [le fichier](../src/index.ts) ici." },
  { name: "link-relative-title-line", markdown: '[code](../src/index.ts "L42")' },
  { name: "link-relative-md", markdown: "Voir [autre doc](../docs/autre.md) ici." },
  { name: "link-relative-md-unpublished", markdown: "Voir [brouillon](../docs/brouillon.md) ici." },
  // Un lien .md gagne sur la convention GitLab "L42" (sans rapport pour une page Confluence).
  { name: "link-relative-md-title-line", markdown: '[section](../docs/autre.md "L42")' },
  { name: "link-anchor", markdown: "Voir [section](#ma-section) ici." },
  { name: "link-mailto", markdown: "Écrire à [moi](mailto:test@example.com)." },
  { name: "image-attachment", markdown: "![mon image](img/photo.png)" },
  { name: "image-external", markdown: "![](https://example.com/x.png)" },
  { name: "image-in-paragraph", markdown: "Avant ![x](img/a.png) après." },
  // Mise en page et largeur écrites au pull en `<img>` HTML.
  { name: "image-raw-layout", markdown: '<img src="img/a.png" alt="schéma" width="400" data-layout="align-start">' },
  { name: "autolink-card", markdown: "Voir <https://example.com/doc> ici, pas https://example.com/nue." },
  // Ancienne forme de vidéo écrite au pull, sur une ligne (HTML dans un paragraphe).
  { name: "video-raw-inline", markdown: '<video src="img/demo.mp4" controls></video>' },
  {
    // Image d'une autre page (title écrit au pull) → `<ri:attachment>` contenant le `<ri:page>` source.
    name: "image-cross-page",
    markdown: '![a.png](<img/Sans titre.png> "confluence-page:IHM-008 - Sélection (dates) %3F")\n\n![b.png](img/b.png "confluence-page://EP/Autre")',
  },
  { name: "ul-simple", markdown: "- Item 1\n- Item 2\n- Item 3" },
  { name: "ol-simple", markdown: "1. Premier\n2. Deuxième\n3. Troisième" },
  { name: "ol-start", markdown: "3. Trois\n4. Quatre" },
  { name: "ul-nested", markdown: "- Niveau 1\n  - Niveau 2\n    - Niveau 3" },
  { name: "ol-nested", markdown: "1. Un\n   1. Un-a\n   2. Un-b\n2. Deux" },
  { name: "ul-with-inline", markdown: "- **Gras** item\n- Item avec [lien](https://x.com)\n- Item avec `code`" },
  { name: "task-simple", markdown: "- [ ] À faire\n- [x] Fait" },
  { name: "task-nested", markdown: "- [ ] Tache 1\n- [x] Tache 2\n  - [ ] Sous tache 1" },
  { name: "task-deep", markdown: "- [ ] A\n  - [x] B\n    - [ ] C" },
  { name: "code-no-lang", markdown: "```\ncode brut\nligne 2\n```" },
  { name: "code-ts", markdown: "```ts\nconst x: number = 1;\n```" },
  { name: "code-js", markdown: "```javascript\nconsole.log('hi');\n```" },
  { name: "code-python", markdown: "```python\nprint('hi')\n```" },
  { name: "code-unknown-lang", markdown: "```cobol\nIDENTIFICATION\n```" },
  { name: "code-shell", markdown: "```sh\nls -la\n```" },
  { name: "code-yaml", markdown: "```yml\nkey: value\n```" },
  { name: "code-cdata-edge", markdown: "```\nfin de cdata ]]> au milieu\n```" },
  { name: "code-with-entities", markdown: "```html\n<div class=\"x\"> & </div>\n```" },
  { name: "blockquote-plain", markdown: "> Une citation simple." },
  { name: "blockquote-info", markdown: "> [info]\n> Corps de l'info." },
  { name: "blockquote-info-inline", markdown: "> [info] Corps sur la même ligne." },
  { name: "blockquote-note", markdown: "> [note]\n> Corps de la note." },
  { name: "blockquote-warning", markdown: "> [warning]\n> Attention danger." },
  { name: "blockquote-tip", markdown: "> [tip]\n> Astuce utile." },
  // Marqueurs = noms de l'UI Confluence : [success] → tip, [warning] → note, [error] → warning, [note] → panneau ADF violet.
  { name: "blockquote-success", markdown: "> [success]\n> Opération réussie." },
  { name: "blockquote-error", markdown: "> [error]\n> Échec." },
  {
    name: "table-cell-panels-markdown",
    markdown:
      '<table>\n<tbody>\n<tr><td>\n\n> [error]\n>\n> Erreur **cellule**\n\n</td><td><p>Avant</p>\n\n> [note]\n>\n> Note cellule\n\n<p>Après</p></td></tr>\n</tbody>\n</table>',
  },
  {
    name: "raw-html-table-panel-markers",
    markdown:
      '<table><tbody><tr><td><blockquote data-macro-type="success"><p>OK</p></blockquote></td><td><blockquote data-macro-type="note"><p>Note</p></blockquote></td></tr></tbody></table>',
  },
  { name: "blockquote-expand", markdown: "> [expand Mon titre]\n> Contenu caché." },  // Sans marqueur explicite [type] → toujours rendu en `info` (pas d'heuristique mots-clés).
  { name: "blockquote-no-marker-defaults-to-info-1", markdown: "> warning: ceci est important." },
  { name: "blockquote-no-marker-defaults-to-info-2", markdown: "> note: une remarque." },
  { name: "blockquote-multiline", markdown: "> [info]\n> Ligne 1\n>\n> Ligne 2 avec **gras**." },
  { name: "table-simple", markdown: "| A | B |\n|---|---|\n| 1 | 2 |" },
  { name: "table-align", markdown: "| G | C | D |\n|:--|:-:|--:|\n| a | b | c |" },
  { name: "table-inline-content", markdown: "| **Gras** | `code` |\n|---|---|\n| [lien](https://x.com) | *it* |" },
  { name: "hr", markdown: "Avant\n\n---\n\nAprès" },
  { name: "date-marker", markdown: "Date : 📅 2026-06-15" },
  { name: "jira-ticket-link", markdown: "Voir [DEP-918](https://example.atlassian.net/browse/DEP-918) ici.", jira: true },
  { name: "jira-ticket-link-noconfig", markdown: "Voir [DEP-918](https://example.atlassian.net/browse/DEP-918) ici." },
  { name: "jira-datasource-link", markdown: "[🔗 Tableau Jira](https://example.atlassian.net/issues/?jql=x)" },
  { name: "jira-datasource-link-no-emoji", markdown: "[Tableau Jira](https://example.atlassian.net/issues/?jql=x)" },
  { name: "page-link", markdown: "Voir [la *spec*](<confluence-page://EP/SOLU [DEP-7] Spec?card=inline#Contexte>), [](<confluence-page:Sans corps>) et [x](confluence-page:Titre%20%3F)." },
  { name: "user-mention-link", markdown: "Merci de contacter [@Jean Dupont](user:jdupont) pour toute question." },
  { name: "raw-html-underline", markdown: "Texte <u>souligné</u> ici." },
  { name: "raw-html-color-span", markdown: 'Texte <span style="color: rgb(255,86,48);">rouge</span> ici.' },
  { name: "raw-html-comment", markdown: "Avant <!-- commentaire --> après." },
  { name: "raw-html-sub-sup", markdown: "H<sub>2</sub>O et x<sup>2</sup>." },
  {
    name: "raw-html-preserved-macro",
    markdown:
      'Avant\n\n<div data-confluence-macro-preserved="1">&lt;ac:structured-macro ac:name="native-embed:whiteboard"&gt;&lt;ac:parameter ac:name="url"&gt;https://x/wb&lt;/ac:parameter&gt;&lt;/ac:structured-macro&gt;</div>\n\nAprès',
  },
  {
    name: "raw-html-table-complex",
    markdown:
      '<table><tbody><tr><td><blockquote data-macro-type="info"><p>Volet info</p></blockquote></td><td><p>texte <a href="https://example.atlassian.net/browse/DEP-918">DEP-918</a></p></td></tr></tbody></table>',
    jira: true,
  },
  {
    name: "raw-html-table-code",
    markdown:
      '<table><tbody><tr><td><pre><code class="language-python">print(1)</code></pre></td></tr></tbody></table>',
  },
  {
    name: "raw-html-table-img",
    markdown:
      '<table><tbody><tr><td><img src="img/x.png" alt="x.png"></td><td><img src="https://e.com/y.png" alt=""></td><td><img src="img/z.png" alt="z.png" title="confluence-page://EP/Autre &amp; Cie"></td></tr></tbody></table>',
  },
  {
    name: "raw-html-table-tasklist",
    markdown:
      '<table><tbody><tr><td><div data-ac-task-list="1"><div data-ac-task="1" data-status="incomplete">Tache 1</div><div data-ac-task="1" data-status="complete">Tache 2<div data-ac-task-list="1"><div data-ac-task="1" data-status="incomplete">Sous tache 1</div></div></div></div></td></tr></tbody></table>',
  },
  { name: "empty", markdown: "" },
  { name: "only-whitespace", markdown: "   \n\n  \n" },
  { name: "multiple-blank-lines", markdown: "Para 1\n\n\n\n\nPara 2" },
];

// ---------------------------------------------------------------------------
// Confluence → Markdown
// ---------------------------------------------------------------------------

const WHITEBOARD =
  '<ac:structured-macro ac:name="native-embed:whiteboard" ac:schema-version="1" ac:macro-id="d5f6f9bb"><ac:parameter ac:name="alignment">center</ac:parameter><ac:parameter ac:name="url">https://example.atlassian.net/wiki/spaces/DA/whiteboard/5874614331</ac:parameter><ac:parameter ac:name="alwaysShowTitle">false</ac:parameter><ac:parameter ac:name="height">600</ac:parameter></ac:structured-macro>';

const DRAWIO_ADF =
  '<ac:adf-extension><ac:adf-node type="extension"><ac:adf-attribute key="extension-key">1afdce52/static/drawio</ac:adf-attribute><ac:adf-attribute key="extension-type">com.atlassian.ecosystem</ac:adf-attribute><ac:adf-attribute key="text">Diagramme draw.io</ac:adf-attribute><ac:adf-attribute key="layout">default</ac:adf-attribute><ac:adf-attribute key="local-id">299deeb5</ac:adf-attribute></ac:adf-node><ac:adf-fallback>fallback</ac:adf-fallback></ac:adf-extension>';

const JIRA_DATASOURCE =
  '<table data-table-width="1800" data-layout="default" ac:local-id="9a33"><tbody><tr><td ac:local-id="d1f4"><p local-id="4ba0" /><a href="https://example.atlassian.net/issues/?jql=text%20~%20%22DEP-918%22" local-id="9d31" data-card-appearance="block" data-datasource="{&quot;id&quot;:&quot;d8b7&quot;}">https://example.atlassian.net/issues/?jql=text</a></td></tr></tbody></table>';

// Mêmes attributs que JIRA_DATASOURCE, mais data-card-appearance avant href sur la balise <a> -
// verrouille le fait que l'ordre des attributs n'affecte pas la conversion.
const JIRA_DATASOURCE_ATTRS_REVERSED =
  '<a data-card-appearance="block" local-id="9d31" href="https://example.atlassian.net/issues/?jql=text%20~%20%22DEP-918%22" data-datasource="{&quot;id&quot;:&quot;d8b7&quot;}">https://example.atlassian.net/issues/?jql=text</a>';

// Carte "block" sans href (lien cassé/non résolu) - doit rester telle quelle, non convertie.
const JIRA_DATASOURCE_NO_HREF =
  '<a data-card-appearance="block" local-id="9d31" data-datasource="{&quot;id&quot;:&quot;d8b7&quot;}">Contenu introuvable</a>';

export const XML_CASES: XmlCase[] = [
  {
    name: "generated-info-block",
    xml: '<ac:structured-macro ac:name="info"><ac:rich-text-body><p><strong>Généré le :</strong> 2026-06-15</p></ac:rich-text-body></ac:structured-macro><p>Contenu réel.</p>',
  },
  {
    name: "generated-info-block-entities",
    xml: '<ac:structured-macro ac:name="info" ac:schema-version="1"><ac:rich-text-body>\n    <p><strong>G&eacute;n&eacute;r&eacute; le :</strong> 2026-11-27T11:29:42.054Z</p>\n  </ac:rich-text-body></ac:structured-macro>\n\n<h1>Titre</h1>',
  },
  {
    name: "info-panel-before-generated-block",
    xml: '<ac:structured-macro ac:name="info"><ac:rich-text-body><p>Panneau à garder.</p></ac:rich-text-body></ac:structured-macro><ac:structured-macro ac:name="info"><ac:rich-text-body><p><strong>Généré le :</strong> 2026-06-15</p></ac:rich-text-body></ac:structured-macro><p>Contenu réel.</p>',
  },
  {
    name: "toc-macro",
    xml: '<ac:structured-macro ac:name="toc"><ac:parameter ac:name="type">list</ac:parameter></ac:structured-macro><p>Après TOC.</p>',
  },
  {
    name: "toc-self-closing",
    xml: '<ac:structured-macro ac:name="toc" />\n<p>Après TOC.</p>',
  },
  {
    name: "heading",
    xml: "<h1>Titre 1</h1><h2>Titre 2</h2><h3>Titre 3</h3>",
  },
  {
    name: "paragraph-inline",
    xml: "<p>Texte <strong>gras</strong> et <em>italique</em> et <code>code</code>.</p>",
  },
  {
    name: "del-underline",
    xml: "<p>texte <del>barré</del> et <u>souligné</u>.</p>",
  },
  {
    name: "color-span",
    xml: '<p>Texte <span style="color: rgb(255,86,48);">rouge</span> ici.</p>',
  },
  {
    name: "task-list-simple",
    xml: '<ac:task-list><ac:task><ac:task-id>1</ac:task-id><ac:task-status>incomplete</ac:task-status><ac:task-body><span class="placeholder-inline-tasks">Tache 1</span></ac:task-body></ac:task><ac:task><ac:task-id>2</ac:task-id><ac:task-status>complete</ac:task-status><ac:task-body><span>Tache 2</span></ac:task-body></ac:task></ac:task-list>',
  },
  {
    name: "task-list-nested",
    xml: '<ac:task-list><ac:task><ac:task-id>1</ac:task-id><ac:task-status>incomplete</ac:task-status><ac:task-body>Tache 1</ac:task-body></ac:task><ac:task><ac:task-id>2</ac:task-id><ac:task-status>complete</ac:task-status><ac:task-body>Tache 2</ac:task-body></ac:task><ac:task-list><ac:task><ac:task-id>3</ac:task-id><ac:task-status>incomplete</ac:task-status><ac:task-body>Sous tache 1</ac:task-body></ac:task></ac:task-list></ac:task-list>',
  },
  {
    name: "task-list-uuid-formats",
    xml: '<ac:task-list><ac:task ac:local-id="uuid-attr"><ac:task-id>1</ac:task-id><ac:task-status>incomplete</ac:task-status><ac:task-body>A</ac:task-body></ac:task><ac:task><ac:task-uuid>uuid-child</ac:task-uuid><ac:task-id>2</ac:task-id><ac:task-status>complete</ac:task-status><ac:task-body>B</ac:task-body></ac:task></ac:task-list>',
  },
  {
    name: "status-macro-standalone",
    xml: '<p><ac:structured-macro ac:name="status" ac:schema-version="1" ac:macro-id="b77c5b52-97e6-4ef5-b9a9-b59d3ae35866"><ac:parameter ac:name="title">NEW</ac:parameter><ac:parameter ac:name="colour">Blue</ac:parameter></ac:structured-macro></p>',
  },
  {
    name: "status-macro-inline",
    xml: '<p>Statut : <ac:structured-macro ac:name="status"><ac:parameter ac:name="title">DONE</ac:parameter><ac:parameter ac:name="colour">Green</ac:parameter></ac:structured-macro> validé.</p>',
  },
  { name: "drawio-adf", xml: DRAWIO_ADF },
  {
    name: "drawio-classic",
    xml: '<ac:structured-macro ac:name="drawio" ac:schema-version="1"><ac:parameter ac:name="diagramName">mon-diagramme.drawio</ac:parameter></ac:structured-macro>',
  },
  { name: "whiteboard-unknown-macro", xml: WHITEBOARD },
  { name: "jira-datasource-table", xml: JIRA_DATASOURCE, baseUrl: "https://example.atlassian.net/wiki" },
  {
    name: "jira-datasource-attrs-reversed",
    xml: JIRA_DATASOURCE_ATTRS_REVERSED,
    baseUrl: "https://example.atlassian.net/wiki",
  },
  { name: "jira-datasource-no-href", xml: JIRA_DATASOURCE_NO_HREF, baseUrl: "https://example.atlassian.net/wiki" },
  {
    name: "jira-inline-card",
    xml: '<p>Ticket <a href="https://example.atlassian.net/browse/DEP-918" data-card-appearance="inline"></a> ici.</p>',
    baseUrl: "https://example.atlassian.net/wiki",
  },
  {
    name: "jira-macro-old",
    xml: '<p>Ticket <ac:structured-macro ac:name="jira"><ac:parameter ac:name="key">DEP-918</ac:parameter></ac:structured-macro> ici.</p>',
    baseUrl: "https://example.atlassian.net/wiki",
  },
  {
    name: "time-datetime",
    xml: '<p>Date : <time datetime="2026-06-15">15 juin</time></p>',
  },
  {
    name: "time-self-closing",
    xml: '<p>Date : <time datetime="2026-06-15" /></p>',
  },
  {
    name: "time-no-datetime",
    xml: "<p>Date : <time>inconnu</time></p>",
  },
  {
    name: "macro-info",
    xml: '<ac:structured-macro ac:name="info"><ac:rich-text-body><p>Volet information</p></ac:rich-text-body></ac:structured-macro>',
  },
  {
    name: "macro-info-title",
    xml: '<ac:structured-macro ac:name="info"><ac:parameter ac:name="title">Mon titre</ac:parameter><ac:rich-text-body><p>Corps</p></ac:rich-text-body></ac:structured-macro>',
  },
  {
    name: "macro-note-warning-tip",
    xml: '<ac:structured-macro ac:name="note"><ac:rich-text-body><p>Note</p></ac:rich-text-body></ac:structured-macro><ac:structured-macro ac:name="warning"><ac:rich-text-body><p>Warn</p></ac:rich-text-body></ac:structured-macro><ac:structured-macro ac:name="tip"><ac:rich-text-body><p>Tip</p></ac:rich-text-body></ac:structured-macro>',
  },
  {
    name: "adf-panel-note",
    xml: '<ac:adf-extension><ac:adf-node type="panel"><ac:adf-attribute key="panel-type">note</ac:adf-attribute><ac:adf-attribute key="local-id">2c43</ac:adf-attribute><ac:adf-content><p local-id="6310">Note <strong>violette</strong></p></ac:adf-content></ac:adf-node><ac:adf-fallback><div class="panel conf-macro output-block" style="background-color: rgb(234,230,255);border-color: rgb(153,141,217);border-width: 1.0px;"><div class="panelContent" style="background-color: rgb(234,230,255);">\n<p local-id="6310">Note <strong>violette</strong></p>\n</div></div></ac:adf-fallback></ac:adf-extension>',
  },
  {
    // Panneau ADF personnalisé (couleur, icône) : non converti, préservé tel quel.
    name: "adf-panel-custom-preserved",
    xml: '<ac:adf-extension><ac:adf-node type="panel"><ac:adf-attribute key="panel-type">custom</ac:adf-attribute><ac:adf-attribute key="panel-color">#ff0000</ac:adf-attribute><ac:adf-content><p>Perso</p></ac:adf-content></ac:adf-node><ac:adf-fallback><div class="panel"><p>Perso</p></div></ac:adf-fallback></ac:adf-extension>',
  },
  {
    // Note ADF élargie (nouvel éditeur) : containerLevel ignoré, marque breakout → `{wide 1800}`.
    name: "adf-panel-note-wide",
    xml: '<ac:adf-extension><ac:adf-node type="panel"><ac:adf-attribute key="panel-type">note</ac:adf-attribute><ac:adf-attribute key="containerLevel">panel_c1</ac:adf-attribute><ac:adf-content><p>Large</p></ac:adf-content><ac:adf-mark key="breakout"><ac:adf-attribute key="mode">wide</ac:adf-attribute><ac:adf-attribute key="width">1800</ac:adf-attribute></ac:adf-mark></ac:adf-node><ac:adf-fallback><div class="panel conf-macro output-block" style="background-color: rgb(234,230,255);border-color: rgb(153,141,217);border-width: 1.0px;"><div class="panelContent" style="background-color: rgb(234,230,255);">\n<p>Large</p>\n</div></div></ac:adf-fallback></ac:adf-extension>',
  },
  {
    // Panneau personnalisé du nouvel éditeur (emoji Atlassian, couleur, largeur) → `> [panel :triangular_flag: #EFFFD6] {wide 1800}`.
    name: "custom-panel-atlassian-icon",
    xml: '<ac:structured-macro ac:name="panel" ac:schema-version="1" ac:macro-id="m1"><ac:parameter ac:name="containerLevel">panel_c1</ac:parameter><ac:parameter ac:name="panelIcon">:triangular_flag:</ac:parameter><ac:parameter ac:name="panelIconId">atlassian-triangular_flag</ac:parameter><ac:parameter ac:name="panelIconText">:triangular_flag:</ac:parameter><ac:parameter ac:name="bgColor">#EFFFD6</ac:parameter><ac:parameter ac:name="breakoutMode">wide</ac:parameter><ac:parameter ac:name="breakoutWidth">1800</ac:parameter><ac:rich-text-body><p>Objectif <strong>clair</strong></p><ac:structured-macro ac:name="info"><ac:rich-text-body><p>Imbriqué</p></ac:rich-text-body></ac:structured-macro></ac:rich-text-body></ac:structured-macro>',
  },
  {
    // Emoji Unicode, couleur seule ou rien : `> [panel 🚀]`, `> [panel #E3FCEF]`, `> [panel]`.
    name: "custom-panel-unicode-color-plain",
    xml: '<ac:structured-macro ac:name="panel"><ac:parameter ac:name="panelIcon">:rocket:</ac:parameter><ac:parameter ac:name="panelIconId">1f680</ac:parameter><ac:parameter ac:name="panelIconText">🚀</ac:parameter><ac:rich-text-body><p>Fusée</p></ac:rich-text-body></ac:structured-macro><ac:structured-macro ac:name="panel"><ac:parameter ac:name="bgColor">#E3FCEF</ac:parameter><ac:rich-text-body><p>Vert</p></ac:rich-text-body></ac:structured-macro><ac:structured-macro ac:name="panel"><ac:rich-text-body><p>Nu</p></ac:rich-text-body></ac:structured-macro>',
  },
  {
    // Ancienne macro panel (titre, bordure) : préservée telle quelle.
    name: "classic-panel-preserved",
    xml: '<ac:structured-macro ac:name="panel"><ac:parameter ac:name="title">Titre</ac:parameter><ac:parameter ac:name="borderColor">#ff0000</ac:parameter><ac:rich-text-body><p>Classique</p></ac:rich-text-body></ac:structured-macro>',
  },
  {
    // Panneau posé dans une cellule → `> [type]` ; suivi de texte inline ou tableau dans une liste → reste en HTML.
    name: "table-cell-panels",
    xml: '<table><tbody><tr><td><ac:structured-macro ac:name="note"><ac:rich-text-body><p>Avertissement</p></ac:rich-text-body></ac:structured-macro></td><td><p>Avant</p><ac:adf-extension><ac:adf-node type="panel"><ac:adf-attribute key="panel-type">note</ac:adf-attribute><ac:adf-content><p>Note</p></ac:adf-content></ac:adf-node><ac:adf-fallback><div class="panel"><p>Note</p></div></ac:adf-fallback></ac:adf-extension><p>Après</p></td></tr><tr><td><ac:structured-macro ac:name="tip"><ac:rich-text-body><p>OK</p></ac:rich-text-body></ac:structured-macro><ac:structured-macro ac:name="warning"><ac:rich-text-body><p>KO</p></ac:rich-text-body></ac:structured-macro></td><td><ac:structured-macro ac:name="info"><ac:rich-text-body><p>Info</p></ac:rich-text-body></ac:structured-macro>suite <strong>inline</strong></td></tr></tbody></table><ul><li><p>Liste</p><table><tbody><tr><td><ac:structured-macro ac:name="info"><ac:rich-text-body><p>Dans liste</p></ac:rich-text-body></ac:structured-macro></td></tr></tbody></table></li></ul>',
  },
  {
    name: "macro-expand",
    xml: '<ac:structured-macro ac:name="expand"><ac:parameter ac:name="title">Développer</ac:parameter><ac:rich-text-body><p>Texte caché</p></ac:rich-text-body></ac:structured-macro>',
  },  {
    name: "macro-code-lang",
    xml: '<ac:structured-macro ac:name="code"><ac:parameter ac:name="language">python</ac:parameter><ac:plain-text-body><![CDATA[print("hi")]]></ac:plain-text-body></ac:structured-macro>',
  },
  {
    name: "macro-code-no-lang",
    xml: '<ac:structured-macro ac:name="code"><ac:plain-text-body><![CDATA[texte brut]]></ac:plain-text-body></ac:structured-macro>',
  },
  {
    name: "macro-code-entities",
    xml: '<ac:structured-macro ac:name="code"><ac:parameter ac:name="language">html</ac:parameter><ac:plain-text-body><![CDATA[<div> & </div>]]></ac:plain-text-body></ac:structured-macro>',
  },
  {
    // Image centrée à largeur personnalisée (forme Confluence Cloud) : largeur et texte alternatif conservés.
    name: "image-attachment",
    xml: '<ac:image ac:align="center" ac:layout="center" ac:original-height="782" ac:original-width="360" ac:custom-width="true" ac:local-id="8afb1afc" ac:alt="mon image" ac:width="300"><ri:attachment ri:filename="photo.png" ri:version-at-save="1" /></ac:image>',
    imgRelPath: "img",
  },
  {
    // Image jointe à une autre page, suivie d'une image locale (ne doit pas l'englober) ; dans un tableau.
    name: "image-cross-page",
    xml: '<ac:image ac:align="center" ac:layout="center" ac:alt="a.png"><ri:attachment ri:filename="a.png" ri:version-at-save="1"><ri:page ri:content-title="IHM-008 - S&eacute;lection d&rsquo;un forfait (dates) ?" ri:version-at-save="8" /></ri:attachment></ac:image><p>Entre</p><ac:image ac:align="left" ac:layout="align-start" ac:custom-width="true" ac:alt="photo.png" ac:width="500"><ri:attachment ri:filename="photo.png" /></ac:image><table><tbody><tr><td><ac:image ac:align="center" ac:layout="center" ac:alt="b.png"><ri:attachment ri:filename="b.png"><ri:page ri:space-key="EP" ri:content-title="Autre" /></ri:attachment></ac:image></td></tr></tbody></table>',
    imgRelPath: "img",
  },
  {
    // Image dans le texte.
    name: "image-attachment-no-relpath",
    xml: '<p>Exemples : <ac:image ac:original-height="90" ac:original-width="525" ac:inline="true" ac:alt="photo.png"><ri:attachment ri:filename="photo.png" ri:version-at-save="1" /></ac:image> ici.</p>',
  },
  {
    // Ancienne forme sans attribut de mise en page : republiée centrée.
    name: "image-url",
    xml: '<ac:image><ri:url ri:value="https://example.com/x.png" /></ac:image>',
  },
  {
    // Image pleine largeur dans une colonne de mise en page.
    name: "image-full-width-layout",
    xml: '<ac:layout><ac:layout-section ac:type="two_equal"><ac:layout-cell><ac:image ac:align="center" ac:layout="full-width" ac:custom-width="true" ac:alt="photo.png" ac:width="960"><ri:attachment ri:filename="photo.png" /></ac:image><p>Texte</p></ac:layout-cell><ac:layout-cell><p>Autre</p></ac:layout-cell></ac:layout-section></ac:layout>',
    imgRelPath: "img",
  },
  {
    // Images blocs consécutives (séparées par un blanc) et nom de fichier avec espaces.
    name: "image-consecutive-spaces",
    xml:
      '<p>Avant</p>\n<ac:image ac:align="center" ac:layout="center" ac:custom-width="true" ac:alt="a.png" ac:width="360"><ri:attachment ri:filename="a.png" /></ac:image>\n' +
      '<ac:image ac:align="center" ac:layout="center" ac:alt="Diagramme sans nom (1).png"><ri:attachment ri:filename="Diagramme sans nom (1).png" /></ac:image>\n<p>Après</p>',
    imgRelPath: "img",
  },
  {
    // Vidéo jointe (affichée via `<ac:image>`) : mise en page et largeur gardées.
    name: "video-attachment",
    xml: '<p>Démo :</p><ac:image ac:align="center" ac:alt="POC demo.mp4" ac:custom-width="true" ac:layout="center" ac:width="800"><ri:attachment ri:filename="POC demo.mp4" /></ac:image><p>Fin</p>',
    imgRelPath: "img",
  },
  {
    // Vidéos blocs consécutives : pas de ligne vide en plus au re-pull.
    name: "video-consecutive",
    xml:
      '<ac:image ac:align="center" ac:layout="center" ac:alt="a.mp4"><ri:attachment ri:filename="a.mp4" /></ac:image>' +
      '<ac:image ac:align="center" ac:layout="center" ac:alt="b.mp4"><ri:attachment ri:filename="b.mp4" /></ac:image>',
    imgRelPath: "img",
  },
  {
    // Item de liste texte + image bloc : le texte garde son <p>, l'image reste sur sa ligne au re-pull.
    name: "list-item-text-image",
    xml:
      '<ul><li><p>L\'écran :</p><ac:image ac:align="left" ac:layout="align-start" ac:custom-width="true" ac:alt="a.png" ac:width="400"><ri:attachment ri:filename="a.png" /></ac:image></li><li><p>Suite</p></li></ul>',
    imgRelPath: "img",
  },
  {
    // Carte de lien dans le texte (hors Jira), dans un paragraphe et dans un tableau ; URL avec `&`.
    name: "inline-card",
    xml: '<p>Voir <a href="https://example.com/doc?a=1&amp;b=2" data-card-appearance="inline">https://example.com/doc?a=1&amp;b=2</a> ici.</p><table><tbody><tr><td><p><a href="https://example.com/b" data-card-appearance="inline">https://example.com/b</a></p></td></tr></tbody></table>',
  },
  {
    name: "table-cell-single-p",
    xml: "<table><tbody><tr><th><p><strong>Table 1</strong></p></th><th><p><strong>Table 2</strong></p></th></tr><tr><td><p>elm 1</p></td><td><p>elm 2</p></td></tr></tbody></table>",
  },
  {
    name: "table-cell-br",
    xml: "<table><tbody><tr><th><p>A</p></th><th><p>B</p></th></tr><tr><td><p>ligne 1<br /><br />ligne 2</p></td><td><p>x</p></td></tr></tbody></table>",
  },
  {
    name: "table-colgroup-layout",
    xml: '<table data-table-width="1800" data-layout="align-start" ac:local-id="t1"><colgroup><col style="width: 226.0px;" /><col style="width: 532.0px;" /></colgroup><tbody><tr><th><p>A</p></th><th><p>B</p></th></tr><tr><td rowspan="2" data-highlight-colour="#f4f5f7"><p>x</p></td><td style="text-align: right;"><p>1</p></td></tr><tr><td><p>2</p></td></tr></tbody></table>',
  },
  {
    name: "table-colgroup-rowspan-status",
    xml: '<table><colgroup><col style="width: 100.0px;" /><col style="width: 200.0px;" /></colgroup><tbody><tr><td rowspan="2"><p>x</p></td><td><p><ac:structured-macro ac:name="status"><ac:parameter ac:name="title">OK</ac:parameter><ac:parameter ac:name="colour">Green</ac:parameter></ac:structured-macro></p></td></tr><tr><td><p>y</p></td></tr></tbody></table>',
  },
  {
    name: "table-cell-multi-block",
    xml: '<table><tbody><tr><td><p>para 1</p><p>para 2</p></td><td><blockquote data-macro-type="info"><p>info</p></blockquote></td></tr></tbody></table>',
  },
  {
    // Plusieurs <p> : ne pas fusionner (auparavant `<td>A</p><p>B</td>`, HTML invalide).
    name: "table-cell-multi-paragraph",
    xml: '<table><tbody><tr><td><p local-id="1">Para A</p><p local-id="2">Para B</p></td><td><p>Seul</p></td></tr></tbody></table>',
  },
  {
    // <p> + liste : ne pas déborder jusqu'au `</p></td>` de la cellule voisine.
    name: "table-cell-p-then-list",
    xml: "<table><tbody><tr><td><p>Intro</p><ul><li><p>item</p></li></ul></td><td><p>Voisine</p></td></tr></tbody></table>",
  },
  {
    // <p> stylé : conservé (alignement), un <p> à local-id seul reste dépliable.
    name: "table-cell-styled-paragraph",
    xml: '<table><tbody><tr><th><p style="text-align: center;"><strong>Nombre de test</strong></p></th><th><p local-id="abc">Simple</p></th></tr></tbody></table>',
  },
  {
    // `\b` : <pre> n'est pas un <p> - la cellule reste une cellule à paragraphe unique.
    name: "table-cell-paragraph-with-pre",
    xml: "<table><tbody><tr><td><p>avant <pre>x</pre> après</p></td></tr></tbody></table>",
  },
  {
    name: "hr-with-attrs",
    xml: '<p>Avant</p><hr data-x="1" /><p>Après</p>',
  },
  {
    // Sans résolution de noms (pas de fetchUserName) : libellé « Utilisateur inconnu ».
    name: "user-mention",
    xml: '<p>Mention à <ri:user ri:account-id="712020:70035bdf" ri:local-id="7fcbba39" /></p>',
  },
  {
    name: "user-mention-ac-link",
    xml: '<p>Présentation par <ac:link><ri:user ri:account-id="712020:91979af7" ri:local-id="0b796cce" /></ac:link></p>',
  },
  {
    name: "user-mention-two-in-paragraph",
    xml: '<p><ac:link><ri:user ri:account-id="712020:aaaa" /></ac:link> et <ac:link><ri:user ri:local-id="x" ri:account-id="712020:bbbb" /></ac:link> valident.</p>',
  },
  {
    // Table → HTML brut au pull : la mention y reste `<a href="user:…">`, reconvertie par sanitizeRawHtml au publish.
    name: "user-mention-in-table-cell",
    xml: '<table><tbody><tr><td><p>Présentation par <ac:link><ri:user ri:account-id="712020:aaaa" ri:local-id="1" /></ac:link></p><p>Démonstration par <ac:link><ri:user ri:account-id="712020:bbbb" ri:local-id="2" /></ac:link></p></td></tr></tbody></table>',
  },
  {
    name: "nested-list-in-cell",
    xml: "<table><tbody><tr><td><ul><li><p>Liste 1</p></li><li><p>Liste 2</p><ul><li><p>Sous liste 1</p></li></ul></li></ul></td></tr></tbody></table>",
  },
  {
    name: "ordered-list-in-cell",
    xml: '<table><tbody><tr><td><ol start="1"><li><p>Numéro 1</p></li><li><p>Numéro 2</p><ol start="1"><li><p>Sous numero a</p></li></ol></li></ol></td></tr></tbody></table>',
  },
  {
    name: "status-entities",
    xml: '<p><ac:structured-macro ac:name="status" ac:schema-version="1"><ac:parameter ac:name="title">Tr&egrave;s bien &amp; fini</ac:parameter><ac:parameter ac:name="colour">Green</ac:parameter></ac:structured-macro></p>',
  },
  {
    name: "code-in-html-table-nbsp",
    xml: '<table><tbody><tr><td><p>a</p><ac:structured-macro ac:name="code"><ac:plain-text-body><![CDATA[x = 1 < 2]]></ac:plain-text-body></ac:structured-macro></td></tr></tbody></table>',
  },
  {
    name: "native-quote",
    xml: "<blockquote><p>Citation native</p></blockquote><p>Après.</p>",
  },
  {
    name: "code-trailing-space",
    xml: '<ac:structured-macro ac:name="code"><ac:parameter ac:name="language">bash</ac:parameter><ac:plain-text-body><![CDATA[echo a  \necho b]]></ac:plain-text-body></ac:structured-macro>',
  },
  {
    name: "intraword-emphasis",
    xml: '<p>des <em>x</em>s, comptes<em>.</em> et Nom<strong><span style="color: rgb(255,86,48);">*</span></strong> fin</p>',
  },
  {
    // `=` en tête d'un nœud texte mais en milieu de ligne : pas d'antislash (sinon instable au republish).
    name: "line-start-escape-mid-line",
    xml: '<p><del>Rue</del><strong><span style="color: rgb(255,86,48);">* </span>=&gt; x</strong></p><p>- pas une liste</p>',
  },
  {
    name: "attachment-link",
    xml: '<p>Voir <ac:link><ri:attachment ri:filename="Spec v2.pdf" /><ac:plain-text-link-body><![CDATA[la spec]]></ac:plain-text-link-body></ac:link>.</p>',
    imgRelPath: "img",
  },
  {
    // Lien de page : titre, espace, ancre (encodée, gardée brute), apparence, libellé riche ; sans corps ; dans un tableau HTML.
    name: "page-link",
    xml: '<p>Voir <ac:link ac:local-id="l1" ac:card-appearance="inline" ac:anchor="Modif-de-l\'%C3%A9cran-%3F"><ri:page ri:space-key="EP" ri:content-title="SOLU [DEP-507] Acc&egrave;s" ri:version-at-save="3" /><ac:link-body>SOLU - <em>Acc&egrave;s</em></ac:link-body></ac:link> et <ac:link><ri:page ri:content-title="Sans corps" /></ac:link>.</p><table><tbody><tr><td><p><ac:link><ri:page ri:content-title="A/B (v2) ? 100% &amp; &lt;x&gt;" /><ac:link-body>A &amp; B</ac:link-body></ac:link></p></td></tr></tbody></table>',
  },
  {
    // Emoji Atlassian ↔ `:code:` (aussi dans un tableau HTML), Unicode ↔ caractère, legacy ; `:info:` dans du code reste du texte.
    name: "emoticons",
    xml: '<p>OK <ac:emoticon ac:name="tick" ac:emoji-shortname=":check_mark:" ac:emoji-id="atlassian-check_mark" ac:emoji-fallback=":check_mark:" /> et <ac:emoticon ac:name="error" ac:emoji-shortname=":warning:" ac:emoji-id="26a0" ac:emoji-fallback="⚠️" /> puis <ac:emoticon ac:name="smile" /></p><p><code>a :info: b</code></p><table><tbody><tr><td><p>(<ac:emoticon ac:name="information" ac:emoji-shortname=":info:" ac:emoji-id="atlassian-info" ac:emoji-fallback=":info:" /> note)</p><ul><li><p>x</p></li></ul></td></tr></tbody></table>',
  },
  {
    // Sections pleine largeur déballées, colonnes en commentaires `<!-- layout … -->`, cellule vide conservée.
    name: "layouts",
    xml: '<ac:layout><ac:layout-section ac:type="fixed-width" ac:breakout-mode="default"><ac:layout-cell><p>Intro</p></ac:layout-cell></ac:layout-section><ac:layout-section ac:type="two_equal" ac:breakout-mode="wide" ac:breakout-width="845"><ac:layout-cell><h2>Gauche</h2><ul><li><p>a</p></li></ul></ac:layout-cell><ac:layout-cell><p>Droite</p></ac:layout-cell></ac:layout-section><ac:layout-section ac:type="three_with_sidebars" ac:breakout-mode="default"><ac:layout-cell><p>A</p></ac:layout-cell><ac:layout-cell><p /></ac:layout-cell><ac:layout-cell><p>C</p></ac:layout-cell></ac:layout-section><ac:layout-section ac:type="fixed-width" ac:breakout-mode="default"><ac:layout-cell><p>Fin</p></ac:layout-cell></ac:layout-section></ac:layout>',
  },
  {
    // Commentaires inline : marqueurs réinjectés au publish depuis la page actuelle (texte simple, gras, cellule).
    name: "inline-comments",
    xml: '<p>Un <ac:inline-comment-marker ac:ref="c1">texte commenté</ac:inline-comment-marker> et <strong><ac:inline-comment-marker ac:ref="c2">du gras</ac:inline-comment-marker></strong>.</p><table><tbody><tr><td><p><ac:inline-comment-marker ac:ref="c3">cellule</ac:inline-comment-marker></p></td></tr></tbody></table>',
  },
];
