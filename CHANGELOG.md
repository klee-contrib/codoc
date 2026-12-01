# Changelog

Toutes les modifications notables de ce projet sont documentées ici.

Le format suit [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/), et ce projet suit le
[Semantic Versioning](https://semver.org/lang/fr/).

## [Non publié]

### Ajouté

- `maintainedIn: both` : doc modifiable dans le code et dans Confluence. `codoc sync` reprend les
  modifications des deux côtés depuis le dernier sync (`codoc.lock` mémorise la version Confluence et une
  empreinte du `.md`, sans copie de la doc) ; si les deux ont bougé, merge 3-way (base : version Confluence
  du dernier sync) et publication d'une seule version fusionnée. Conflits résolus dans un outil de merge
  externe (`mergeTool` / `CODOC_MERGE_TOOL` : `vscode`, `idea`, `none` ou commande perso) ; ignorés en CI.
- `codoc audit-conversion [url]` : mesure, sans rien modifier, ce qu'un aller-retour pull → publish ferait
  perdre à chaque page Confluence (macros, attributs, mentions, texte) : score de fidélité par page, pertes
  les plus fréquentes et rapport markdown détaillé avec les diffs du Storage Format (`codoc-audit.md`).
  Signale aussi les pages au markdown instable (re-pull après publish ≠ pull, première ligne qui diffère) ;
  le sommaire ajouté par `generateSummary` est compté à part, hors score.
- Marqueur `> [quote]` : citation Confluence native (`<blockquote>`), distincte du `>` nu qui publie une
  macro info ; le pull l'utilise pour les citations natives.
- Marqueurs `> [success]` (panneau vert « Réussite », alias `[tip]`) et `> [error]` (panneau rouge
  « Erreur »).
- Images jointes à une autre page Confluence (`<ri:attachment>` + `<ri:page>`) : téléchargées au pull
  depuis la page source et écrites `![nom](img/nom "confluence-page://ESPACE/Titre")` (`<img title="…">`
  dans un tableau HTML) ; le publish redonne la référence à la page source, sans re-téléverser l'image.
- Diagrammes draw.io : le pull écrit la source `.drawio` à côté du PNG rendu (`img/Archi.png` +
  `img/Archi.drawio`), même si le rendu échoue. Au publish, une image accompagnée de son `.drawio` local
  redevient une macro draw.io avec le `.drawio` en pièce jointe : le diagramme reste éditable dans
  Confluence au lieu d'être remplacé par son image. Paramètres d'affichage d'origine (zoom, lightbox,
  taille…) non conservés ; la pièce jointe est republiée sous le nom `Archi.drawio`.
- `codoc sync` (`maintainedIn: both`) : modifier seulement un `.drawio` local compte comme une
  modification locale (republiée). `codoc.lock` mémorise l'empreinte de chaque diagramme
  (`drawioHashes`) ; si la doc a bougé des deux côtés, chaque diagramme est repris entier du côté qui
  l'a modifié, avec une question en cas de modification des deux côtés (doc ignorée hors terminal
  interactif). Un diagramme modifié sur Confluence sans nouvelle version de page est aussi détecté
  (pièce jointe `.drawio` comparée à son empreinte). Le PNG local n'est pas régénéré depuis un
  `.drawio` édité en local.

### Corrigé

- `pull` : le bandeau « Généré le » n'était pas retiré quand Confluence le stocke en entités HTML
  (`G&eacute;n&eacute;r&eacute;`) ; il réapparaissait dans le `.md` et le rendait instable.
- `publish` : balises vides d'un bloc HTML brut (`<br>`, `<col>`, `<hr>`) fermées (`<br />`) pour un
  Storage Format XHTML valide.
- Aller-retour pull → publish → pull des pages Confluence : le `.md` re-pullé est désormais identique au
  premier (seules restent instables les pages dont le `colgroup` est retiré au publish, cf. tableaux
  ci-dessous). Corrections principales :
  - listes sans ligne vide, listes adjacentes fusionnées, items et cellules à un seul paragraphe ;
  - structure des tableaux HTML normalisée, langage des blocs de code ;
  - paragraphes vides, blancs et `<br>` en bord de bloc, URLs nues, `data-highlight-colour` ;
  - macros inconnues (y compris imbriquées) conservées avec leur XML d'origine, draw.io inclus
    (toujours éditable ; texte alternatif = nom du PNG) ;
  - entités HTML : titres de macro status non doublés (`&amp;amp;`), `&nbsp;` décodé dans le code brut ;
  - espaces de fin de ligne conservés dans les blocs de code ;
  - gras / italique au milieu d'un mot émis en `*` ou `<em>`/`<strong>` pour rester interprétés ;
  - échappements de début de ligne (`\=`, `\-`, `\#`…) appliqués seulement en vrai début de ligne ;
  - liens vers une pièce jointe (`<ac:link>` + `ri:attachment`) : perdus au pull, ils deviennent
    `[libellé](img/fichier)` (fichier téléchargé) et redonnent le même lien au publish ; pièces jointes
    envoyées sous leur nom d'origine ;
  - liens vers une page Confluence (`<ac:link>` + `ri:page`) : réduits à leur texte au pull (perdus sans
    libellé), ils deviennent `[libellé](<confluence-page://ESPACE/Titre?card=inline#ancre>)` (espace,
    apparence et ancre optionnels), y compris dans les tableaux HTML, et redonnent le même lien au publish ;
  - panneaux info / note / avertissement / réussite / erreur : la note violette (extension ADF) était
    perdue au pull ; dans un tableau, les panneaux sont désormais écrits `> [type]` comme hors tableau ;
  - images jointes à une autre page : perdues au pull, elles avalaient aussi l'image suivante ;
  - images : taille, alignement, mise en page et texte alternatif conservés. Image centrée sans largeur
    → `![alt](img/a.png)` (chemin entre `<…>` s'il contient espaces ou parenthèses, auparavant cassé) ;
    sinon `<img src alt width data-layout>` seule dans son paragraphe. Au publish, une image seule dans
    son paragraphe est une image bloc centrée, une image dans du texte reste dans la ligne ;
  - vidéos jointes (affichées via `<ac:image>`) : perdues au pull, elles deviennent
    `<video src="img/x.mp4" controls width data-layout>` et redonnent la vidéo au publish ;
  - cartes de lien dans le texte (smart links) : perdues au pull, elles deviennent `<https://…>` (attribut
    `data-card-appearance` gardé dans les tableaux HTML) ; un autolien `<https://…>` écrit à la main est
    donc publié en carte, une URL nue reste un lien simple ;
  - mises en page en colonnes (`ac:layout`) : perdues au pull, elles deviennent des commentaires HTML
    invisibles au rendu (`<!-- layout two_equal wide -->`, `<!-- column -->`, `<!-- /layout -->`) autour du
    markdown de chaque colonne ; les sections pleine largeur à une colonne restent du markdown simple ;
  - emojis (`ac:emoticon`) : perdus au pull, les emojis Atlassian deviennent `:code:` (`:info:`,
    `:check_mark:`…, republiés en emoji) et les emojis Unicode le caractère lui-même (⚠️) ;
  - commentaires inline : le publish effaçait leurs marqueurs (`ac:inline-comment-marker`), détachant les
    commentaires du texte. Au publish d'une page existante, les marqueurs de la version actuelle sont remis
    autour du même texte ; si ce texte a changé, le commentaire se détache et un avertissement le signale ;
  - URLs avec `&` en autolien ou URL nue : publiées doublement échappées (`&amp;amp;`) ;
  - item de liste texte + bloc (image, code, tableau) : le texte perdait son `<p>`, et l'image se
    retrouvait collée au texte au re-pull.

### Modifié

- `maintainedIn` devient optionnel et vaut `both` par défaut : une entrée `codoc.yaml` sans
  `maintainedIn` (auparavant traitée comme `code`) est désormais synchronisée dans les deux sens.
  Ajouter `maintainedIn: code` pour garder l'ancien comportement.
- `pull` et `publish` proposent `both` par défaut pour `--maintained-in`.
- `pull` : tous les tableaux restent en HTML (plus de tableau markdown `| … |`) ; largeurs de colonnes
  (`colgroup`), `data-layout`, `data-table-width`, fusions et couleurs de cellules sont conservées et
  republiées. Exception au publish : le `colgroup` d'un tableau qui combine `rowspan` et macro status est
  retiré (bug connu du Fabric editor).
- **Rupture** : les marqueurs `> [type]` suivent les noms des panneaux de l'éditeur Confluence. `[note]`
  publie la note violette (avant : panneau jaune), `[warning]` le panneau jaune « Avertissement » (avant :
  rouge), `[error]` le panneau rouge. Un `.md` existant change donc de couleur au prochain publish :
  remplacer `[warning]` par `[error]` puis `[note]` par `[warning]` pour garder les couleurs actuelles
  (ou re-pull la page).

## [0.3.0] - 2026-10-13

### Ajouté

- Identifiants partagés entre projets : `~/.env-codoc` (dossier utilisateur) est lu en plus du
  `.env-codoc` et du `.env` du projet. Priorité : variable déjà exportée → `.env-codoc` → `.env` →
  `~/.env-codoc` ; une ligne vide (`CLÉ=`) ne masque plus la valeur d'un fichier suivant.

### Modifié

- Sauvegarde d'un identifiant saisi en console : choix entre le `.env-codoc` du projet, `~/.env-codoc`
  (tous les projets) ou aucune sauvegarde, au lieu d'une simple confirmation pour `.env-codoc`. Un
  avertissement est affiché si le `.env-codoc` du projet n'est pas dans le `.gitignore`.
- Les messages d'identifiant manquant indiquent `.env-codoc ou ~/.env-codoc`.

## [0.2.2] - 2026-10-13

### Ajouté

- `codoc sync` : un lien relatif vers un `.md` local déjà publié pointe vers sa page Confluence
  (retrouvée dans `codoc.lock`, ancre abandonnée) au lieu du fichier source GitLab ; à défaut, lien
  GitLab avec un avertissement.

- Graphiques vivants : les blocs ` ```eazybi-report ` et ` ```jira-chart ` (JSON) sont publiés en
  macros Confluence `jira-report-gadget` (rapport eazyBI) et `jirachart` (graphique Jira, ex.
  "Créés vs résolus"), affichées en direct plutôt qu'en image. Une image locale précédée de
  `<!-- eazybi-preview -->` / `<!-- jira-chart-preview -->` sert d'aperçu hors Confluence et est
  retirée à la publication.

- `codoc publish --prefix <préfixe>` : préfixe le titre de la page publiée (ou celui de chaque page,
  pour un dossier), sans passer par `codoc.yaml`. Résolu comme `--title` (flag → config existante,
  sinon prompt, vide accepté) et persisté dans `codoc.yaml` (`confluence.titlePrefix`) au même titre
  que `--title`/`--parent-page` si l'entrée est ajoutée à la config.

### Corrigé

- Diagrammes Mermaid `classDiagram` (jusqu'ici uniquement `graph`/`flowchart`) : chaque classe
  (`class Nom{ … }`, avec stéréotype `<<Enum>>`/`&lt;&lt;Enum&gt;&gt;` et champs), les associations
  avec cardinalités (`A "0..1" --> "0..*" B`), l'héritage (`A <|-- B`) et les références sans corps
  vers une classe définie ailleurs (`class Nom:::style`) sont maintenant reconnus au lieu de
  disparaître silencieusement ou de déclencher un avertissement "syntaxe d'arête non reconnue" sur
  chaque relation - cas réel : `depositaires/model/doc/*-mdd.md`.

### Modifié

- Résolution des informations (`publish`, `pull`, `sync`, `tree`, `agent-context`) : flag CLI →
  variable d'environnement ou `codoc.yaml` → prompt console, ce dernier seulement dans un terminal
  interactif. Hors TTY (CI), une question avec valeur par défaut la prend ; sinon la commande échoue
  dès le démarrage en listant toutes les valeurs manquantes et où les renseigner. Un `baseUrl` ou
  `spaceKey` absent de `codoc.yaml` est demandé mais jamais écrit (le bloc à ajouter est affiché).
- `codoc agent-context` sans `--target` : demande désormais toujours interactivement quelle(s)
  cible(s) générer, plutôt que de régénérer silencieusement les cibles déjà présentes sur le disque.
  Génère toujours en écrasant le fichier existant de la cible choisie, comme avant.
- Diagrammes draw.io générés depuis un bloc ` ```mermaid ` (mode sans subgraph) : mise en page
  automatique via [dagre](https://github.com/dagrejs/dagre) - le même moteur de layout par rangs que
  Mermaid utilise lui-même en interne - à la place de l'ancien placement fait main (BFS + tri
  barycentrique, cases de taille fixe quel que soit le texte). Chaque boîte est maintenant
  dimensionnée selon son contenu. En conséquence, `drawio.edgeStyle`/`edgeAnchor`/`colWidth`/`rowStep`
  n'existent plus dans `codoc.yaml` (plus rien à régler pour un rendu correct) - seuls `macroName` et
  `width` restent configurables.

## [0.2.1] - 2026-09-14

### Ajouté

- Extraits Confluence réutilisables (« excerpt ») : un bloc markdown délimité par `<!-- excerpt -->`
  et `<!-- /excerpt -->` (ou `<!-- excerpt:nom -->` pour un extrait nommé) est publié comme une macro
  `excerpt`, incluable ailleurs via `Excerpt Include`. La republication de la page source (mise à jour
  en place, même pageId) ne casse pas les inclusions posées sur d'autres pages.

## [0.2.0] - 2026-09-14

### Corrigé

- Diagrammes Mermaid : les arêtes labellisées (`-->|label|` et `-- label -->`) étaient silencieusement
  ignorées - ni rendues, ni signalées. Elles sont maintenant supportées (label inclus sur le diagramme
  draw.io généré), et toute arête référençant un nœud jamais déclaré (`A["label"]`), chaînée sur une
  seule ligne (`A --> B --> C`, non supporté) ou dont le label contient un `|` littéral produit un
  avertissement explicite au lieu de disparaître sans trace.
- `codoc.yaml` : l'ajout d'un environnement Atlassian ad-hoc (via `pull`/`publish` hors config) ne peut
  plus créer une clé en double (YAML invalide) si le même environnement est ajouté deux fois dans le
  même process.

### Ajouté

- `codoc pull` et `codoc publish` sont utilisables hors scope de projet : sans `codoc.yaml` (ou sans
  environnement Atlassian déclaré), ils demandent directement l'URL de base Confluence, le
  `spaceKey` (déduit automatiquement de l'URL au format Confluence Cloud standard
  `/spaces/<clé>/...` si possible, sinon demandé - obligatoire pour `publish`, optionnel pour un
  `pull` isolé) et les identifiants, puis proposent d'ajouter l'environnement à `codoc.yaml` en fin
  de commande pour que ces identifiants soient réutilisables la prochaine fois.
- `parsePageUrl` extrait aussi `spaceKey` de l'URL quand elle est présente (`/spaces/<clé>/...`).
- `autoUpdate: false` dans `codoc.yaml` pour désactiver la mise à jour automatique de codoc (voir le
  README et docs/Configuration).
- Tests sur `codoc.lock`, l'orchestration de `codoc pull`, le pipeline d'images draw.io et la couche
  client HTTP Confluence (`src/clients/confluence/**`), jusqu'ici non couverts.

### Modifié

- Le workflow `publish` rejoue désormais typecheck/lint/tests avant `npm publish`, pour ne jamais
  publier un tag qui ne les a pas passés.

## [0.1.2] et versions antérieures

Historique antérieur à ce fichier - voir les tags git et [la liste des versions sur npm](https://www.npmjs.com/package/codoc-cli?activeTab=versions).
