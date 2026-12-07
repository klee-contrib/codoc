import type { ReactNode } from "react";
import { Children } from "react";

/**
 * Deux colonnes côte à côte : à gauche le Markdown (premier enfant, en général un bloc de code), à droite le rendu
 * (second enfant, en général un <Confluence>). Empilées sur mobile.
 */
export function Compare({ children, left = "Markdown (.md)", right = "Rendu Confluence" }: { children: ReactNode; left?: string; right?: string }) {
  const [a, b] = Children.toArray(children);
  return (
    <div className="codoc-compare">
      <div className="codoc-compare__col">
        <div className="codoc-compare__label">{left}</div>
        {a}
      </div>
      <div className="codoc-compare__col">
        <div className="codoc-compare__label">{right}</div>
        {b}
      </div>
    </div>
  );
}
