import {Args, Command, Flags} from '@oclif/core'

import {findLockedUrls, loadPublishState, LockedUrl, toSourceFile} from '../services/lock/lock-file.js'

export default class GetUrlFrom extends Command {
  static description =
    'Affiche l’URL Confluence de la page publiée pour une doc locale (fichier ou dossier), lue dans codoc.lock. ' +
    'Une URL par ligne ; préfixée de l’environnement s’il y en a plusieurs. Échoue si la doc n’a jamais été publiée.'

  static enableJsonFlag = true

  static examples = [
    '<%= config.bin %> <%= command.id %> doc/bl/bon-de-livraison-v4.2.md',
    '<%= config.bin %> <%= command.id %> doc/bl --env recette',
    '<%= config.bin %> <%= command.id %> doc/bl/bon-de-livraison-v4.2.md --json',
  ]

  static args = {
    path: Args.string({
      description: 'Chemin local de la doc .md ou du dossier (relatif au projet, ou absolu)',
      required: true,
    }),
  }

  static flags = {
    env: Flags.string({
      description: 'Ne renvoie que la page de cet environnement Confluence (clé). Par défaut : tous.',
    }),
  }

  async run(): Promise<{sourceFile: string; pages: LockedUrl[]}> {
    const {args, flags} = await this.parse(GetUrlFrom)

    const sourceFile = toSourceFile(args.path)
    const pages = findLockedUrls(loadPublishState(), sourceFile, flags.env)
    if (pages.length === 0) {
      const env = flags.env ? ` (environnement "${flags.env}")` : ''
      this.error(`Aucune page Confluence publiée pour "${sourceFile}"${env} dans codoc.lock.`, {exit: 1})
    }

    for (const p of pages) this.log(pages.length > 1 ? `${p.environment}\t${p.confluenceUrl}` : p.confluenceUrl)
    return {sourceFile, pages}
  }
}
