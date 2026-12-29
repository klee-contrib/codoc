// Édition d'un bloc : Markdown brut (textarea) ou en place (contenteditable, avec barre de mise en forme).
// L'indicateur `editing` n'est modifié que par beginEdit() / endEdit() (state.ts).
import { alignText, writeText } from "../inline-text.js";
import { button, formatBar, h, hideFloating, inlineMd, parseRange, placeAbove, type Range } from "./dom.js";
import { openPalette } from "./palette-ui.js";
import { clipboardMarkdown } from "./paste.js";
import { select } from "./block-select.js";
import { beginEdit, endEdit, send, state } from "./state.js";
import { type BreakStyle, toMarkdown } from "./serialize.js";

// ─── Édition d'un bloc en Markdown ───────────────────────────────────────────

export function editBlock(block: HTMLElement, selectAll = false): void {
  const range = parseRange(block.dataset.block);
  if (range) editSource(block, range, selectAll);
}

/** Remplace `el` par un champ de saisie du Markdown des lignes [range). */
export function editSource(el: HTMLElement, range: Range, selectAll = false): void {
  if (state.editing) return;
  beginEdit();
  hideFloating();
  const source = state.lines.slice(range[0], range[1]).join("\n");
  const textarea = h("textarea", { className: "codoc-source", value: source, spellcheck: true });
  const commit = () => {
    if (textarea.value === source) return cancel();
    send({ type: "replace", version: state.version, start: range[0], end: range[1], text: textarea.value });
  };
  const cancel = () => {
    endEdit();
    editor.replaceWith(el);
    const block = el.closest<HTMLElement>("[data-block]");
    if (block) select(block);
  };
  const editor = h(
    "div",
    { className: "codoc-editor" },
    textarea,
    h(
      "div",
      { className: "codoc-editor-bar" },
      button("Valider", "Ctrl+Entrée", commit, "codoc-btn codoc-primary"),
      button("Annuler", "Échap", cancel),
      button("＋ Composant en ligne", "Statut, date, mention, lien…", () =>
        openPalette({ mode: "inline", insert: (text) => insertAtCursor(textarea, text) }),
      ),
      h("span", { className: "codoc-hint", textContent: `Markdown, lignes ${range[0] + 1} à ${range[1]}` }),
    ),
  );
  const autosize = () => {
    textarea.style.height = "auto";
    textarea.style.height = `${textarea.scrollHeight + 2}px`;
  };
  textarea.addEventListener("input", autosize);
  textarea.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      commit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      cancel();
    }
  });
  el.replaceWith(editor);
  autosize();
  textarea.focus();
  if (selectAll) {
    // Une ligne de titre, d'élément de liste ou de citation : seul le texte est sélectionné, pas le marqueur
    // (« # », « - », « > »…), que la frappe effacerait sinon.
    const marker = source.includes("\n") ? "" : (/^\s*(?:#{1,6}|[-*+]|\d+[.)]|>)\s+(?:\[[ xX]\]\s+)?/.exec(source)?.[0] ?? "");
    textarea.setSelectionRange(marker.length, source.length);
  }
}

function insertAtCursor(textarea: HTMLTextAreaElement, text: string): void {
  const { selectionStart: start, selectionEnd: end, value } = textarea;
  textarea.value = value.slice(0, start) + text + value.slice(end);
  textarea.selectionStart = textarea.selectionEnd = start + text.length;
  textarea.dispatchEvent(new Event("input"));
  textarea.focus();
}

// ─── Édition en place (paragraphes, titres, cellules) ────────────────────────

const BREAKS: BreakStyle[] = ["  ", "\\", "<br>"];

/** Paragraphe ou titre : édité dans la page si son Markdown se retrouve tel quel dans le source, sinon en Markdown. */
export function editText(el: HTMLElement): void {
  const range = parseRange(el.dataset.text);
  if (!range || state.editing) return;
  const heading = /^H[1-6]$/.test(el.tagName);
  let slot: ReturnType<typeof alignText>;
  let br: BreakStyle = "  ";
  for (const style of BREAKS) {
    slot = alignText(state.lines, range[0], range[1], toMarkdown(el, style), heading);
    if (slot) {
      br = style;
      break;
    }
  }
  if (!slot) return editSource(el, range, false);
  const found = slot;
  const block = el.closest<HTMLElement>("[data-block]");
  richEdit(el, {
    br,
    multiline: !heading,
    commit: (text) => {
      if (!text.trim()) {
        // Vider un texte qui n'est pas tout son bloc : rien à envoyer, on restaure l'affichage.
        if (block?.dataset.block !== el.dataset.text) return false;
        send({ type: "delete", version: state.version, start: range[0], end: range[1] });
        return;
      }
      send({ type: "replace", version: state.version, start: found.start, end: found.end, text: writeText(found, text).join("\n") });
    },
    markdown: () => editSource(el, range),
  });
}

export interface RichOptions {
  br: BreakStyle;
  multiline: boolean;
  /** Valeur de l'élément (Markdown ou HTML) ; par défaut `toMarkdown`. */
  value?: () => string;
  /**
   * Appelé si la valeur a changé. `editing` reste vrai jusqu'au rendu que l'hôte renvoie : renvoyer `false`
   * quand rien n'a été envoyé, sinon l'éditeur resterait bloqué.
   */
  commit: (value: string) => boolean | void;
  /** Bascule sur le Markdown brut. */
  markdown?: () => void;
  /** Touches propres (Tab, Entrée dans un tableau) : renvoie la suite à donner à `finish`. */
  navigate?: (e: KeyboardEvent) => "commit" | undefined;
  onDone?: () => void;
}

let holdBlur = false;

/** Rend `el` modifiable sur place, avec une barre de mise en forme. */
export function richEdit(el: HTMLElement, options: RichOptions): void {
  beginEdit();
  holdBlur = false;
  hideFloating();
  // Les écouteurs posés sur `el` (qui survit à l'édition, ex. cellule) sont retirés en fin d'édition.
  const listeners = new AbortController();
  const signal = listeners.signal;
  const value = options.value ?? (() => toMarkdown(el, options.br));
  const before = value();
  const rendered = el.innerHTML;
  el.contentEditable = "true";
  el.classList.add("codoc-inplace");
  el.focus();
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  getSelection()?.removeAllRanges();
  getSelection()?.addRange(range);

  let done = false;
  const finish = (save: boolean) => {
    if (done) return;
    done = true;
    listeners.abort();
    holdBlur = false;
    formatBar.style.display = "none";
    el.contentEditable = "false";
    el.removeAttribute("contenteditable");
    el.classList.remove("codoc-inplace");
    const after = value();
    if (save && after !== before && options.commit(after) !== false) {
      options.onDone?.();
      return;
    }
    endEdit();
    el.innerHTML = rendered;
    options.onDone?.();
  };

  const exec = (command: string, arg?: string) => {
    el.focus();
    document.execCommand(command, false, arg);
  };
  const tool = (label: string, title: string, action: () => void, className = "codoc-btn") => {
    const b = button(label, title, action, className);
    b.addEventListener("mousedown", (e) => e.preventDefault()); // garde la sélection dans le texte
    return b;
  };
  const linkInput = h("input", { className: "codoc-link-input", placeholder: "https://… (Entrée)" });
  let saved: globalThis.Range | undefined;
  linkInput.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== "Escape") return;
    e.preventDefault();
    linkInput.style.display = "none";
    el.focus();
    if (saved) {
      getSelection()?.removeAllRanges();
      getSelection()?.addRange(saved);
    }
    const url = linkInput.value.trim();
    if (e.key === "Enter" && url) {
      if (getSelection()?.isCollapsed) exec("insertText", `[${url}](${url})`);
      else exec("createLink", url);
    }
    holdBlur = false;
  });
  // Clic ailleurs depuis le champ de lien : l'édition se termine comme sur une perte de focus normale.
  linkInput.addEventListener("blur", () => {
    setTimeout(() => {
      if (done || linkInput.style.display === "none") return;
      linkInput.style.display = "none";
      holdBlur = false;
      if (document.activeElement !== el && !formatBar.contains(document.activeElement)) finish(true);
    }, 0);
  });
  formatBar.replaceChildren(
    tool("B", "Gras (Ctrl+B)", () => exec("bold"), "codoc-btn codoc-fmt-b"),
    tool("I", "Italique (Ctrl+I)", () => exec("italic"), "codoc-btn codoc-fmt-i"),
    tool("S", "Barré", () => exec("strikeThrough"), "codoc-btn codoc-fmt-s"),
    tool("</>", "Code", () => {
      const text = getSelection()?.toString() ?? "";
      exec("insertHTML", `<code>${inlineMd.utils.escapeHtml(text || "code")}</code>`);
    }),
    tool("🔗", "Lien", () => {
      saved = getSelection()?.rangeCount ? getSelection()!.getRangeAt(0).cloneRange() : undefined;
      holdBlur = true;
      linkInput.value = "";
      linkInput.style.display = "inline-block";
      linkInput.focus();
    }),
    tool("＋", "Composant en ligne (statut, date, mention…) au curseur", () => {
      saved = getSelection()?.rangeCount ? getSelection()!.getRangeAt(0).cloneRange() : undefined;
      holdBlur = true;
      openPalette({
        mode: "inline",
        insert: (text) => {
          el.focus();
          if (saved) {
            getSelection()?.removeAllRanges();
            getSelection()?.addRange(saved);
          }
          exec("insertText", text);
        },
        onClose: () => {
          holdBlur = false;
          if (document.activeElement !== el) el.focus();
        },
      });
    }),
    linkInput,
    ...(options.markdown
      ? [
          tool("M↓", "Modifier en Markdown", () => {
            finish(false);
            options.markdown!();
          }),
        ]
      : []),
    tool("✓", "Valider (Entrée)", () => finish(true), "codoc-btn codoc-primary"),
    tool("✕", "Annuler (Échap)", () => finish(false)),
  );
  linkInput.style.display = "none";
  formatBar.style.display = "flex";
  placeAbove(formatBar, el);

  el.addEventListener(
    "blur",
    () => {
      setTimeout(() => {
        if (done || holdBlur || document.activeElement === el || formatBar.contains(document.activeElement)) return;
        finish(true);
      }, 0);
    },
    { signal },
  );
  el.addEventListener(
    "keydown",
    (e) => {
      if (done) return;
      e.stopPropagation();
      if (e.key === "Escape") {
        e.preventDefault();
        finish(false);
      } else if (e.key === "Enter" && e.shiftKey) {
        e.preventDefault();
        if (options.multiline) exec("insertLineBreak");
      } else if (options.navigate?.(e) === "commit") {
        e.preventDefault();
        finish(true);
      } else if (e.key === "Enter") {
        e.preventDefault();
        finish(true);
      }
    },
    { signal },
  );
  // Collage : texte brut seulement (pas de HTML venu d'ailleurs). Un tableau collé dans un bloc encore intact
  // (hors cellule) devient un bloc inséré après lui.
  el.addEventListener(
    "paste",
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      const table = el.closest("td,th") ? undefined : clipboardMarkdown(e.clipboardData);
      const block = parseRange(el.closest<HTMLElement>("[data-block]")?.dataset.block);
      if (table && block && value() === before) {
        finish(false);
        send({ type: "insert", version: state.version, line: block[1], text: table });
        return;
      }
      exec("insertText", e.clipboardData?.getData("text/plain") ?? "");
    },
    { signal },
  );
}
