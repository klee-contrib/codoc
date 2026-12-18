// Montée de version de codoc : quand le format produit par pull a changé, les .md locaux suivis par codoc.lock peuvent
// être remis au format courant (cf. markdown-migrations) avec `codoc migrate`, pour que le merge 3-way compare des
// textes de même forme. Rien n'est migré d'office (vieilles branches) : sync/pull/publish ne font qu'avertir.
// codoc.lock retient la version de codoc du format de ses .md : un CLI plus ancien refuse d'y toucher.

import fs from 'node:fs'
import path from 'node:path'

import {getCodocConfigWithoutEnvs} from '../../config/codoc-config.js'
import {PROJECT_ROOT} from '../../config/codoc-paths.js'
import {CODOC_VERSION, compareVersions} from '../../config/codoc-version.js'
import {
  flattenedSwaggerCount,
  migrateMarkdown,
  pendingMigrations,
  shortMediaCardName,
} from '../../services/conversion/markdown-migrations.js'
import {fileExists, readFile} from '../../services/files-service.js'
import {LockChild, loadPublishState, PageState, PublishState, savePublishState} from '../../services/lock/lock-file.js'
import {log} from '../../services/log/logger.js'
import {hashDocSource, referencedMedia} from './local-drawio-files.js'

/** `imagesDir` de chaque doc du yaml, par codocId (clé des pages du lock). Sans yaml lisible : aucun. */
function imagesDirsByCodocId(): Map<string, string | undefined> {
  try {
    return new Map(getCodocConfigWithoutEnvs().docs.map((d) => [d.codocId ?? '', d.imagesDir]))
  } catch {
    return new Map()
  }
}

/**
 * Renomme sur disque les media cards référencées par le .md sous leur ancien nom (`cdn_…-<hash>.png` →
 * `media-<hash>.png`, cf. shortMediaCardName), là où le .md les trouve. Cible déjà présente : ancien fichier laissé.
 */
function renameLegacyMediaCards(markdown: string, imagesDir: string | undefined, sourceFile: string): void {
  for (const [name, file] of referencedMedia(markdown, imagesDir, sourceFile)) {
    const short = shortMediaCardName(name)
    const target = short && path.join(path.dirname(file), short)
    if (target && !fileExists(target)) fs.renameSync(file, target)
  }
}

/** Clés renommées par `rename` (clé inchangée s'il renvoie undefined). Ex. `({"a": 1}, () => "b")` → `{"b": 1}` */
function renameKeys<T>(record: Record<string, T> | undefined, rename: (key: string) => string | undefined) {
  return record && Object.fromEntries(Object.entries(record).map(([k, v]) => [rename(k) ?? k, v]))
}

/** Un lock écrit par un codoc plus récent : la version installée ne sait pas relire son format sans perte. */
function assertNotNewer(from: string | undefined): void {
  if (from && compareVersions(from, CODOC_VERSION) > 0) {
    throw new Error(
      `codoc.lock a été écrit par codoc ${from}, plus récent que la version installée (${CODOC_VERSION}) : ` +
        'mettez codoc à jour avant de tirer, publier ou synchroniser (sinon la mise en page risque d’être perdue).',
    )
  }
}

/**
 * Garde-fou de version, puis avertissement si les .md du lock sont à un format antérieur (rien n'est réécrit).
 * Retourne true si `codoc migrate` est conseillé.
 */
export function checkLocalDocsFormat(state: PublishState = loadPublishState()): boolean {
  const from = state.codocVersion
  assertNotNewer(from)
  if (!Object.keys(state.pages).length || !pendingMigrations(from).length) return false
  log.warning0(
    `Les .md de ce projet sont au format de codoc ${from ?? '< 0.5.0'}, antérieur à celui de la version installée ` +
      `(${CODOC_VERSION}) : le sync peut signaler des différences ou des conflits de pure forme.`,
  )
  log.info0(
    'Pour les mettre au format courant (en local, sans appel à Confluence, mise en page publiée inchangée) : ' +
      '`codoc migrate`, puis committez les .md et codoc.lock.',
  )
  log.blank()
  return true
}

/** Signale les .md dont un swagger a été aplati par un ancien pull : à re-tirer (aucune migration ne le restaure). */
function warnFlattenedSwaggers(files: ReadonlyMap<string, {after: string}>): void {
  const flattened = [...files].filter(([, f]) => flattenedSwaggerCount(f.after)).map(([sourceFile]) => sourceFile)
  if (!flattened.length) return
  log.warning0(
    `${flattened.length} fichier(s) contiennent un swagger tiré par codoc < 0.5.0, dont la définition a perdu ses ` +
      'retours à la ligne (non restaurable hors ligne) ; leur publication est bloquée tant qu’ils ne sont pas re-tirés :',
  )
  for (const f of flattened) log.info0(`  - ${f}`)
  log.info0(
    'Pour chacun : mettez de côté vos modifications locales éventuelles, re-tirez la page ' +
      '(`codoc pull <url de la page> --keep-existing`), puis réappliquez-les.',
  )
  log.blank()
}

/**
 * `codoc migrate` : met les .md locaux du lock au format de la version installée.
 * Les swaggers aplatis par un ancien pull sont signalés (à re-tirer).
 * Un .md non modifié depuis le dernier sync le reste (empreinte du lock recalculée) ; un .md modifié reste modifié.
 * Retourne le nombre de fichiers réécrits.
 */
export function upgradeLocalDocs(state: PublishState = loadPublishState()): number {
  const from = state.codocVersion
  assertNotNewer(from)
  if (!Object.keys(state.pages).length) {
    log.info0('Aucune doc suivie dans codoc.lock : rien à migrer.')
    return 0
  }

  const migrations = pendingMigrations(from)
  const imagesDirs = imagesDirsByCodocId()
  // Un même fichier peut être suivi sur plusieurs environnements : migré une fois, empreintes de toutes ses entrées.
  const done = new Map<string, {before: string; after: string}>()
  let rewritten = 0
  const migrate = (entry: PageState | LockChild, imagesDir: string | undefined) => {
    if (!entry.sourceFile.endsWith('.md')) return
    const abs = path.resolve(PROJECT_ROOT, entry.sourceFile)
    let file = done.get(entry.sourceFile)
    if (!file) {
      if (!fileExists(abs)) return
      const before = readFile(abs)
      const after = migrateMarkdown(before, migrations)
      renameLegacyMediaCards(before, imagesDir, entry.sourceFile)
      file = {before, after}
      done.set(entry.sourceFile, file)
      if (after !== before.replace(/\r\n/g, '\n')) {
        // Fins de ligne du fichier conservées (pas de diff parasite) : pas `writeFile`, qui les aligne sur `os.EOL`.
        fs.writeFileSync(abs, before.includes('\r\n') ? after.replace(/\n/g, '\r\n') : after, 'utf8')
        rewritten++
      }
    }
    if (entry.sourceHash && entry.sourceHash === hashDocSource(file.before, imagesDir, entry.sourceFile)) {
      entry.sourceHash = hashDocSource(file.after, imagesDir, entry.sourceFile)
    }
    entry.mediaHashes = renameKeys(entry.mediaHashes, shortMediaCardName)
    entry.mediaVersions = renameKeys(entry.mediaVersions, shortMediaCardName)
  }
  if (migrations.length) {
    for (const [codocId, page] of Object.entries(state.pages)) {
      const imagesDir = imagesDirs.get(codocId)
      for (const entry of [page, ...(page.children ?? [])]) migrate(entry, imagesDir)
    }
  }
  warnFlattenedSwaggers(done)
  log.info0(
    rewritten
      ? `codoc ${from ?? '< 0.5.0'} → ${CODOC_VERSION} : ${rewritten} fichier(s) .md mis au format courant.`
      : `Les .md sont déjà au format de codoc ${CODOC_VERSION}.`,
  )
  const {codocVersion: _previous, ...rest} = state
  savePublishState({codocVersion: CODOC_VERSION, ...rest})
  return rewritten
}
