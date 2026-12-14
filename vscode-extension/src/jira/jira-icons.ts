// Pastilles de statut, icônes de type, priorités et pictogrammes d'un ticket Jira.
import { esc } from "./jira-markdown.js";

export type StatusCategory = "todo" | "progress" | "done";

/** Catégorie de statut Jira → couleur de pastille. */
export const LOZENGE: Record<string, StatusCategory> = { new: "todo", indeterminate: "progress", done: "done" };

/** Catégorie d'un statut connu par son seul nom (tickets liés, sous-tâches) : heuristique sur les noms usuels. */
export function guessStatusCategory(status: string | undefined, done?: boolean): StatusCategory {
  const s = (status ?? "").toLowerCase();
  if (done || /termin|done|ferm|clos|résolu|resolved|annul|cancel|livr|validé|rejet|abandon/.test(s)) return "done";
  if (!s || /à faire|a faire|to ?do|backlog|ouvert|open|nouveau|new|prêt|ready|créé/.test(s)) return "todo";
  return "progress";
}

export const lozenge = (status: string, category: StatusCategory) =>
  `<span class="jira-lozenge jira-lozenge-${category}">${esc(status)}</span>`;

const svg = (body: string, cls: string, title: string) =>
  `<svg class="${cls}" viewBox="0 0 16 16" width="16" height="16" role="img" aria-label="${esc(title)}"><title>${esc(title)}</title>${body}</svg>`;

/** Icônes de type façon Jira : carré coloré, pictogramme blanc. */
const TYPE_ICONS: [RegExp, string, string][] = [
  [/bug|anomalie|incident|défaut/, "#e5493a", '<circle cx="8" cy="8" r="3" fill="#fff"/>'],
  [/epic|épopée/, "#904ee2", '<path d="M9.2 3.2 4.8 8.8h3l-1 4 4.4-5.6h-3z" fill="#fff"/>'],
  [/sous|sub/, "#4bade8", '<rect x="4" y="4" width="4.5" height="4.5" rx=".8" fill="#fff"/><rect x="7.5" y="7.5" width="4.5" height="4.5" rx=".8" fill="#fff" fill-opacity=".7"/>'],
  [/story|récit/, "#63ba3c", '<path d="M5.5 4h5v8.2L8 10.3l-2.5 1.9z" fill="#fff"/>'],
  [/t[aâ]che|task/, "#4bade8", '<path d="m4.6 8.2 2.3 2.3 4.6-4.8" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>'],
  [/[ée]tude|spike|analyse|recherche/, "#ff8b00", '<circle cx="7.2" cy="7.2" r="2.7" fill="none" stroke="#fff" stroke-width="1.6"/><path d="m9.2 9.2 2.4 2.4" stroke="#fff" stroke-width="1.7" stroke-linecap="round"/>'],
];

export function typeIcon(type: string | undefined): string {
  if (!type) return "";
  const t = type.toLowerCase();
  const [, color, glyph] = TYPE_ICONS.find(([re]) => re.test(t)) ?? [undefined, "#8590a2", '<rect x="5" y="5" width="6" height="6" rx="1.2" fill="#fff"/>'];
  return svg(`<rect width="16" height="16" rx="3" fill="${color}"/>${glyph}`, "jira-icon jira-type-icon", type);
}

type PriorityLevel = "highest" | "high" | "medium" | "low" | "lowest";

/** Niveau d'une priorité d'après son nom (Highest… Lowest, « P1 - BLOQUANT », « Majeur »…). */
export function priorityLevel(name: string): PriorityLevel {
  const p = name.toLowerCase();
  if (/highest|bloqu|blocker|critique|critical|urgent/.test(p)) return "highest";
  if (/lowest|trivial/.test(p)) return "lowest";
  if (/high|majeur|major|haute|élevée/.test(p)) return "high";
  if (/low|mineur|minor|basse|faible/.test(p)) return "low";
  if (/medium|moyen|normal/.test(p)) return "medium";
  const n = /^\s*p\s*(\d)/.exec(p)?.[1];
  return n ? ((["highest", "high", "medium", "low", "lowest"] as const)[Math.min(Number(n), 5) - 1] ?? "medium") : "medium";
}

const PRIORITY_GLYPHS: Record<PriorityLevel, string> = {
  highest: '<path d="m3.5 8.5 4.5-3.5 4.5 3.5M3.5 12 8 8.5l4.5 3.5" fill="none" stroke="#e5493a" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  high: '<path d="m3.5 10.5 4.5-4 4.5 4" fill="none" stroke="#e5493a" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  medium: '<path d="M3.5 6.5h9M3.5 9.5h9" stroke="#e2b203" stroke-width="1.8" stroke-linecap="round"/>',
  low: '<path d="m3.5 5.5 4.5 4 4.5-4" fill="none" stroke="#2684ff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  lowest: '<path d="M3.5 4 8 7.5 12.5 4M3.5 7.5 8 11l4.5-3.5" fill="none" stroke="#2684ff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
};

export const priorityHtml = (name: string) => {
  const level = priorityLevel(name);
  return `<span class="jira-priority jira-priority-${level}">${svg(PRIORITY_GLYPHS[level], "jira-icon", name)}${esc(name)}</span>`;
};

export const ICONS = {
  page: svg('<rect x="3" y="1.5" width="10" height="13" rx="1.5" fill="#1868db"/><path d="M5.5 5.5h5M5.5 8h5M5.5 10.5h3" stroke="#fff" stroke-width="1.2" stroke-linecap="round"/>', "jira-icon", "Page Confluence"),
  web: svg('<path d="M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2-2a2.6 2.6 0 0 0-3.7-3.7l-.6.6M9.2 6.8a2.6 2.6 0 0 0-3.7 0l-2 2a2.6 2.6 0 0 0 3.7 3.7l.6-.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>', "jira-icon", "Lien web"),
  mr: svg('<circle cx="4.5" cy="3.5" r="1.8" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="4.5" cy="12.5" r="1.8" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="11.5" cy="12.5" r="1.8" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M4.5 5.3v5.4M11.5 10.7V6.5a2 2 0 0 0-2-2H7.5" fill="none" stroke="currentColor" stroke-width="1.4"/>', "jira-icon", "Merge request"),
  commit: svg('<circle cx="8" cy="8" r="2.6" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M1.5 8h3.9M10.6 8h3.9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>', "jira-icon", "Commit"),
  branch: svg('<circle cx="4.5" cy="3.5" r="1.8" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="4.5" cy="12.5" r="1.8" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="11.5" cy="5" r="1.8" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M4.5 5.3v5.4M11.5 6.8c0 3-7 2-7 3.9" fill="none" stroke="currentColor" stroke-width="1.4"/>', "jira-icon", "Branche"),
  external: svg('<path d="M9 3h4v4M13 3 7.5 8.5M11.5 9.5V12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5.5a1 1 0 0 1 1-1h2.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>', "jira-icon", "Ouvrir"),
};
