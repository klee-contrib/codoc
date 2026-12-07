// Messages entre la vue Jira (extension ou plugin IntelliJ) et sa page.

/** Hôte → page. */
export type JiraHostMessage = { type: "render"; html: string };

/** Page → hôte. */
export type JiraViewMessage = { type: "ready" } | { type: "openSource" } | { type: "openLink"; href: string };
