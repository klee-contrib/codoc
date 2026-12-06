// Isole un fichier de test du vrai codoc.lock : PROJECT_ROOT (et donc STATE_FILE) vaut le répertoire courant au
// chargement de codoc-paths. À importer en tout premier, avant tout module qui en dépend ; chaque fichier de test
// tourne dans son propre processus, donc son propre dossier temporaire (pas de course entre fichiers).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codoc-lock-test-'))
process.chdir(dir)
process.on('exit', () => {
  process.chdir(os.tmpdir())
  fs.rmSync(dir, {recursive: true, force: true})
})
