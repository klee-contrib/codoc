// Panneau stocké en extension ADF (note violette : aucune macro équivalente), écrit `> [note]` dans le .md.

// Couleurs du rendu de repli (`ac:adf-fallback`) que Confluence génère pour chaque type.
const FALLBACK_COLORS: Record<string, { bg: string; border: string }> = {
  note: { bg: "rgb(234,230,255)", border: "rgb(153,141,217)" },
};

/** Ex. `adfPanelXml("note", "<p>x</p>")` → `<ac:adf-extension><ac:adf-node type="panel">…<p>x</p>…</ac:adf-extension>` */
export function adfPanelXml(type: string, bodyXml: string, width?: { mode: string; width?: string }): string {
  const { bg, border } = FALLBACK_COLORS[type] ?? FALLBACK_COLORS.note;
  const breakout = width && (width.mode !== "default" || width.width)
    ? `<ac:adf-mark key="breakout"><ac:adf-attribute key="mode">${width.mode}</ac:adf-attribute>${width.width ? `<ac:adf-attribute key="width">${width.width}</ac:adf-attribute>` : ""}</ac:adf-mark>`
    : "";
  return [
    `<ac:adf-extension><ac:adf-node type="panel"><ac:adf-attribute key="panel-type">${type}</ac:adf-attribute>`,
    `<ac:adf-content>${bodyXml}</ac:adf-content>${breakout}</ac:adf-node>`,
    `<ac:adf-fallback><div class="panel conf-macro output-block" style="background-color: ${bg};border-color: ${border};border-width: 1.0px;">`,
    `<div class="panelContent" style="background-color: ${bg};">\n${bodyXml}\n</div></div></ac:adf-fallback></ac:adf-extension>`,
  ].join("");
}
