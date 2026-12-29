// Panneau personnalisé (macro `panel` du nouvel éditeur : icône et couleur de fond au choix) ↔ `> [panel <icône> <#couleur>]`.
// Icône : emoji Atlassian en code court (`:triangular_flag:`) ou emoji Unicode (`🚩`) ; couleur : `#RRGGBB`.
// Ex. `> [panel :triangular_flag: #EFFFD6] {wide 1800}`, `> [panel 🚀]`, `> [panel #E3FCEF]`.
// L'ancien macro `panel` (titre, bordure…) n'est pas concerné : il reste préservé tel quel.

/** Marqueur markdown du panneau personnalisé. */
export const CUSTOM_PANEL_MARKER = "panel";

export interface CustomPanelLook {
  /** Code court Atlassian (`:triangular_flag:`) ou caractère Unicode (`🚩`). */
  icon?: string;
  /** Couleur de fond, ex. `#EFFFD6`. */
  bgColor?: string;
}

/** Paramètres reconnus ; un autre paramètre (titre, bordure de l'ancien panneau…) laisse la macro préservée. */
export const CUSTOM_PANEL_PARAMS: ReadonlySet<string> = new Set([
  "panelIcon", "panelIconId", "panelIconText", "bgColor", "breakoutMode", "breakoutWidth", "containerLevel",
]);

const ATLASSIAN_PREFIX = "atlassian-";
const COLOR_RE = /^#[0-9a-f]{3,8}$/i;
const SHORTCODE_RE = /^:([a-z0-9_+-]+):$/;

/** Identifiant Confluence d'un emoji Unicode : points de code en hexadécimal, sans sélecteur de variante. Ex. `"🚩"` → `"1f6a9"`. */
const unicodeEmojiId = (char: string): string =>
  [...char].map((c) => c.codePointAt(0)!).filter((cp) => cp !== 0xfe0f).map((cp) => cp.toString(16)).join("-");

/**
 * Apparence d'après les paramètres de la macro ; undefined si l'icône ne peut pas être réécrite à l'identique.
 * Ex. `{panelIconId: "atlassian-triangular_flag", bgColor: "#EFFFD6"}` → `{icon: ":triangular_flag:", bgColor: "#EFFFD6"}`
 */
export function customPanelLook(params: Record<string, string | undefined>): CustomPanelLook | undefined {
  const { panelIconId: id, panelIconText: text, bgColor } = params;
  if (bgColor && !COLOR_RE.test(bgColor)) return undefined;
  let icon: string | undefined;
  if (id?.startsWith(ATLASSIAN_PREFIX)) icon = `:${id.slice(ATLASSIAN_PREFIX.length)}:`;
  else if (id) {
    if (!text || /\s/.test(text) || unicodeEmojiId(text) !== id) return undefined;
    icon = text;
  } else if (params.panelIcon || text) return undefined;
  return { icon, bgColor };
}

/** Ex. `{icon: ":triangular_flag:", bgColor: "#EFFFD6"}` → `":triangular_flag: #EFFFD6"`. */
export const formatCustomPanelLook = (look: CustomPanelLook): string => [look.icon, look.bgColor].filter(Boolean).join(" ");

/** Ex. `":triangular_flag: #EFFFD6"` → `{icon: ":triangular_flag:", bgColor: "#EFFFD6"}` ; mots non reconnus ignorés. */
export function parseCustomPanelLook(spec: string): CustomPanelLook {
  const look: CustomPanelLook = {};
  for (const word of spec.trim().split(/\s+/).filter(Boolean)) {
    if (COLOR_RE.test(word)) look.bgColor ??= word;
    else look.icon ??= word;
  }
  return look;
}

/**
 * Paramètres de la macro `panel` (valeurs à échapper par l'appelant).
 * Ex. `{icon: ":triangular_flag:"}` → `[["panelIcon", ":triangular_flag:"], ["panelIconId", "atlassian-triangular_flag"], ["panelIconText", ":triangular_flag:"]]`
 */
export function customPanelParams(look: CustomPanelLook): Array<[string, string]> {
  const params: Array<[string, string]> = [];
  if (look.icon) {
    const short = look.icon.match(SHORTCODE_RE)?.[1];
    const id = short ? `${ATLASSIAN_PREFIX}${short}` : unicodeEmojiId(look.icon);
    params.push(["panelIcon", look.icon], ["panelIconId", id], ["panelIconText", look.icon]);
  }
  if (look.bgColor) params.push(["bgColor", look.bgColor]);
  return params;
}
