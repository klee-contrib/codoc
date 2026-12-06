# Sujets de consolidation

Cette page correspond à la liste des idées d'évolutions relatives à Codoc

## Sujets complexes
- ~~Mise en place d'une extension d'aide à la génération de markdown codoc-friendly~~ : fait (extension VS Code / Kiro, éditeur visuel, plugin IntelliJ)
- ~~Permettre d'avoir une page maintenue à la fois sur confluence et en markdown, ce qui nécessiterait d'avoir une gestion des conflits en cas de modifications sur les deux supports.~~ : fait (`maintainedIn: both`, merge 3-way, conflits médias, éditeur de merge de l'IDE)

## Sujets modérément complexes
- Il manque encore la génération de pas mal d'outils confluences de façon optimale :
  - Les diagrammes à partir de tableaux de valeurs
  - Les tableaux jira
  - ~~Les utilisateurs taggés~~ : fait (mentions `[@Nom](user:…)`)

## Sujets simples
- Mettre en place une page confluence de test de conversion
- Harmoniser les variables isFolder (.lock) avec kind utilisé dans la config yaml
- [A vérifier si pas déjà fait] Retirer les attributs de draw.io dans la config yaml, car ils ne sont pas utiles pour le moment
- Rendre les contextes .md discrets dans les rep (Demander à Matéo pour plus de détail)
