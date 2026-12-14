export function yamlTemplate(docRelPath: string, codocId: string): string {
  return `# Configuration codoc - généré par codoc init
# Remplissez les champs marqués TODO puis lancez : codoc sync

# Environnements Atlassian (Confluence/Jira) cibles. Au moins un. Une seule clé = la
# référence par défaut côté docs. Identifiants toujours préfixés par la clé de l'env,
# CONFLUENCE_<KEY>_USERNAME / CONFLUENCE_<KEY>_API_TOKEN dans .env-codoc.
atlassian:
  environments:
    default:
      baseUrl: https://TODO.atlassian.net       # URL de l'instance Confluence Cloud
      spaceKey: TODO                            # Clé de l'espace Confluence cible (ex. DA)
      defaultParentPageId: "TODO"               # ID de la page parente par défaut (optionnel)

# Configuration GitLab (optionnel - réécrit les liens vers du code en URLs GitLab dans les pages publiées)
# gitlab:
#   baseUrl: https://TODO/mon-groupe/mon-repo
#   defaultBranch: main         # branche cible des liens

# Identifiants Jira (optionnel - liens tickets cliquables dans les pages Confluence publiées, sous
# forme de macro Jira native).
# jira:
#   serverId: ec6d1637-f9d6-3ae4-9d5e-9dce283383ea
#   server: System Jira
#   # Import des tickets en Markdown (codoc jira pull, et en fin de codoc sync) : un .md par ticket,
#   # <path>/<PROJET>/<CLÉ>.md. Identifiants : JIRA_USERNAME / JIRA_API_TOKEN, sinon ceux de Confluence.
#   # baseUrl: https://TODO.atlassian.net   # défaut : celle de l'unique environnement Atlassian
#   issues:
#     - jql: project = TODO AND sprint in openSprints()
#       path: doc/jira
#       # attachments: false         # ne télécharge pas les pièces jointes
#       # maxAttachmentSize: 5MB     # défaut 10MB ; au-delà, lien vers Jira
#       # compressImages: false      # garde les images d'origine (défaut : WebP, 1920 px, qualité 80)
#   # fields:                        # champs personnalisés ajoutés au front matter
#   #   storyPoints: customfield_10016

# codoc vérifie au lancement de chaque commande interactive si une version plus récente existe sur
# npm et propose de mettre à jour automatiquement (jamais en CI, ni en sortie non-interactive).
# Désactive complètement cette vérification.
# autoUpdate: false

docs:
  - codocId: ${codocId}        # identifiant stable (lien yaml ↔ codoc.lock) - unique, ne pas réutiliser
    path: ${docRelPath}
    # maintainedIn: code        # absent = both (modifiable des deux côtés, merge au sync) | code → .md publie sur Confluence | confluence → Confluence publie en local
    keywords: ["codoc", "comment fonctionne la synchro Confluence"]  # mots-clés de routage - alimentent codoc-agent.md
    # Pour une entrée dossier/glob (path se terminant par /* ou /**), affine le routage par
    # sous-chemin - les keywords ci-dessus restent le repli pour tout le reste du dossier :
    # keywordOverrides:
    #   - path: doc/model/endpoints/clients
    #     keywords: ["clients", "endpoint clients", "API clients"]
    #   - path: doc/model/diagrammes/admin/compte
    #     keywords: ["compte", "diagramme compte"]
    confluence:
      title: Guide codoc
      # parentPageId: "TODO"   # surcharge defaultParentPageId pour cette page uniquement
      # titlePrefix: "[DRAFT] "
`
}
