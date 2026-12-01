// Merge 3-way des sources .drawio d'une doc `both` modifiée des deux côtés. Le XML draw.io (souvent compressé)
// ne se fusionne pas ligne à ligne : chaque diagramme est repris entier, d'un côté ou de l'autre.
// Base = empreinte de chaque .drawio mémorisée dans le lock au dernier sync (`drawioHashes`) : Confluence ne sert
// que la dernière version d'une pièce jointe, re-rendre une ancienne version de page ne redonne pas l'ancien diagramme.

import fs from 'node:fs'
import path from 'node:path'

import {drawioAttachments} from '../../services/conversion/confluenceToMarkdown/diagrams/drawio-diagrams.js'
import {fileExists, readFile, writeBinaryFile} from '../../services/files-service.js'
import {hashContent} from '../../services/lock/lock-file.js'

export interface DrawioMergePlan {
  /** Modifiés côté Confluence seulement (ou absents en local) : version Confluence reprise en local. */
  take: string[]
  /** Modifiés en local seulement : version locale conservée, à publier. */
  keep: string[]
  /** Modifiés des deux côtés, différemment (ou sans empreinte de base pour trancher). */
  conflicts: string[]
}

function readIfExists(dir: string, name: string): string | undefined {
  const file = path.join(dir, name)
  return fileExists(file) ? readFile(file) : undefined
}

/**
 * Compare chaque .drawio de la version Confluence (`theirsDir`) au local (`localDir`) et à son empreinte au dernier
 * sync (`baseHashes`, nom → hash). Ex. local à l'empreinte de base, Confluence différent → `take` ;
 * Confluence à l'empreinte de base → `keep`.
 */
export function planDrawioMerge(
  localDir: string,
  theirsDir: string,
  baseHashes: Record<string, string> | undefined,
): DrawioMergePlan {
  const plan: DrawioMergePlan = {take: [], keep: [], conflicts: []}
  if (!fs.existsSync(theirsDir)) return plan
  const names = fs.readdirSync(theirsDir).filter((f) => /\.drawio$/i.test(f))
  for (const name of names.sort()) {
    const theirs = hashContent(readIfExists(theirsDir, name)!)
    const local = readIfExists(localDir, name)
    const base = baseHashes?.[name]
    if (local === undefined) plan.take.push(name)
    else if (hashContent(local) === theirs) continue
    else if (hashContent(local) === base) plan.take.push(name)
    else if (theirs === base) plan.keep.push(name)
    else plan.conflicts.push(name)
  }
  return plan
}

/**
 * Diagramme modifié sur Confluence sans nouvelle version de page (ex. édition depuis la vue de la page) : sa pièce
 * jointe .drawio diffère de son empreinte au dernier sync. Seuls les diagrammes connus du lock sont vérifiés : en
 * ajouter un modifie le corps de la page, donc sa version.
 */
export async function remoteDrawioChanged(
  storageXml: string,
  baseHashes: Record<string, string> | undefined,
  fetchAttachment: (filename: string) => Promise<string | undefined>,
): Promise<boolean> {
  if (!baseHashes) return false
  const checked = new Set<string>()
  for (const {attachment, localDrawio} of drawioAttachments(storageXml)) {
    const base = baseHashes[localDrawio]
    if (base === undefined || checked.has(localDrawio)) continue
    checked.add(localDrawio)
    const remote = await fetchAttachment(attachment)
    if (remote !== undefined && hashContent(remote) !== base) return true
  }
  return false
}

/** Recopie dans `localDir` le .drawio de la version Confluence et son rendu PNG. */
export function takeTheirsDrawio(name: string, theirsDir: string, localDir: string): void {
  for (const file of [name, name.replace(/\.drawio$/i, '.png')]) {
    const src = path.join(theirsDir, file)
    if (fileExists(src)) writeBinaryFile(path.join(localDir, file), fs.readFileSync(src))
  }
}
