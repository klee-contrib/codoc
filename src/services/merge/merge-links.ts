// Liens relatifs d'un .md copié dans un autre dossier (fichiers de travail du merge sous `.codoc/merge-conflicts/`) :
// réécrits pour viser les mêmes fichiers (images, autres docs), puis remis à l'identique au retour.

import path from 'node:path'

// Destination Markdown nue (CommonMark) : sans espace, parenthèses équilibrées (1 niveau) ou échappées, suivie de
// `)` ou d'un titre (`"…"`, `'…'`, `(…)`) - sinon ce n'est pas un lien (ex. `](img/a (v2).png)`) et rien n'est réécrit.
const BARE = String.raw`(?:[^\s()\\]|\\.|\((?:[^\s()\\]|\\.)*\))+(?=\s*\)|\s+(?:"[^"\n]*"|'[^'\n]*'|\([^()\n]*\))\s*\))`
// Cible de lien Markdown `](cible`, définition de référence `[x]: cible` (chacune nue ou entre `<…>`, qui admet
// espaces et parenthèses), attribut HTML `src` / `href` entre guillemets doubles ou simples.
const LINK_RE = new RegExp(
  [
    String.raw`(\]\(\s*)(?:<([^<>\n]*)>|(${BARE}))`,
    String.raw`(^[ \t]{0,3}\[[^\]\n]+\]:[ \t]*)(?:<([^<>\n]*)>|(\S+))`,
    String.raw`(\b(?:src|href)=)(?:"([^"\n]*)"|'([^'\n]*)')`,
  ].join('|'),
  'gm',
)

// URL, ancre, chemin absolu, gabarit : rien à réécrire.
const NOT_RELATIVE = /^(?:[a-z][\w+.-]*:|#|\/|\\|\{|\$)/i

// Caractères d'un nom de dossier réel qui casseraient une cible de lien (ou y changeraient de sens) : encodés.
const UNSAFE_IN_TARGET = /[\s%#?()<>"'\\[\]]/g
const encodeSegment = (segment: string) =>
  segment.replace(UNSAFE_IN_TARGET, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'))

/** Dossier réel en chemin POSIX absolu aux segments encodés (`C:\\Mes docs` → `/C:/Mes%20docs`). */
function encodedDir(dir: string): string {
  const posix = path.resolve(dir).split(path.sep).map(encodeSegment).join('/')
  return posix.startsWith('/') ? posix : '/' + posix
}

/**
 * `cible` relative à `from`, rendue relative à `to`. La cible est gardée telle quelle (encodage, échappements, ancre,
 * requête) : seuls les segments venant des dossiers réels sont encodés.
 */
function moveTarget(target: string, from: string, to: string): string {
  const cut = target.search(/[#?]/)
  const file = cut < 0 ? target : target.slice(0, cut)
  if (!file) return target
  const abs = path.posix.resolve(encodedDir(from), file)
  const moved = (path.posix.relative(encodedDir(to), abs) || '.') + (file.endsWith('/') ? '/' : '')
  return moved + (cut < 0 ? '' : target.slice(cut))
}

// Par alternative de LINK_RE : index du préfixe, délimiteurs de la 1re forme de cible, puis de la 2de.
const FORMS: Array<[prefix: number, first: [string, string], second: [string, string]]> = [
  [0, ['<', '>'], ['', '']],
  [3, ['<', '>'], ['', '']],
  [6, ['"', '"'], ["'", "'"]],
]

function mapTargets(text: string, fn: (target: string) => string): string {
  return text.replace(LINK_RE, (m: string, ...g: Array<string | undefined>) => {
    for (const [i, first, second] of FORMS) {
      if (g[i] === undefined) continue
      const [target, [open, close]] = g[i + 1] === undefined ? [g[i + 2]!, second] : [g[i + 1]!, first]
      return NOT_RELATIVE.test(target) ? m : g[i] + open + fn(target) + close
    }
    return m
  })
}

/**
 * Déplacement de liens relatifs de `from` vers `to`, réversible : `restore` rend la cible d'origine exacte de
 * chaque lien réécrit (un lien ajouté dans le dossier de travail est ramené par calcul).
 * Ex. de `docs/` vers `.codoc/merge-conflicts/docs/page/` : `img/a.png` → `../../../../docs/img/a.png`, et retour.
 */
export function linkMover(from: string, to: string): {move: (text: string) => string; restore: (text: string) => string} {
  const origins = new Map<string, string>()
  return {
    move: (text) =>
      mapTargets(text, (t) => {
        const moved = moveTarget(t, from, to)
        if (!origins.has(moved)) origins.set(moved, t)
        return moved
      }),
    restore: (text) => mapTargets(text, (t) => origins.get(t) ?? moveTarget(t, to, from)),
  }
}
