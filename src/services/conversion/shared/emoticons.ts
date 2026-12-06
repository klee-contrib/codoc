// Emojis Confluence (`<ac:emoticon>`) ↔ texte markdown.
// Emoji Atlassian (`ac:emoji-id="atlassian-info"`) ↔ code court `:info:` ; emoji Unicode ↔ son caractère (📄, ⚠️).
import { opaqueXmlPattern } from "./xml-escaping.js";

/** Emojis Atlassian (code court sans `:`) → nom de l'ancien éditeur (`ac:name`, rendu de repli Confluence) et
 * caractère affiché par l'aperçu de l'extension. */
const ATLASSIAN_EMOJIS: Record<string, { legacy: string; glyph: string }> = {
  info: { legacy: "information", glyph: "ℹ️" },
  check_mark: { legacy: "tick", glyph: "✅" },
  cross_mark: { legacy: "cross", glyph: "❌" },
  warning: { legacy: "warning", glyph: "⚠️" },
  question_mark: { legacy: "question", glyph: "❓" },
  note: { legacy: "blue-star", glyph: "📝" },
  plus: { legacy: "plus", glyph: "➕" },
  minus: { legacy: "minus", glyph: "➖" },
  light_bulb_on: { legacy: "light-on", glyph: "💡" },
  light_bulb_off: { legacy: "light-off", glyph: "💡" },
  yellow_star: { legacy: "yellow-star", glyph: "★" },
  red_star: { legacy: "red-star", glyph: "★" },
  green_star: { legacy: "green-star", glyph: "★" },
  blue_star: { legacy: "blue-star", glyph: "★" },
};

/** Ancien emoticon sans `ac:emoji-id` : nom → code court Atlassian ou caractère Unicode. */
const LEGACY_EMOTICONS: Record<string, string> = {
  information: ":info:",
  tick: ":check_mark:",
  cross: ":cross_mark:",
  warning: ":warning:",
  question: ":question_mark:",
  plus: ":plus:",
  minus: ":minus:",
  "light-on": ":light_bulb_on:",
  "light-off": ":light_bulb_off:",
  "yellow-star": ":yellow_star:",
  "red-star": ":red_star:",
  "green-star": ":green_star:",
  "blue-star": ":blue_star:",
  smile: "🙂",
  sad: "🙁",
  cheeky: "😛",
  laugh: "😀",
  wink: "😉",
  "thumbs-up": "👍",
  "thumbs-down": "👎",
  heart: "❤️",
  "broken-heart": "💔",
};

/** Codes courts Atlassian reconnus au publish (sans `:`), ex. `["info", "check_mark", …]`. */
export const ATLASSIAN_EMOJI_NAMES: readonly string[] = Object.keys(ATLASSIAN_EMOJIS);

const ATLASSIAN_PREFIX = "atlassian-";

/** Code court Atlassian connu ? Ex. `isAtlassianEmoji("check_mark")` → true */
export const isAtlassianEmoji = (name: string): boolean => Object.hasOwn(ATLASSIAN_EMOJIS, name);

/** Caractère d'un emoji Atlassian pour l'aperçu, ex. `atlassianEmojiGlyph("check_mark")` → `"✅"`. */
export const atlassianEmojiGlyph = (name: string): string | undefined =>
  Object.hasOwn(ATLASSIAN_EMOJIS, name) ? ATLASSIAN_EMOJIS[name].glyph : undefined;

/**
 * Texte markdown d'un `<ac:emoticon>` (attributs déjà lus) ; "" si inconnu.
 * Ex. `{ "ac:emoji-id": "atlassian-info" }` → `":info:"` ; `{ "ac:emoji-id": "1f4c4", "ac:emoji-fallback": "📄" }` → `"📄"`
 */
export function emoticonText(attrs: Record<string, string | undefined>): string {
  const id = attrs["ac:emoji-id"] ?? "";
  if (id.startsWith(ATLASSIAN_PREFIX)) return `:${id.slice(ATLASSIAN_PREFIX.length)}:`;
  const fallback = attrs["ac:emoji-fallback"] ?? "";
  if (id && fallback && !/^:[^:\s]+:$/.test(fallback)) return fallback;
  if (id) return attrs["ac:emoji-shortname"] ?? fallback;
  return LEGACY_EMOTICONS[attrs["ac:name"] ?? ""] ?? "";
}

/** `<ac:emoticon>` d'un emoji Atlassian. Ex. `emoticonXml("info")` → `<ac:emoticon ac:name="information" … />` */
export function emoticonXml(name: string): string {
  return (
    `<ac:emoticon ac:name="${ATLASSIAN_EMOJIS[name]?.legacy ?? "blue-star"}" ac:emoji-shortname=":${name}:" ` +
    `ac:emoji-id="${ATLASSIAN_PREFIX}${name}" ac:emoji-fallback=":${name}:" />`
  );
}

const EMOTICON_SKIP_RE = new RegExp(`(${opaqueXmlPattern(["code"])}|<[^>]*>)`);
const SHORTCODE_RE = /(?<![\w:]):([a-z_]+):(?![\w:])/g;

/**
 * Codes courts Atlassian connus du texte XML → `<ac:emoticon>` (balises, CDATA, `<code>`, paramètres de macro et repli ADF épargnés).
 * Ex. `<p>OK :check_mark:</p>` → `<p>OK <ac:emoticon ac:name="tick" … /></p>`
 */
export function restoreEmoticons(xml: string): string {
  return xml
    .split(EMOTICON_SKIP_RE)
    .filter((_, i) => i % 3 !== 2) // groupe capturant du nom de balise
    .map((part, i) => (i % 2 ? part : part.replace(SHORTCODE_RE, (m, name: string) => (isAtlassianEmoji(name) ? emoticonXml(name) : m))))
    .join("");
}

/** Clé de comparaison d'un emoticon (audit) : id Atlassian, ou texte pour un emoji Unicode (affichage identique). */
export function emoticonIdentity(attrs: Record<string, string | undefined>): {atlassianId: string} | {text: string} {
  const text = emoticonText(attrs);
  const short = text.match(/^:([a-z_]+):$/)?.[1];
  return short ? {atlassianId: `${ATLASSIAN_PREFIX}${short}`} : {text};
}
