import type { ReactNode } from "react";

/**
 * Maquettes du rendu Confluence (illustrations de la doc, pas un rendu réel).
 * <Confluence> : cadre « page Confluence » ; <Panel type title> ; <Status color> ; <Mention> ; <DateChip> ;
 * <Expand title> ; <JiraIssue keyId summary status>.
 */
export function Confluence({ children }: { children: ReactNode }) {
  return <div className="cf-page">{children}</div>;
}

const PANEL_ICON = { info: "ℹ️", success: "✅", warning: "⚠️", error: "⛔", note: "📝" } as const;

export function Panel({ type = "info", title, children }: { type?: keyof typeof PANEL_ICON; title?: string; children?: ReactNode }) {
  return (
    <div className={`cf-panel cf-panel--${type}`}>
      <span className="cf-panel__icon">{PANEL_ICON[type]}</span>
      <div className="cf-panel__body">
        {title && <div className="cf-panel__title">{title}</div>}
        {children}
      </div>
    </div>
  );
}

export function Status({ color = "Grey", children }: { color?: "Green" | "Yellow" | "Red" | "Blue" | "Purple" | "Grey"; children: ReactNode }) {
  return <span className={`cf-status cf-status--${color.toLowerCase()}`}>{children}</span>;
}

export function Mention({ children }: { children: ReactNode }) {
  return <span className="cf-mention">@{children}</span>;
}

export function DateChip({ children }: { children: ReactNode }) {
  return <span className="cf-date">📅 {children}</span>;
}

export function Expand({ title, children, open = false }: { title: string; children?: ReactNode; open?: boolean }) {
  return (
    <details className="cf-expand" open={open}>
      <summary>{title}</summary>
      <div className="cf-expand__body">{children}</div>
    </details>
  );
}

export function JiraIssue({ keyId, summary, status = "En cours" }: { keyId: string; summary?: string; status?: string }) {
  return (
    <span className="cf-jira">
      <span className="cf-jira__icon">◆</span> <a>{keyId}</a>
      {summary && <span className="cf-jira__summary"> {summary}</span>} <span className="cf-status cf-status--blue">{status}</span>
    </span>
  );
}

/** Colonnes Confluence : chaque enfant est une colonne ; `widths` en fractions (ex. [1, 2]). */
export function Columns({ children, widths }: { children: ReactNode; widths?: number[] }) {
  const cols = Array.isArray(children) ? children : [children];
  const template = (widths ?? cols.map(() => 1)).map((w) => `${w}fr`).join(" ");
  return (
    <div className="cf-columns" style={{ gridTemplateColumns: template }}>
      {cols.map((c, i) => (
        <div key={i} className="cf-columns__col">
          {c}
        </div>
      ))}
    </div>
  );
}
