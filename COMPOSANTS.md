# Composants Confluence — syntaxe markdown codoc

Référence complète : pour chaque élément Confluence, la syntaxe markdown locale (celle écrite par `codoc pull` et lue par `codoc publish`), toutes ses variantes et un exemple prêt à copier.

- [Markdown standard](#markdown-standard)
- [Panneaux](#panneaux)
- [Bloc dépliable (expand)](#bloc-dépliable-expand)
- [Citation](#citation)
- [Colonnes](#colonnes)
- [Sommaire](#sommaire)
- [Extrait](#extrait)
- [Statut](#statut)
- [Date](#date)
- [Émoticônes](#émoticônes)
- [Texte coloré et souligné](#texte-coloré-et-souligné)
- [Mention d'utilisateur](#mention-dutilisateur)
- [Liens](#liens)
- [Images](#images)
- [Diagrammes draw.io](#diagrammes-drawio)
- [Pièces jointes](#pièces-jointes)
- [Vidéos](#vidéos)
- [Liste de tâches](#liste-de-tâches)
- [Bloc de code](#bloc-de-code)
- [Swagger (OpenAPI)](#swagger-openapi)
- [Diagramme Mermaid](#diagramme-mermaid)
- [Tableaux](#tableaux)
- [Ticket Jira](#ticket-jira)
- [Graphique Jira](#graphique-jira)
- [Rapport eazyBI](#rapport-eazybi)
- [Macros non gérées](#macros-non-gérées)

---

## Markdown standard

**Confluence :** éléments HTML natifs (`<h1>`…`<h6>`, `<strong>`, `<em>`, `<code>`, `<ul>`, `<ol>`, `<hr>`…).

```md
# Titre 1
## Titre 2
### Titre 3

Texte en **gras**, en _italique_, en **_gras italique_**, ~~barré~~ et `code en ligne`.

- élément
- élément
  - sous-élément

1. premier
2. deuxième
   1. sous-étape

---

Ligne 1 du paragraphe,
suite du même paragraphe.
```

Deux listes distinctes qui se suivent : la seconde prend l'autre puce (`*` après `-`, `1)` après `1.`), sinon le markdown les fusionne.

```md
- liste A

* liste B
```

Séparateur large : `--- {wide 760}` (voir [Largeur des blocs](#largeur-des-blocs)).

---

## Panneaux

**Confluence :** macros `info`, `tip`, `note`, `warning`, et panneau note ADF.

Blockquote dont la première ligne porte un marqueur `[type]` ou `[type Titre]`. Chaque ligne du contenu commence par `> ` (ligne vide : `>`). Le contenu accepte tout le markdown : listes, code, images, tableaux, autres panneaux.

| Marqueur | Rendu Confluence | Titre |
| --- | --- | --- |
| `[info]` | macro `info` — bleu | oui |
| `[success]` | macro `tip` — vert | oui |
| `[warning]` | macro `note` — jaune | oui |
| `[error]` | macro `warning` — rouge | oui |
| `[note]` | panneau note violet (ADF) | non |

`[tip]` est accepté comme alias de `[success]`.

```md
> [info]
> Panneau info sans titre.

> [info Bon à savoir]
> Panneau info avec titre.

> [success Déploiement réussi]
> La version **2.4.0** est en production.

> [warning Attention]
> Ce traitement est irréversible :
>
> 1. sauvegarder la base ;
> 2. prévenir l'équipe.

> [error Erreur bloquante]
> Le service `auth` ne répond plus.
>
> ```bash
> kubectl logs deploy/auth
> ```

> [note]
> Panneau note violet (pas de titre possible).
```

> ⚠️ Un `>` **sans** marqueur publie un panneau **Info**. Pour une vraie citation, utiliser `> [quote]`.

### Largeur des blocs

Panneaux (sauf `[note]`), blocs dépliables, blocs de code et séparateurs acceptent un suffixe `{mode [px]}` après le marqueur : `default`, `wide` ou `full-width`, éventuellement suivi d'une largeur en pixels.

````md
> [info Large] {wide 1800}
> Panneau élargi.

> [expand Détail] {full-width}
> Contenu.

```bash {wide 760}
ls -la
```

--- {wide 760}
````

---

## Bloc dépliable (expand)

**Confluence :** macro `expand`.

Même syntaxe qu'un panneau ; le titre est le libellé cliquable. Peut contenir d'autres panneaux (préfixe `> > `).

```md
> [expand Voir le détail technique]
> Contenu replié par défaut.
>
> > [warning Point d'attention]
> > Panneau imbriqué dans le bloc dépliable.
>
> - liste
> - dans le bloc
```

---

## Citation

**Confluence :** `<blockquote>` natif.

```md
> [quote]
> La simplicité est la sophistication suprême.
>
> — Léonard de Vinci
```

---

## Colonnes

**Confluence :** `<ac:layout-section>` (mise en page en colonnes).

Commentaires HTML invisibles au rendu markdown. Uniquement au premier niveau du document (pas dans une liste ni un panneau). Ligne vide autour de chaque marqueur.

Syntaxe de l'ouverture : `<!-- layout TYPE [LARGEUR] [PX] -->`

| Type | Colonnes |
| --- | --- |
| `single` | 1 |
| `two_equal` | 2 égales |
| `two_left_sidebar` | 2, petite à gauche |
| `two_right_sidebar` | 2, petite à droite |
| `three_equal` | 3 égales |
| `three_with_sidebars` | 3, grande au centre |
| `four_equal` | 4 égales |
| `five_equal` | 5 égales |

Largeur : `default` (omise si pas de px), `wide`, `full-width`, éventuellement suivie d'une largeur en pixels.

Une section pleine largeur à une colonne (cas par défaut de Confluence) n'a **pas** de marqueur : c'est du contenu normal.

```md
<!-- layout two_equal -->

<!-- column -->

### Colonne gauche

Texte de gauche.

<!-- column -->

### Colonne droite

Texte de droite.

<!-- /layout -->

<!-- layout three_with_sidebars wide 1200 -->

<!-- column -->

Menu

<!-- column -->

Contenu principal, plus large.

<!-- column -->

Encart

<!-- /layout -->

<!-- layout two_left_sidebar full-width -->

<!-- column -->

Barre latérale

<!-- column -->

Contenu pleine largeur

<!-- /layout -->
```

---

## Sommaire

**Confluence :** macro `toc`.

La liste entre les marqueurs est **régénérée** au pull et par l'extension VS Code/Kiro ; le publish l'ignore et pose la macro. Paramètres facultatifs de la macro : `maxLevel`, `minLevel`, `style`, `type`…

```md
<!-- toc -->
<!-- /toc -->

<!-- toc maxLevel=3 minLevel=2 -->

- [Installation](#installation)
  - [Prérequis](#prérequis)
- [Utilisation](#utilisation)

<!-- /toc -->

<!-- toc type=flat style=none -->
<!-- /toc -->
```

---

## Extrait

**Confluence :** macro `excerpt` (réutilisable via « Inclure un extrait » sur d'autres pages).

Nom facultatif après `excerpt:`.

```md
<!-- excerpt -->

Extrait sans nom.

<!-- /excerpt -->

<!-- excerpt:resume-projet -->

Le projet **Dépositaires** gère les comptes des dépositaires.

<!-- /excerpt -->
```

---

## Statut

**Confluence :** macro `status` (pastille colorée).

Couleurs : `Green`, `Yellow`, `Red`, `Blue`, `Purple`, `Grey`.

```md
<span data-confluence-status="Green">VALIDÉ</span>
<span data-confluence-status="Yellow">EN COURS</span>
<span data-confluence-status="Red">BLOQUÉ</span>
<span data-confluence-status="Blue">À FAIRE</span>
<span data-confluence-status="Purple">EN REVUE</span>
<span data-confluence-status="Grey">ABANDONNÉ</span>

Statut du ticket : <span data-confluence-status="Green">DONE</span> depuis hier.
```

---

## Date

**Confluence :** élément `<time>` (pastille calendrier).

```md
Livraison prévue le 📅 2026-12-15.
```

---

## Émoticônes

**Confluence :** `<ac:emoticon>`.

Code court Atlassian entre `:` (14 codes, liste fermée). Les emoji Unicode (✅, 🚀, 🙂, 👍…) passent tels quels.

```md
:info: :check_mark: :cross_mark: :warning: :question_mark: :note: :plus: :minus:
:light_bulb_on: :light_bulb_off:
:yellow_star: :red_star: :green_star: :blue_star:
🙂 👍 ❤️
```

Tout autre code (`:tick:`, `:smile:`…) reste du texte. Au pull, les anciens emoticons Confluence (`tick`, `smile`…) sont convertis vers ces codes ou vers l'emoji Unicode.

---

## Texte coloré et souligné

**Confluence :** `<span style="color: …">` et `<u>`.

Seul l'attribut `style="color: …"` est conservé.

```md
Texte <span style="color: #de350b">rouge</span>, <span style="color: #00875a">vert</span>
et <span style="color: #0052cc">bleu</span>.

Texte <u>souligné</u>, et <u><span style="color: #de350b">souligné rouge</span></u>.
```

---

## Mention d'utilisateur

**Confluence :** `<ac:link><ri:user ri:account-id="…">`.

L'accountId se lit dans l'URL du profil Atlassian (`…/people/<accountId>`).

```md
Validé par [@Jean Dupont](user:712020:3f8a1c2e-1b2d-4c5e-9f00-123456789abc).
```

---

## Liens

| Forme | Exemple | Confluence |
| --- | --- | --- |
| Page d'un autre espace | `[spec](<confluence-page://ESPACE/Titre>)` | `<ri:page ri:space-key>` |
| Page du même espace | `[spec](<confluence-page:Titre>)` | `<ri:page>` |
| Section d'une page | `[spec](<confluence-page://ESPACE/Titre#Section>)` | `<ri:page>` + ancre |
| Autre fichier `.md` publié | `[spec](../specs/spec.md)` | `<ri:page>` |
| URL de page du même site | `[spec](https://site.atlassian.net/wiki/spaces/EP/pages/123/Titre)` | `<ri:page>` si la page est accessible |
| Ancre de la page courante | `[plus bas](#installation)` | ancre |
| Lien externe | `[Atlassian](https://www.atlassian.com)` | `<a>` |
| URL nue | `https://www.atlassian.com` | lien |
| Carte de lien (smart link) | `<https://www.atlassian.com>` | carte en ligne |

Les `<…>` autour d'un lien de page autorisent espaces, crochets et parenthèses dans le titre.

```md
Voir [la spécification](<confluence-page://EP/SOLU [DEP-7] Spécification (v2)>),
la [page du même espace](<confluence-page:Glossaire>),
la [section Installation](<confluence-page://EP/Guide de démarrage#Installation>)
et le [fichier voisin](./architecture.md).

Documentation : https://www.atlassian.com/software/confluence

Carte : <https://www.atlassian.com/software/confluence>
```

---

## Images

**Confluence :** `<ac:image>` + pièce jointe.

Les images sont dans le dossier d'images de la page (`img/` par défaut) et publiées en pièces jointes.

| Forme | Rendu |
| --- | --- |
| `![alt](img/a.png)` seule dans son paragraphe | image bloc centrée |
| `![alt](img/a.png)` dans du texte | image en ligne |
| `![alt](img/a.png "titre")` | avec titre (infobulle) |
| `![alt](<img/mon image (1).png>)` | chemin avec espaces ou parenthèses |
| `<img … width="…" data-layout="…">` | largeur et/ou alignement conservés |

La légende Confluence (`ac:caption`) est écrite dans le titre de l'image et peut contenir `<strong>`, `<em>`, `<u>`, `<s>`, `<code>` : `![a](img/a.png "Vue <strong>globale</strong>")`.

Valeurs de `data-layout` : `center`, `align-start`, `align-end`, `wrap-left`, `wrap-right`, `wide`, `full-width`.

```md
![Schéma d'architecture](img/architecture.png)

Icône en ligne ![ok](img/ok.png) au milieu du texte.

![Capture](img/capture.png "Écran de connexion")

![Avec espaces](<img/capture écran (1).png>)

<img src="img/photo.png" width="500" data-layout="align-start">

<img src="img/plan.png" width="400" data-layout="wrap-right">

<img src="img/bandeau.png" data-layout="full-width">
```

---

## Diagrammes draw.io

**Confluence :** macro draw.io + pièce jointe `.drawio`.

En local, le diagramme est un PNG (aperçu). Si un `.drawio` du **même nom** est à côté, le publish republie le diagramme draw.io éditable.

```text
img/
  flux-paiement.png      ← aperçu affiché en markdown
  flux-paiement.drawio   ← source republiée en draw.io
```

```md
![flux-paiement](img/flux-paiement.png)
```

---

## Pièces jointes

**Confluence :** macro `view-file` (aperçu du fichier).

Lien vers un fichier non image du dossier d'images.

```md
[cahier-des-charges.pdf](img/cahier-des-charges.pdf)

[planning.xlsx](img/planning.xlsx)
```

---

## Vidéos

**Confluence :** vidéo en pièce jointe (`<ac:image>`).

Pas d'équivalent markdown : HTML brut. Seule sur sa ligne avec `data-layout` = vidéo bloc ; sinon en ligne.

```md
<video src="img/demo.mp4" controls width="800" data-layout="center">
</video>

Tutoriel : <video src="img/tuto.mp4" controls></video>
```

---

## Liste de tâches

**Confluence :** `<ac:task-list>`.

Sous-tâches indentées de 2 espaces. Une tâche peut être vide (`- [ ]`).

```md
- [ ] Rédiger la spécification
- [x] Valider la maquette
- [ ] Développer
  - [x] Back-end
  - [ ] Front-end
- [ ] Recette avec [@Jean Dupont](user:712020:3f8a1c2e-1b2d-4c5e-9f00-123456789abc) le 📅 2026-12-20
```

---

## Bloc de code

**Confluence :** macro `code` (numéros de ligne).

Langages Confluence : `actionscript3`, `bash`, `csharp`, `coldfusion`, `cpp`, `css`, `delphi`, `diff`, `erlang`, `groovy`, `html`, `java`, `javafx`, `javascript`, `json`, `lua`, `none`, `perl`, `php`, `powershell`, `python`, `ruby`, `scala`, `sql`, `typescript`, `vbnet`, `xml`, `yaml`.

| Alias | Langage Confluence |
| --- | --- |
| `ts`, `tsx` | `typescript` |
| `js`, `jsx`, `mjs`, `cjs` | `javascript` |
| `sh`, `shell`, `zsh`, `fish`, `console`, `terminal` | `bash` |
| `yml` | `yaml` |
| `htm` | `html` |
| `svg` | `xml` |
| `cs`, `c#` | `csharp` |
| `c`, `c++` | `cpp` |
| `vb` | `vbnet` |
| `jsonc` | `json` |
| `text`, `txt`, `plaintext` | `none` |

Langage absent ou inconnu → `none`. Largeur : ```` ```bash {wide 760} ```` (voir [Largeur des blocs](#largeur-des-blocs)).

````md
```bash
npm install
npm run build
```

```ts
export function hello(name: string): string {
  return `Bonjour ${name}`;
}
```

```sql
SELECT id, nom FROM depositaire WHERE actif = true;
```

```
Texte brut sans coloration.
```
````

---

## Swagger (OpenAPI)

**Confluence :** extension « Open API (Swagger) Integration for Confluence » (app Forge, stockée en `ac:adf-extension`).

Le bloc contient la définition OpenAPI (YAML ou JSON), telle qu'elle est collée dans l'extension. `swagger` est accepté comme alias de `openapi`.

Réglages d'affichage facultatifs, après le langage, en `clé=valeur` (guillemets si la valeur contient des espaces) ; seuls ceux qui diffèrent de la valeur par défaut sont écrits par le pull :

| Réglage | Défaut |
| --- | --- |
| `doc-expansion` | `none` (`list`, `full`) |
| `default-model-rendering` | `example` (`model`) |
| `default-model-expand-depth`, `default-models-expand-depth` | `2` |
| `display-operation-id`, `display-request-duration`, `show-extensions`, `show-common-extensions`, `hide-url`, `proxy` | `false` |
| `tags-sorter`, `operations-sorter` | `default` |
| `supported-submit-methods` | `get, post, put, delete, head, options, patch, trace` |
| `filter`, `max-displayed-tags` | vide |
| `validator-url` | `https://online.swagger.io/validator` |
| `source-type` / `url` | `definition` / vide (`source-type=url url=https://…` : définition distante, bloc vide) |

Largeur : ```` ```openapi {wide} ```` (voir [Largeur des blocs](#largeur-des-blocs)).

Une extension qui porte des identifiants d'accès (`user-name`, `password`, `token`) ou un réglage inconnu n'est pas convertie : elle reste [préservée](#macros-non-gérées).

````md
```openapi doc-expansion=list
openapi: 3.0.3
info:
  title: Rechercher les clients
  version: 1.0.0
paths:
  /v1/customers:
    get:
      summary: Liste des clients
      responses:
        '200':
          description: OK
```
````

---

## Diagramme Mermaid

**Confluence :** macro draw.io + pièce jointe `.drawio` (diagramme éditable).

Déclarer chaque nœud (`A["libellé"]`) avant de le relier.

````md
```mermaid
flowchart LR
  A["Demande"]
  B["Validation"]
  C["Publication"]
  D["Rejet"]
  A --> B
  B -->|ok| C
  B -->|ko| D
```
````

---

## Tableaux

**Confluence :** `<table>`.

Tableau simple : syntaxe GFM.

```md
| Champ | Type | Obligatoire |
| --- | --- | :---: |
| id | entier | :check_mark: |
| nom | texte | :check_mark: |
| commentaire | texte | :cross_mark: |
```

Le pull écrit **toujours** les tableaux en HTML pour conserver : largeur (`data-table-width`), alignement (`data-layout` : `default`, `align-start`, `wide`, `full-width`…), largeurs de colonnes en px (`data-widths`), fusions (`colspan`, `rowspan`), couleur de fond (`data-bg`), alignement du texte et contenu riche (statuts, liens, images…). Forme compacte, sans perte : le publish la redéveloppe (`<colgroup>`, `<tbody>`, `data-highlight-colour`) ; l'ancienne forme reste acceptée.

Un tableau source d'un **graphique Confluence** porte `data-fragment` (et `data-fragment-name` s'il est nommé) : identifiant qui relie le graphique à ses données. Ne pas le retirer ni le modifier. Le graphique lui-même est conservé comme une [macro non gérée](#macros-non-gérées).

```html
<table data-table-width="1800" data-layout="align-start" data-widths="226 532">
<tr><th>Composant</th><th>État</th></tr>
<tr><td rowspan="2" data-bg="#f4f5f7">API</td><td style="text-align: right;"><span data-confluence-status="Green">OK</span></td></tr>
<tr><td style="text-align: right;"><span data-confluence-status="Yellow">LENT</span></td></tr>
<tr><td colspan="2"><strong>Total</strong> : 2 contrôles</td></tr>
</table>
```

---

## Ticket Jira

**Confluence :** macro `jira` (pastille du ticket).

Le texte du lien doit être **exactement** la clé du ticket et l'URL doit contenir `/browse/`. Nécessite `jira.serverId` (ou `jira.server`) dans `codoc.yaml`, sinon simple lien.

```md
Corrigé par [DEP-918](https://jira.example.com/browse/DEP-918).
```

---

## Graphique Jira

**Confluence :** macro `jirachart` (graphique dynamique).

Bloc ```` ```jira-chart ```` contenant du JSON. JSON invalide → bloc laissé tel quel.

| Clé | Obligatoire | Défaut |
| --- | --- | --- |
| `jql` | oui | — |
| `serverId` | oui | — |
| `server` | non | `System Jira` |
| `chartType` | non | `createdvsresolved` |
| `periodName` | non | `monthly` (`daily`, `weekly`, `monthly`, `quarterly`, `yearly`) |
| `daysprevious` | non | `180` |
| `isCumulative` | non | `true` |
| `showUnresolvedTrend` | non | `true` |
| `versionLabel` | non | `all` |
| `border` | non | `false` |
| `showinfor` | non | `true` |

Aperçu local facultatif : `<!-- jira-chart-preview -->` suivi d'une image juste **avant** le bloc (retirée au publish).

````md
<!-- jira-chart-preview -->
![Créés vs résolus](img/jira-chart.png)

```jira-chart
{
  "jql": "project = DEP AND type = Bug",
  "serverId": "a1b2c3d4-0000-1111-2222-333344445555",
  "periodName": "weekly",
  "daysprevious": 90,
  "isCumulative": false,
  "showUnresolvedTrend": true
}
```
````

---

## Rapport eazyBI

**Confluence :** macro `jira-report-gadget` (rapport eazyBI dynamique).

Bloc ```` ```eazybi-report ```` contenant du JSON.

| Clé | Obligatoire | Défaut |
| --- | --- | --- |
| `accountId` | oui | — |
| `reportId` | oui | — |
| `height` | non | `450` |
| `selectedPages` | non | `[]` (ex. `["[Project].[Dépositaires]"]`) |
| `showHeader` | non | `true` |
| `showBorder` | non | `true` |
| `enableExport` | non | `false` |
| `collapsed` | non | `false` |
| `disableActions` | non | `false` |
| `allowedActions` | non | `""` |

Aperçu local facultatif : `<!-- eazybi-preview -->` suivi d'une image juste **avant** le bloc.

````md
<!-- eazybi-preview -->
![Rapport vélocité](img/eazybi.png)

```eazybi-report
{
  "accountId": "12345",
  "reportId": "67890",
  "height": 600,
  "selectedPages": ["[Project].[Dépositaires]"],
  "showHeader": false,
  "enableExport": true
}
```
````

---

## Macros non gérées

**Confluence :** la macro d'origine, à l'identique.

Une macro sans équivalent markdown (ex. `children`, `recently-updated`, macros d'apps tierces) est conservée **encodée en base64** dans une balise invisible. Ne pas la modifier : elle est republiée telle quelle.

```md
<div data-confluence-macro="PGFjOnN0cnVjdHVyZWQtbWFjcm8gYWM6bmFtZT0iY2hpbGRyZW4iIC8+"></div>
```
