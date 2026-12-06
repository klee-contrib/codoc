---
sidebar_position: 3
---

# Syntaxe des composants

Le Markdown standard (titres, listes, tableaux, liens, images, code) est publié tel quel. Les composants
Confluence ont une syntaxe dédiée, écrite par `pull` et relue par `publish` : la référence complète, avec un
exemple prêt à copier pour chacun, est dans [COMPOSANTS.md](https://github.com/klee-contrib/codoc/blob/main/COMPOSANTS.md). Principaux éléments :

| Markdown | Confluence |
|---|---|
| `> [info Titre]`, `> [warning]`, `> [expand Titre]`… | Panneau, bloc dépliable |
| `<!-- layout two_equal -->` … `<!-- column -->` … `<!-- /layout -->` | Colonnes |
| `<!-- toc maxLevel=3 -->` … `<!-- /toc -->` | Sommaire (macro `toc`) ; la liste locale des titres n'est pas publiée |
| `<!-- excerpt:nom -->` … `<!-- /excerpt -->` | Extrait réutilisable (macro `excerpt`) |
| Suffixe `{wide 1800}` sur un panneau, un bloc dépliable, un bloc de code ou un séparateur `---` | Largeur du bloc (`default`, `wide`, `full-width`, en px) |
| `<!-- page-width: fixed -->` sous le H1 | Page en largeur fixe (pleine largeur par défaut) |
| `![a](img/a.png "Légende")` | Image avec légende |
| `[@Nom](user:…)`, `📅 2026-12-15`, `data-confluence-status`, `:check_mark:` | Mention, date, statut, émoticône |
| ` ```mermaid `, `.drawio` voisin d'un PNG | Diagramme draw.io |

## Graphiques vivants (eazyBI, Jira)

Un bloc de code JSON typé devient, à la publication, la macro Confluence correspondante : le graphique est affiché **en direct** sur la page, pas figé en image.

| Bloc | Macro publiée | Champs requis | Champs optionnels (défaut) |
|---|---|---|---|
| ` ```eazybi-report ` | `jira-report-gadget` (rapport eazyBI) | `accountId`, `reportId` | `selectedPages` (`[]`), `height` (`450`), `showHeader`, `showBorder` (`true`), `enableExport`, `collapsed`, `disableActions` (`false`) |
| ` ```jira-chart ` | `jirachart` (graphique Jira) | `jql`, `serverId` (lien d'application Confluence → Jira du site) | `chartType` (`createdvsresolved`), `periodName` (`monthly`), `daysprevious` (`180`), `isCumulative`, `showUnresolvedTrend` (`true`), `versionLabel` (`all`), `server` (`System Jira`) |

Pour garder un aperçu lisible **hors Confluence** (dépôt Git, éditeur), placer une image locale juste avant le bloc, précédée de son marqueur : `<!-- eazybi-preview -->` ou `<!-- jira-chart-preview -->`. Cette image est retirée à la publication (jamais le graphique et l'image à la fois) ; une image sans marqueur n'est jamais touchée. Un bloc au JSON invalide ou sans ses champs requis est laissé tel quel.

````md
<!-- jira-chart-preview -->
![STA DEP](img/sta-dep.png)

```jira-chart
{"jql": "type = Bug AND project = DEP", "serverId": "ec6d1637-f9d6-3ae4-9d5e-9dce283383ea"}
```
````
