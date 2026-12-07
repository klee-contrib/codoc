import {Command, Flags} from '@oclif/core'

import {jiraPull} from '../../use-cases/jira/jira-pull.js'

export default class JiraPull extends Command {
  static description =
    'Importe les tickets Jira des lots `jira.issues` de codoc.yaml (requêtes JQL) : un .md par ticket, ' +
    '<path>/<PROJET>/<CLÉ>.md, avec ses pièces jointes. Import à sens unique : Jira fait foi, ' +
    'une modification locale est écrasée. Seuls les tickets modifiés depuis le dernier import sont régénérés.'

  static examples = [
    '<%= config.bin %> jira pull',
    '<%= config.bin %> jira pull --entry f3a9 --dry-run',
    '<%= config.bin %> jira pull --full --confirm',
  ]

  static flags = {
    entry: Flags.string({
      char: 'e',
      description: "N'importe que ce lot (son codocId ou son path). Par défaut : tous.",
    }),
    full: Flags.boolean({
      description: 'Régénère tous les tickets, même inchangés depuis le dernier import.',
      default: false,
    }),
    'dry-run': Flags.boolean({
      description: "Affiche les tickets à écrire et à supprimer, sans rien écrire (ni fichier, ni codoc.lock).",
      default: false,
    }),
    confirm: Flags.boolean({
      char: 'f',
      allowNo: true,
      description:
        'Répond automatiquement à la suppression des tickets sortis de leur requête : --confirm supprime (CI), ' +
        '--no-confirm garde. Non fourni : demande.',
    }),
  }

  async run() {
    const {flags} = await this.parse(JiraPull)
    await jiraPull({entry: flags.entry, full: flags.full, dryRun: flags['dry-run'], confirm: flags.confirm})
  }
}
