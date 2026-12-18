# Changelog

Toutes les modifications notables de ce projet sont documentées ici.

Le format suit [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/), et ce projet suit le
[Semantic Versioning](https://semver.org/lang/fr/).

## [Non publié]

### Ajouté

- Extension Confluence « Open API (Swagger) Integration » : convertie au pull en bloc ```` ```openapi ```` (définition
  OpenAPI en clair, réglages d'affichage non par défaut après le langage, ex. `doc-expansion=list`) et republiée en
  extension au publish, y compris dans un tableau. Une extension portant des identifiants d'accès reste préservée.

- Éditeur visuel (VS Code / Kiro et IntelliJ) :
  - multi-sélection de blocs : Ctrl+clic, Maj+clic, Maj+↑/↓ et Ctrl+A ; suppression, glisser-déposer, copier, couper et coller groupés ;
  - tableaux édités comme dans Confluence : Tab et Maj+Tab (Tab sur la dernière cellule ajoute une ligne), flèches, F2, Suppr ;
  - copier-coller de cellules au format tabulé, qui agrandit le tableau si besoin ;
  - redimensionnement des colonnes à la souris (`data-widths`) ;
  - menu ⋯ : ligne et colonne d'en-tête, déplacement de ligne et de colonne, alignement, couleur de fond (`data-bg`) et largeurs automatiques ;
  - diagrammes draw.io : « Modifier dans draw.io » sur un PNG accompagné de son `.drawio` ouvre embed.diagrams.net dans l'onglet ; l'enregistrement met à jour le `.drawio` et le PNG ;
  - rendu des diagrammes : blocs `mermaid` (bibliothèque mermaid embarquée) et PNG draw.io depuis leur `.drawio` (visualiseur draw.io embarqué), sans accès réseau ; leurs liens s'ouvrent au clic (URL, ou fichier relatif au `.md`) ;
  - palette « Insérer » / « Composant en ligne » : aperçu visuel du composant survolé ou sélectionné au clavier, rendu comme dans la page ;
  - blocs `openapi` (swagger) rendus par Swagger UI embarquée, sans accès réseau, réglages du bloc appliqués ; composant « Swagger (OpenAPI) » dans la palette « Insérer » et les commandes d'insertion.

- Publication des extensions par tag `codoc-extensions/x.y.z` (workflow `release-extensions.yml`) : Release GitHub
  avec le `.vsix` VS Code / Kiro, le `.zip` IntelliJ et `updatePlugins.xml`, dépôt de plugins à ajouter dans
  IntelliJ (`https://github.com/klee-contrib/codoc/releases/latest/download/updatePlugins.xml`) à la place du
  JetBrains Marketplace ; publication sur le Marketplace VS Code (Trusted Publishing OIDC, sans secret) et sur Open VSX si le secret `OVSX_PAT` est configuré.

- Éditeur de merge codoc (extension VS Code / Kiro) : les conflits de `sync` s'ouvrent sur trois colonnes, comme
  l'outil de merge d'IntelliJ (local | résultat | Confluence), en rendu Confluence ou en source Markdown. Choix par
  conflit (» / « / les deux / texte libre), tout local / tout Confluence. Une première page liste les docs en
  conflit (une ligne par doc, double-clic pour ouvrir son merge) ; « Terminer » sur la liste reprend le sync. Thème
  sombre. Ctrl+Z / Ctrl+Y annulent et rétablissent les choix. Le gestionnaire s'ouvre dans sa propre fenêtre
  (réglage `codoc.merge.openInWindow`).
  `CODOC_MERGE_TOOL` : `vscode` / `kiro` l'utilisent si l'extension est installée ; `code-codoc`, `kiro-codoc`,
  `code-native`, `kiro-native` imposent l'éditeur. Aussi dans le plugin IntelliJ, en fenêtres dédiées
  qui restent devant l'IDE (liste, puis une fenêtre de merge par doc) : `CODOC_MERGE_TOOL=idea-codoc`
  (`idea-native` ou `idea` : outil de merge natif d'IntelliJ, comme avant).
- `pull` / `publish` ponctuels : identifiants par défaut `CONFLUENCE_USERNAME` / `CONFLUENCE_API_KEY`, proposés s'ils sont définis, sinon demandés avec sauvegarde proposée sous ces noms.
- Emoji du titre de la page : le pull l'écrit sous le H1 (`<!-- page-emoji: 🟢 -->`), le publish et le `sync`
  l'appliquent. Sans marqueur, l'emoji de la page n'est pas modifié.
- `codoc migrate` : montée de version sans faux conflit. `codoc.lock` retient la version de codoc du format des
  `.md` suivis (`codocVersion`) ; si ce format a changé, `sync`, `pull` et `publish` avertissent et indiquent
  `codoc migrate`, qui remet les `.md` au format courant, localement (migrations `.md` → `.md` idempotentes,
  `markdown-migrations.ts`) : un `.md` non modifié le reste, un `.md` modifié aussi. Rien n'est migré d'office
  (vieilles branches). Un codoc plus ancien que le lock refuse de travailler. Vérifié : l'ancienne sortie du pull
  migrée est identique à la nouvelle (72 cas du golden master).
- `codoc jira pull` : images des pièces jointes réduites en WebP (largeur 1920 px, qualité 80 ; options
  `compressImages`, `imageMaxWidth`, `imageQuality` des lots `jira.issues`) via le module optionnel `sharp`.
  Sur un projet réel : 71 Mo → 17 Mo. Les pièces jointes sensibles (`.keystore`, `.jks`, `.p12`, `.pem`, `.key`,
  `.env`…) ne sont plus téléchargées, seulement liées vers Jira.
- `codoc agent-context` : nouvelle section « Où chercher ». Elle oriente l'agent selon la question : doc, code ou
  tickets, avec l'URL du Jira et le dossier des tickets (`doc/jira/DEP/<CLÉ>.md`) : l'agent y cherche par grep,
  dans le contenu ou le front matter `jira:` (`status:`, `sprints:`…), sans index intermédiaire.
- Index de la doc pour les agents, `.codoc/index/doc.md` : une ligne par entrée `docs:` (sujets, URL Confluence),
  ses surcharges en retrait. Réécrit par `agent-context`, `sync`, `pull` et `publish`. Une surcharge
  `keywordOverrides` dont le chemin n'existe pas est ignorée et signalée.

### Modifié

- `codoc agent-context` : contexte minimal, mesuré sur un banc de questions. Il contient l'index de la doc (mots-clés par entrée, « copie Confluence » pour les docs `maintainedIn: confluence`, sans URL) et une règle de mise à jour de la doc quand du code documenté change ; il n'impose plus de procédure de recherche ni de format de réponse. L'index est intégré au contexte : `.codoc/index/doc.md` n'est plus écrit et l'ancien est supprimé.

- `codoc sync` fonctionne comme git : analyse de toutes les docs, puis résolution des conflits, puis écriture.
  Conversion à blanc des `.md` à publier (toutes les erreurs listées, sync annulé sans rien modifier) ; questions
  (suppressions, adoptions de pages existantes) posées une seule fois, avant toute écriture ; tous les conflits
  `both` résolus en une fois à la fin de l'analyse (abandonner ne modifie ni le local ni Confluence).
- Fichiers de travail des merges rangés dans `.codoc/merge-conflicts/<chemin de la doc>/` (un dossier par doc,
  liens relatifs réécrits pour que l'aperçu et les images fonctionnent), supprimés à la fin.
- Forme compacte, sans perte, des composants écrits par `pull` (environ −8 % sur une doc réelle) : tableaux
  `data-widths="226 532"` au lieu de `<colgroup>`, `data-bg` au lieu de `data-highlight-colour`
  (`var(--ds-jeton, #hex)` → `jeton #hex`), `<tbody>` seul omis ; statut sans `style` d'aperçu ; `alt` d'image
  omis quand il vaut le nom du fichier. Le publish redéveloppe tout ; l'ancienne forme reste acceptée. Aperçu et
  éditeur visuel de l'extension affichent largeurs et couleurs (extension VS Code / Kiro 0.4.2, plugin
  IntelliJ 0.1.1) ; l'éditeur visuel tient `data-widths` à jour quand on ajoute ou supprime une colonne.
  Vérifié sur 538 pages : storage publié identique à l'ancienne forme, audit de fidélité inchangé.
- Tickets Jira plus compacts pour les agents :
  - commits liés regroupés en une ligne `git log --all --grep=<CLÉ>` ;
  - merge requests dédoublonnées, sans le préfixe « Merge request - » ;
  - mentions en `@Nom` ;
  - blocs de code de plus de 30 lignes des commentaires tronqués, avec un lien vers Jira.

  Tous les tickets sont régénérés au prochain import.
- Contexte agent réduit à l'aiguillage : il ne liste plus les docs (renvoi vers leur index, lu seulement si l'agent
  choisit la doc).

### Corrigé

- `pull`/`sync` : une macro préservée telle quelle (macro inconnue, extension, swagger avec identifiants…) perdait ses
  retours à la ligne et son indentation (blancs réduits avant l'encodage base64) : un swagger, un bloc de code ou un
  texte multiligne qu'elle porte sortait aplati, et cassé au republish. Son XML est désormais encodé intact, y compris
  dans une cellule de tableau, où il est écrit en base64 comme ailleurs (`codoc migrate` convertit l'ancienne forme).
- Swaggers déjà tirés par une version antérieure (préservés, définition aplatie, non restaurable hors ligne) :
  `codoc migrate` les signale et `sync`/`publish` refusent de publier ces `.md` tant que la page n'a pas été
  re-tirée (`codoc pull <url> --keep-existing`), au lieu de casser le swagger dans Confluence.
- Éditeur visuel : le cadre de sélection d'un tableau plus large que la page couvre tout le tableau.
- Éditeur visuel : un sommaire est un bloc à part entière, marqueurs compris : il se sélectionne (même vide), s'actualise
  avec ↻ et se supprime, se déplace ou se copie d'un coup. Avant, seule sa liste était sélectionnable.
- `codoc sync` : le premier sync d'une doc `both` (ou `code`) avec `titlePrefix` créait une page en double quand le
  titre calculé différait de la page existante (préfixe sans espace, espaces, casse). Une page au titre proche sous
  le même parent est désormais proposée à l'adoption (renommée) au lieu d'en créer une nouvelle.
- `sync`/`publish` : une page mise à jour deux fois d'affilée (contenu, puis macros draw.io) pouvait échouer en
  `409` parce que Confluence renvoyait encore l'ancienne version. Codoc part désormais de la dernière version qu'il a
  écrite et réessaie un `409` (3 fois) avec la version relue.
- `pull`/`sync` : un tableau dans un panneau, un bloc dépliable ou un élément de liste en sortait au republish
  (lignes du tableau sans le préfixe `> ` ou sans l'indentation de la puce). Ses lignes reprennent désormais ce préfixe.
- `pull`/`sync` : un graphique Confluence construit à partir d'un tableau perdait sa source au republish (marque
  de fragment du tableau et identifiants `local-id` retirés). Le tableau garde désormais `data-fragment` et le
  graphique est republié à l'identique.
- Fichiers de travail des merges : un lien dont le chemin contient une parenthèse, une apostrophe ou un
  guillemet (ou visé entre `<…>`), ou une doc dans un dossier au nom spécial (espace, `#`, parenthèses), était mal
  réécrit pour l'aperçu de l'outil de merge.

## [0.4.0] - 2026-12-07

### Ajouté

- `codoc jira pull` : import à sens unique des tickets Jira Cloud (lots `jira.issues`, requêtes JQL) en `.md`
  versionnés, `<path>/<PROJET>/<CLÉ>.md` - front matter `jira:` (champs, dont `jira.fields`), description,
  sous-tâches, liens, pièces jointes téléchargées, commentaires. Incrémental (état `jiraIssues` dans `codoc.lock`),
  suppression confirmée des tickets sortis de leur requête. Lancé aussi en fin de `codoc sync` (`--jira` /
  `--no-jira`) ; les contextes agent listent les dossiers de tickets.
- Vue Jira en lecture seule des tickets importés (extension VS Code / Kiro, réglage `codoc.jira.openInView` ;
  onglet « Jira » du plugin IntelliJ).
- Éditeur visuel des `.md` (extension VS Code / Kiro, et nouveau plugin IntelliJ) : rendu Confluence modifiable en
  place - blocs (édition, glisser, dupliquer, supprimer, copier/coller), palette de composants, tableaux GFM et
  HTML (plages, fusion, division), largeur des images et vidéos, cases de tâches. Le `.md` reste la source.
- Référence de la syntaxe Markdown de chaque composant Confluence : `COMPOSANTS.md`.
- `maintainedIn: both` : images, vidéos, pièces jointes et diagrammes draw.io modifiés des deux côtés deviennent
  des conflits de la page (version Confluence écrite en `nom.confluence.ext`, ligne du `.md` entourée de
  marqueurs) au lieu d'une question à part ; modifiés d'un seul côté, ils sont repris automatiquement
  (empreintes `mediaHashes` dans `codoc.lock`). Une image mise à jour sur Confluence est désormais re-téléchargée.
- Conflits : ouverture de l'éditeur de merge natif de l'IDE dont le terminal lance codoc (Kiro, VS Code via
  `--merge`, IntelliJ via `idea merge`), versions local / Confluence posées à côté du `.md` ; un média modifié des
  deux côtés y apparaît comme un conflit. Outil de merge `kiro`.
- Extension VS Code / Kiro : bouton « Aperçu local / Confluence » dans l'éditeur de merge d'un conflit codoc
  (rendu codoc des deux versions, images comprises).
- Noms de pièces jointes limités à 80 caractères (extension conservée, hash anti-collision) pour rester sous la
  limite de chemin de Git for Windows (260) ; avertissement au pull si un chemin la dépasse malgré tout. Les noms
  tirés avec l'ancienne limite (120) restent reconnus au publish.
- Publication refusée tant qu'un `.md` contient des marqueurs de conflit (option « garder tel quel » retirée).
- Extension VS Code : aide à la saisie de `codoc.yaml` — complétion (Ctrl+Espace, dont une entrée `docs` complète
  pour chaque `.md` non déclaré), survol explicatif de chaque attribut et diagnostics (YAML invalide, champs
  obligatoires manquants, types et valeurs incorrects, `env` inconnu, `codocId` en double, clés inconnues).
  Documentation de chaque champ enrichie (comportement quand il est absent, exemple YAML) ; mots-clés de routage
  (`keywords`) en étiquettes discrètes, `codocId` estompés, chemins en gras (couleurs `codoc.*` surchargeables,
  réglage `codoc.config.highlight`).
- Plugin IntelliJ : aide à la saisie de `codoc.yaml` par schéma JSON (complétion, documentation au survol / Ctrl+Q,
  validation) et mêmes couleurs, modifiables dans *Color Scheme › Codoc*.
- Largeur des blocs : suffixe `{mode [px]}` (`default`, `wide`, `full-width`) sur les panneaux
  (`> [info T] {wide 1800}`), blocs dépliables, blocs de code (```` ```bash {wide 760} ````) et séparateurs
  (`--- {wide 760}`) ; conservé au pull et au publish.
- Légendes d'image : mise en forme conservée (`<strong>`, `<em>`, `<u>`, `<s>`, `<code>`).
- Listes de tâches : tâche vide (`- [ ]`) conservée.
- `maintainedIn: both` : doc modifiable dans le code et dans Confluence. `codoc sync` reprend les
  modifications des deux côtés depuis le dernier sync (`codoc.lock` mémorise la version Confluence et une
  empreinte du `.md`, sans copie de la doc) ; si les deux ont bougé, merge 3-way (base : version Confluence
  du dernier sync) et publication d'une seule version fusionnée. Conflits résolus dans un outil de merge
  externe (choisi au premier conflit ou `CODOC_MERGE_TOOL` : `vscode`, `kiro`, `idea`, `none` ou commande perso) ; ignorés en CI.
- `codoc audit-conversion [url]` : mesure, sans rien modifier, ce qu'un aller-retour pull → publish ferait
  perdre à chaque page Confluence (macros, attributs, mentions, texte) : score de fidélité par page, pertes
  les plus fréquentes et rapport markdown détaillé avec les diffs du Storage Format (`codoc-audit.md`).
  Signale aussi les pages au markdown instable (re-pull après publish ≠ pull, première ligne qui diffère) ;
  le sommaire (macro `toc`) est compté à part, hors score.
- Sommaire : bloc `<!-- toc [maxLevel=3 …] -->` … `<!-- /toc -->` dans le Markdown. Le pull convertit la macro
  Confluence `toc` en ce bloc (paramètres non par défaut conservés) et le remplit avec la liste des titres ;
  le publish pose la macro `toc` à cet endroit, avec ces paramètres, sans publier la liste locale.
  Extension VS Code : commande « Générer / mettre à jour le sommaire » et mise à jour à l'enregistrement
  (`codoc.toc.updateOnSave`, activé par défaut) ; composant « Sommaire » dans le catalogue.
- Extension VS Code / Kiro : mise en forme de la sélection (clic droit → « Codoc : mise en forme », ampoule Ctrl+.,
  palette) : gras, italique, souligné, barré, code, couleur, effacement, liens (URL, page Confluence, ticket Jira),
  date, statut, titres, listes, panneaux et blocs. Les styles basculent ; raccourcis Ctrl+B/I/U et Alt+S
  (`codoc.format.shortcuts`).
- Extension VS Code / Kiro : l'aperçu Markdown affiche les composants codoc comme dans Confluence (panneaux,
  blocs dépliables, colonnes, sommaire, extraits, statuts, dates, émoticônes, mentions, liens de page, tickets Jira,
  graphiques, macros conservées, cases à cocher), via un plugin markdown-it.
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

- Blocs de code TypeScript (`ts`, `tsx`, `typescript`) publiés en `language=typescript` (et non plus `javascript`).
- Pull : deux listes Confluence côte à côte ne sont plus fusionnées (la seconde prend l'autre puce : `*`, `1)`).
- Commentaires inline : republiés sur la bonne occurrence quand le texte ancré apparaît plusieurs fois.
- Pull : un texte en forme de balise (`<typefichier> = 0B`) est échappé (`\<typefichier>`) ; il était relu comme
  HTML au publish et disparaissait.
- Légendes d'image (`ac:caption`) conservées : écrites en titre markdown (`![a](img/a.png "Légende")`, `title`
  dans un tableau HTML) et republiées en légende (texte seul, mise en forme interne perdue).
- Tâches : les liens et la mise en forme du corps d'une tâche sont conservés au pull.
- `audit-conversion` : ne compte plus comme pertes les identifiants de tâche, les valeurs par défaut
  (`ol start=1`, mode d'affichage de tableau, `language=none`, `media-group`), les `<br>` en fin de bloc,
  les espaces au bord d'une mise en forme ni les `<span>` neutres.
- `codoc publish <dossier>` reprend le `imagesDir` de l'entrée `codoc.yaml` (ou de celle qui couvre le dossier) :
  sans lui, les pièces jointes rangées au pull partaient en liens GitLab, et l'entrée réécrite perdait son `imagesDir`.
- Pull : une media card (image Confluence au nom sans extension, `cdn?…&token=…`) est enregistrée en `.png` et écrite
  en image Markdown, affichable en local ; le publish la renvoie sous son nom de pièce jointe d'origine (porté par l'alt).
- Pull : un diagramme draw.io d'une page copiée (pièce jointe restée sur la page d'origine, `pageId` de la macro) est
  récupéré depuis cette page d'origine, au lieu d'être conservé en macro opaque.
- Publish : le `.drawio` voisin d'un PNG est cherché à côté du fichier pointé par le `.md` (sous-dossier miroir d'un
  pull de dossier, nom avec espaces) : le diagramme est republié en draw.io, plus en image figée.
- Publish : un lien vers une pièce jointe non image (media card `cdn?…` sans extension, PDF…) rangée dans un
  sous-dossier du dossier d'images (cas d'un pull de dossier) redevient une pièce jointe Confluence, au lieu d'un
  lien GitLab vers le fichier local.
- Pull : un extrait Confluence (macro `excerpt`) devient `<!-- excerpt:nom -->` … `<!-- /excerpt -->` et son contenu est
  converti, au lieu d'être gardé en XML brut. Les diagrammes draw.io qu'il contient sont désormais téléchargés (PNG +
  `.drawio`). Le nom d'extrait accepte accents, espaces et `/`. Un extrait avec d'autres paramètres (`hidden`…) ou
  dans un tableau reste préservé tel quel.
- `publish` / `sync` : diagrammes draw.io « Le fichier est introuvable » sur Confluence Cloud. Le `.drawio` est téléversé
  avec son type MIME (`application/vnd.jgraph.mxfile`) et la macro reçoit `pageId`, `baseUrl` et `revision`, comme
  celles de l'app draw.io (une version de page de plus par publication contenant des diagrammes).
- `publish` / `sync` : un ticket Jira d'un autre site Atlassian (ex. `comutitres…/browse/DEP-366` publié sur
  `kleegroup…`) devient une carte Confluence sur son URL gardée telle quelle ; la macro jira (clé seule) le résolvait sur le Jira du site cible.
- `publish` / `sync` : un lien (URL) vers une page dont le .md est aussi publié sur l'environnement cible (retrouvée
  par le lock) pointe vers cette page-là : les liens entre pages d'un dossier survivent à un changement de site,
  d'espace ou de préfixe. Toute autre URL Atlassian reste inchangée.
- `publish` / `sync` : les images d'une doc tirée (rangées dans un sous-dossier qui reproduit l'arborescence) sont
  retrouvées via le chemin écrit dans le `.md`, relatif à lui ; `codoc publish` ne téléversait aucune image.
- `publish --prefix` : les liens (et cartes) entre pages publiées dans le même lot visent le titre préfixé, plus
  l'ancien titre.
- `publish --prefix` (et sa saisie en console) : l'espace final du préfixe (`"[DEPO] "`) n'est plus supprimé.
- `pull` : le bandeau « Généré le » n'était pas retiré quand Confluence le stocke en entités HTML
  (`G&eacute;n&eacute;r&eacute;`) ; il réapparaissait dans le `.md` et le rendait instable.
- `publish` : balises vides d'un bloc HTML brut (`<br>`, `<col>`, `<hr>`) fermées (`<br />`) pour un
  Storage Format XHTML valide.
- Aller-retour pull → publish → pull des pages Confluence : le `.md` re-pullé est désormais identique au
  premier. Corrections principales :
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
    libellé), ils deviennent des liens classiques vers l'URL de la page (`[libellé](https://…/wiki/spaces/EP/pages/123#ancre)`,
    carte → autolien `<https://…>`, page introuvable → URL `/wiki/display/ESPACE/Titre`), y compris dans les
    tableaux HTML : le `.md` reste lisible et ses liens valables hors Confluence. Au publish seulement, toute
    URL de page du même site Atlassian dont la page est accessible redevient un lien de page Confluence (avec
    aperçu ; autolien → carte inline) ; une page supprimée ou d'un espace inaccessible garde un lien classique.
    `[libellé](<confluence-page://ESPACE/Titre#ancre>)` reste accepté au publish ;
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

- `codoc sync` : les conflits de toutes les docs sont résolus avant la moindre modification (merge dans un fichier
  de travail `nom.merge.md`, le `.md` n'est pas touché), puis les docs sont mises à jour une par une, `codoc.lock`
  enregistré après chaque doc. Abandonner un merge annule tout le sync (rien n'est modifié). Hors terminal
  interactif, inchangé : docs en conflit ignorées, les autres synchronisées.
- Outil de merge choisi au premier conflit parmi les éditeurs détectés sur le poste (ou résolution manuelle),
  mémorisable dans `~/.env-codoc` (`CODOC_MERGE_TOOL`). Clé `mergeTool` de `codoc.yaml` retirée.
- Clé `drawio` de `codoc.yaml` retirée : macro toujours `drawio`, sans largeur imposée.

- `pull` / `publish` sur un domaine Atlassian absent de `codoc.yaml` : signalé dès le début de la commande. Si
  `codoc.yaml` existe, codoc propose d'y ajouter l'environnement avant de demander ses identifiants (sauvegardables
  dans `.env-codoc`) ; sinon, ou sur refus, la commande est ponctuelle et ne modifie ni `codoc.yaml`, ni
  `codoc.lock`, ni `.env-codoc`. `pull` ne se rabat plus sur l'unique environnement configuré et ne cherche plus
  la page dans tous les environnements.

- Réseau : délai de 120 s par requête Confluence (au lieu de 30 s, et 10 s pour le téléchargement v2
  des pièces jointes), jusqu'à 4 nouvelles tentatives avec attente croissante sur délai dépassé, coupure
  réseau ou erreur 408/429/5xx (POST exclu). Délai surchargeable via `CODOC_HTTP_TIMEOUT_MS`.
  Envoi de pièce jointe : délai allongé selon la taille du fichier (débit minimal supposé de 100 Ko/s).
- Largeur des pages : publiées en pleine largeur (100 %) par défaut, au lieu de la largeur fixe de
  Confluence. Le pull conserve une autre largeur avec un marqueur `<!-- page-width: fixed -->` sous le H1,
  que le publish réapplique (propriétés `content-appearance-published` / `-draft`). Les pages déjà
  publiées en largeur fixe passent en pleine largeur à leur prochain publish, sauf marqueur.
- **Rupture** : option `generateSummary` retirée de `codoc.yaml` ; le publish n'ajoute plus de sommaire
  automatique (utiliser le bloc `<!-- toc -->`). Le bandeau « Généré le » n'est plus ajouté aux pages
  publiées, ni la date de génération au rapport `codoc-audit.md` ; les anciens bandeaux sont retirés au pull.
- `pull` d'un dossier : les sous-dossiers locaux gardent le titre Confluence (casse, accents, espaces ;
  seuls les caractères interdits sont remplacés) au lieu d'un slug, et ce nom redevient le titre du dossier au
  `publish` (préfixe non doublé s'il y est déjà). Le dossier racine proposé suit la même règle. Les fichiers
  restent en slug. Les pages déjà suivies dont le chemin suit l'ancien nommage en slug migrent au prochain
  `pull` / `sync` (ancien `.md`, images d'anciens sous-dossiers et dossiers vides supprimés) ; un chemin
  déplacé à la main est conservé.
- `maintainedIn` devient optionnel et vaut `both` par défaut : une entrée `codoc.yaml` sans
  `maintainedIn` (auparavant traitée comme `code`) est désormais synchronisée dans les deux sens.
  Ajouter `maintainedIn: code` pour garder l'ancien comportement.
- Titre de page ↔ H1 : le pull écrit le titre Confluence en `# Titre` en tête du .md ; le publish prend ce
  H1 de tête comme titre de page (prioritaire sur `confluence.title` et `--title`) et ne le répète plus dans
  le corps. Sans H1 de tête : titre configuré, sinon titre du dernier pull, sinon nom du fichier. Un
  `titlePrefix` déjà présent dans le H1 n'est pas ajouté une seconde fois. Seul un H1 en tout début de
  fichier compte (plus un `# …` plus bas ou dans un bloc de code).
- `pull` et `publish` proposent `both` par défaut pour `--maintained-in`.
- `pull` : tous les tableaux restent en HTML (plus de tableau markdown `| … |`) ; largeurs de colonnes
  (`colgroup`), `data-layout`, `data-table-width`, fusions et couleurs de cellules sont conservées et
  republiées, y compris dans un tableau qui combine `rowspan` et macro status (le `colgroup` n'y est plus
  retiré au publish).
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
