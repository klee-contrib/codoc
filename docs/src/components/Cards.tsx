import Link from "@docusaurus/Link";
import type { ReactNode } from "react";

/** Grille de cartes de navigation. */
export function Cards({ children, cols = 3 }: { children: ReactNode; cols?: 2 | 3 | 4 }) {
  return <div className={`codoc-cards codoc-cards--${cols}`}>{children}</div>;
}

/** Carte : icône (emoji), titre, texte court ; cliquable si `to` est donné. */
export function Card({ icon, title, to, children }: { icon?: string; title: string; to?: string; children?: ReactNode }) {
  const body = (
    <>
      {icon && <span className="codoc-card__icon">{icon}</span>}
      <strong className="codoc-card__title">{title}</strong>
      {children && <span className="codoc-card__text">{children}</span>}
    </>
  );
  return to ? (
    <Link className="codoc-card codoc-card--link" to={to}>
      {body}
    </Link>
  ) : (
    <div className="codoc-card">{body}</div>
  );
}
