import {Options} from 'ky'

/** Délai par requête (ms), surchargeable via `CODOC_HTTP_TIMEOUT_MS` (connexions lentes ou instables). */
const HTTP_TIMEOUT_MS = Number(process.env.CODOC_HTTP_TIMEOUT_MS) || 120_000

/**
 * Options réseau communes à tous les appels Confluence : délai large, et nouvel essai (avec attente croissante)
 * sur délai dépassé, coupure réseau ou erreur serveur passagère. POST exclu (création non idempotente).
 */
export const HTTP_OPTIONS: Options = {
  timeout: HTTP_TIMEOUT_MS,
  retry: {
    limit: 6,
    methods: ['get', 'put', 'head', 'delete', 'options'],
    statusCodes: [408, 429, 500, 502, 503, 504],
    retryOnTimeout: true,
    // Sans en-tête Retry-After (fréquent sur les 429 Atlassian), l'attente par défaut de ky (~4,5 s cumulées)
    // ne laisse pas le quota se reconstituer : 1, 2, 4, 8, 15, 15 s (~45 s). Un Retry-After reste prioritaire.
    delay: (attempt) => 1000 * 2 ** (attempt - 1),
    backoffLimit: 15_000,
  },
}

/** Débit minimal supposé pour un envoi (octets/s, ~0,8 Mbit/s) : wifi médiocre, sans couper les gros fichiers. */
const MIN_UPLOAD_BYTES_PER_S = 100_000

/**
 * Délai d'un envoi de `bytes` octets : délai de base + temps de transfert au débit minimal.
 * Le délai de ky court jusqu'à la réception des en-têtes de réponse, donc corps envoyé compris ; un
 * téléchargement n'est borné que jusqu'aux en-têtes (lecture du corps non comptée), il n'a pas besoin d'ajustement.
 * Ex. `uploadTimeout(50_000_000)` → 620 000 (120 s + 500 s)
 */
export function uploadTimeout(bytes: number): number {
  return HTTP_TIMEOUT_MS + Math.ceil((bytes / MIN_UPLOAD_BYTES_PER_S) * 1000)
}
