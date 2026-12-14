// Sections « liste » d'un ticket Jira : sous-tâches, tickets liés, liens web/Confluence, panneau Développement, pièces
// jointes.
import {
  COMMIT_URL_RE,
  COMMITS_LINE_RE,
  REVIEW_RELATION,
  REVIEW_URL_RE,
  STATUS_SUFFIX_RE,
} from "../../../src/services/jira/issue-format.js";
import { guessStatusCategory, ICONS, lozenge } from "./jira-icons.js";
import { esc, inline, isExternal, type JiraRenderOptions, plain, renderMd } from "./jira-markdown.js";

/** Ligne `- [ ] **relation** [libellé](href) résumé — *Statut*` écrite par `codoc jira pull`. */
interface ListItem {
  done?: boolean;
  rel?: string;
  /** Libellé du lien, Markdown en ligne. */
  label: string;
  href: string;
  /** Résumé (Markdown en ligne) ou, pour une pièce jointe, taille. */
  rest: string;
  status?: string;
  /** Ligne ``- **commits** 12 : `git log --all --grep=CLÉ` `` : nombre de commits regroupés (`rest` = commande). */
  commits?: number;
}

const ITEM_RE = /^- (?:\[([ xX])\] )?(?:\*\*((?:\\.|[^*\\])+)\*\* )?\[((?:\\.|[^\]\\])*)\]\(([^)\s]*)\)(.*)$/;

/** Lignes d'une section de liste ; `undefined` si une ligne n'a pas la forme attendue (rendu Markdown de repli). */
export function parseItems(body: string): ListItem[] | undefined {
  const items: ListItem[] = [];
  for (const line of body.split("\n")) {
    if (!line.trim()) continue;
    const c = COMMITS_LINE_RE.exec(line.trimEnd());
    if (c) {
      items.push({ rel: "commits", label: "", href: "", rest: c[2], commits: Number(c[1]) });
      continue;
    }
    const m = ITEM_RE.exec(line.trimEnd());
    if (!m) return undefined;
    const [, check, rel, label, href, tail] = m;
    const s = STATUS_SUFFIX_RE.exec(tail.trim())!;
    items.push({ done: check ? check !== " " : undefined, rel: rel && plain(rel), label, href, rest: s[1].trim(), status: s[2] && plain(s[2]) });
  }
  return items;
}

const ISSUE_KEY_RE = /^[A-Z][A-Z0-9_]*-\d+$/;
const isIssueItem = (it: ListItem) => ISSUE_KEY_RE.test(it.label) && (it.href === `${it.label}.md` || it.href.endsWith(`/${it.label}.md`) || /\/browse\//.test(it.href));

/** Affiche les `limit` premiers éléments, le reste replié. */
export function rowsList(rows: string[], limit = 8, className = "jira-rows"): string {
  const more = rows.slice(limit);
  return `<ul class="${className}">${rows.slice(0, limit).join("")}</ul>${
    more.length ? `<details class="jira-more"><summary>Afficher ${more.length} de plus</summary><ul class="${className}">${more.join("")}</ul></details>` : ""
  }`;
}

function issueRow(it: ListItem): string {
  const category = guessStatusCategory(it.status, it.done);
  const summary = it.rest ? `<a class="jira-row-summary" href="${esc(it.href)}">${inline(it.rest)}</a>` : "";
  return `<li class="jira-row${category === "done" ? " jira-row-done" : ""}"><a class="jira-key" href="${esc(it.href)}">${esc(it.label)}</a>${summary}${
    it.status ? lozenge(it.status, category) : ""
  }</li>`;
}

export const count = (n: number) => `<span class="jira-count">${n}</span>`;

export function sectionHtml(title: string, body: string, className: string, extra = ""): string {
  return body ? `<section class="jira-section ${className}"><div class="jira-section-head"><h2>${title}</h2>${extra}</div>${body}</section>` : "";
}

export function subtasksHtml(body: string, env: JiraRenderOptions): string {
  if (!body) return "";
  const items = parseItems(body);
  if (!items) return sectionHtml("Sous-tâches", renderMd(body, env), "jira-subtasks");
  const done = items.filter((it) => guessStatusCategory(it.status, it.done) === "done").length;
  const pct = items.length ? Math.round((done / items.length) * 100) : 0;
  const progress = `<div class="jira-progress" title="${done} sur ${items.length} terminée${done > 1 ? "s" : ""}"><div class="jira-progress-bar"><span style="width:${pct}%"></span></div><span class="jira-muted">${pct} % terminé</span></div>`;
  return sectionHtml(`Sous-tâches ${count(items.length)}`, progress + rowsList(items.map(issueRow), 20), "jira-subtasks");
}

/** Libellés français des relations Jira usuelles (écrites en anglais par Jira Cloud). */
const RELATIONS: Record<string, string> = {
  "relates to": "Lié à",
  blocks: "Bloque",
  "is blocked by": "Bloqué par",
  clones: "Clone",
  "is cloned by": "Cloné par",
  duplicates: "Duplique",
  "is duplicated by": "Dupliqué par",
  causes: "Cause",
  "is caused by": "Causé par",
  "split to": "Divisé en",
  "split from": "Divisé depuis",
  tests: "Teste",
  "is tested by": "Testé par",
  implements: "Implémente",
  "is implemented by": "Implémenté par",
  "is parent of": "Parent de",
  "is child of": "Enfant de",
};
const relationLabel = (rel: string) => RELATIONS[rel.toLowerCase()] ?? rel.charAt(0).toUpperCase() + rel.slice(1);

type DevKind = "mr" | "commit" | "branch" | "other";
const DEV_PREFIX_RE = /^(merge request|pull request|commit|branch|branche|build|pipeline) - /i;

function devKind(it: ListItem): DevKind | undefined {
  const prefix = DEV_PREFIX_RE.exec(plain(it.label))?.[1].toLowerCase();
  if (prefix === "merge request" || prefix === "pull request" || it.rel === REVIEW_RELATION || REVIEW_URL_RE.test(it.href)) return "mr";
  if (prefix === "commit" || COMMIT_URL_RE.test(it.href)) return "commit";
  if (prefix === "branch" || prefix === "branche" || /\/tree\//.test(it.href)) return "branch";
  return prefix ? "other" : undefined;
}

const isConfluence = (it: ListItem) => /\/wiki\/|confluence/i.test(it.href) || /wiki/i.test(it.rel ?? "");

interface Links {
  issues: Map<string, string[]>;
  pages: string[];
  web: string[];
  dev: Record<DevKind, string[]>;
  /** Commits regroupés par `codoc jira pull` : nombre et commande git pour les retrouver. */
  commits?: { count: number; command: string };
}

export function classifyLinks(items: ListItem[]): Links {
  const links: Links = { issues: new Map(), pages: [], web: [], dev: { mr: [], commit: [], branch: [], other: [] } };
  const seen = new Set<string>();
  for (const it of items) {
    if (it.commits !== undefined) {
      links.commits = { count: it.commits, command: it.rest };
      continue;
    }
    const id = `${it.rel}\n${it.href}`;
    if (seen.has(id)) continue;
    seen.add(id);
    if (isIssueItem(it)) {
      const rel = relationLabel(it.rel ?? "lien");
      links.issues.set(rel, [...(links.issues.get(rel) ?? []), issueRow(it)]);
      continue;
    }
    const kind = devKind(it);
    if (kind) {
      const label = it.label.replace(DEV_PREFIX_RE, "");
      // Référence courte : `!243` (merge request GitLab), `#12` (pull request), SHA abrégé (commit).
      const mr = /\/(merge_requests|pull)\/(\d+)/.exec(it.href);
      const ref =
        kind === "mr" && mr ? `${mr[1] === "pull" ? "#" : "!"}${mr[2]}`
        : kind === "commit" ? COMMIT_URL_RE.exec(it.href)?.[1].slice(0, 8)
        : undefined;
      links.dev[kind].push(
        `<li class="jira-dev-item"><a href="${esc(it.href)}" title="${esc(plain(it.label))}">${ICONS[kind === "other" ? "web" : kind]}<span class="jira-dev-label">${inline(label)}</span>${
          ref ? `<code class="jira-dev-ref">${esc(ref)}</code>` : ""
        }</a></li>`,
      );
      continue;
    }
    const page = isConfluence(it);
    const host = /^https?:\/\/([^/]+)/.exec(it.href)?.[1];
    const row = `<li class="jira-row"><a class="jira-row-link" href="${esc(it.href)}">${page ? ICONS.page : ICONS.web}<span>${inline(it.label)}</span></a>${
      !page && host ? `<span class="jira-muted jira-host">${esc(host)}</span>` : ""
    }${it.rel && !/^(mentioned in|mentioned on|wiki page|lien)$/i.test(it.rel) ? `<span class="jira-chip">${esc(relationLabel(it.rel))}</span>` : ""}</li>`;
    (page ? links.pages : links.web).push(row);
  }
  return links;
}

export function issueLinksHtml(issues: Map<string, string[]>): string {
  const total = [...issues.values()].reduce((n, rows) => n + rows.length, 0);
  if (!total) return "";
  const groups = [...issues].map(([rel, rows]) => `<div class="jira-link-group"><h3>${esc(rel)}</h3>${rowsList(rows)}</div>`).join("");
  return sectionHtml(`Tickets liés ${count(total)}`, groups, "jira-links");
}

const DEV_GROUPS: [DevKind, string, string][] = [
  ["mr", "merge request", "merge requests"],
  ["branch", "branche", "branches"],
  ["commit", "commit", "commits"],
  ["other", "autre lien", "autres liens"],
];

export function devPanel(dev: Links["dev"], commits?: Links["commits"]): string {
  const groups = DEV_GROUPS.map(([kind, one, many]) => {
    // Commits regroupés : la commande git tient lieu de liste.
    const grouped = kind === "commit" && !dev.commit.length ? commits : undefined;
    const rows = grouped ? [`<li class="jira-dev-item"><code class="jira-dev-command">${esc(grouped.command)}</code></li>`] : dev[kind];
    const n = grouped ? grouped.count : dev[kind].length;
    if (!n) return "";
    return `<details class="jira-dev-group"${kind === "mr" ? " open" : ""}><summary>${ICONS[kind === "other" ? "web" : kind]}<span>${n} ${n > 1 ? many : one}</span></summary><ul>${rows.join("")}</ul></details>`;
  }).join("");
  return groups ? `<section class="jira-panel jira-dev"><h2>Développement</h2><div class="jira-panel-body">${groups}</div></section>` : "";
}

const IMAGE_RE = /\.(png|jpe?g|gif|svg|webp|bmp|avif)$/i;

export function attachmentsHtml(body: string, env: JiraRenderOptions): string {
  if (!body) return "";
  const items = parseItems(body);
  if (!items) return sectionHtml("Pièces jointes", renderMd(body, env), "jira-attachments");
  const cards = items.map((it) => {
    const name = plain(it.label);
    const remote = it.rest.endsWith("(dans Jira)");
    const size = it.rest.replace(/^— /, "").replace(/\s*\(dans Jira\)$/, "");
    const ext = /\.([a-z0-9]{1,5})$/i.exec(name)?.[1]?.toUpperCase() ?? "FICHIER";
    const src = !remote && IMAGE_RE.test(name) && !isExternal(it.href) ? env.resolveImage?.(it.href) : undefined;
    const thumb = src
      ? `<img src="${esc(src)}" alt="${esc(name)}" loading="lazy">`
      : `<span class="jira-file-ext">${esc(ext)}</span>`;
    return `<li><a class="jira-attachment" href="${esc(it.href)}" title="${esc(name)}"><span class="jira-thumb">${thumb}</span><span class="jira-attachment-name">${esc(name)}</span><span class="jira-muted">${esc(size)}${
      remote ? ' · <span class="jira-badge">dans Jira</span>' : ""
    }</span></a></li>`;
  });
  return sectionHtml(`Pièces jointes ${count(items.length)}`, `<ul class="jira-attachment-grid">${cards.join("")}</ul>`, "jira-attachments");
}
