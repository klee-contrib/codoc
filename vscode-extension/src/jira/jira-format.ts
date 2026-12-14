// Formatage des dates, personnes et champs d'un ticket Jira.
import type { JiraIssueMeta } from "../../../src/services/jira/issue-format.js";
import { esc } from "./jira-markdown.js";

/** `2026-03-05T14:12:00.000+0100` → `2026-03-05 14:12` (heure du site Jira, sans conversion). */
export function shortDate(iso: string | undefined): string {
  if (!iso) return "";
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}))?/.exec(iso);
  return m ? (m[2] ? `${m[1]} ${m[2]}` : m[1]) : iso;
}

/** Date Jira (`…T…+0100`), de commentaire (`AAAA-MM-JJ HH:mm`, heure locale) ou jour seul. */
export function parseDate(value: string): Date | undefined {
  const iso = value.trim().replace(" ", "T").replace(/([+-]\d{2})(\d{2})$/, "$1:$2");
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T00:00` : iso);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

const RELATIVE = new Intl.RelativeTimeFormat("fr", { numeric: "auto" });
const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 86400],
  ["month", 30 * 86400],
  ["week", 7 * 86400],
  ["day", 86400],
  ["hour", 3600],
  ["minute", 60],
];

/** « il y a 3 mois », « hier », « à l'instant ». */
export function relativeDate(date: Date, now: Date): string {
  const seconds = (date.getTime() - now.getTime()) / 1000;
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) return RELATIVE.format(Math.round(seconds / size), unit);
  }
  return "à l'instant";
}

export const DAY_FORMAT = new Intl.DateTimeFormat("fr", { day: "numeric", month: "short", year: "numeric" });
const TIME_FORMAT = new Intl.DateTimeFormat("fr", { hour: "2-digit", minute: "2-digit" });

/** `<time>` : relative si elle date de moins d'une semaine (« il y a 3 jours »), sinon « 19 sept. 2025 » ; date exacte en infobulle. */
export function timeHtml(value: string, now: Date): string {
  const d = parseDate(value);
  const exact = shortDate(value);
  if (!d) return `<time datetime="${esc(value)}">${esc(exact)}</time>`;
  const recent = Math.abs(now.getTime() - d.getTime()) < 7 * 86400_000;
  const withTime = exact.includes(" ");
  const shown = recent ? relativeDate(d, now) : DAY_FORMAT.format(d) + (withTime ? ` à ${TIME_FORMAT.format(d)}` : "");
  return `<time datetime="${esc(value)}" title="${esc(exact)}">${esc(shown)}</time>`;
}

function initials(name: string): string {
  const words = name.split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? "?") + (words.length > 1 ? words.at(-1)![0] : "")).toUpperCase();
}

/** Teinte stable dérivée du nom (avatars). */
function hue(name: string): number {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

export const avatar = (name: string) => `<span class="jira-avatar" style="--hue:${hue(name)}" title="${esc(name)}" aria-hidden="true">${esc(initials(name))}</span>`;
export const person = (name?: string) => (name ? `<span class="jira-person">${avatar(name)}${esc(name)}</span>` : `<span class="jira-none">Non assigné</span>`);
export const chips = (values?: string[]) => (values?.length ? values.map((v) => `<span class="jira-chip">${esc(v)}</span>`).join("") : "");

export function fieldText(value: unknown): string {
  if (value === null || value === undefined || value === "") return "";
  if (Array.isArray(value)) return value.map(fieldText).filter(Boolean).join(", ");
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

/** `storyPoints` → `Story points`. */
export const fieldLabel = (name: string) => {
  const words = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** URL Jira d'une autre clé, déduite de celle du ticket (`…/browse/CLÉ`). */
export const browseUrl = (meta: JiraIssueMeta, key: string) => (meta.url && /\/browse\/[^/]+$/.test(meta.url) ? meta.url.replace(/[^/]+$/, encodeURIComponent(key)) : undefined);
