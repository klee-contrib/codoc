import {Command} from '@oclif/core'

import {upgradeLocalDocs} from '../use-cases/shared/local-docs-migration.js'

export default class Migrate extends Command {
  static description =
    'Met les .md suivis par codoc.lock au format de la version installée de codoc, après une montée de version ' +
    '(local, sans appel à Confluence ; mise en page publiée inchangée). Un .md non modifié depuis le dernier sync le reste.'

  static examples = ['<%= config.bin %> <%= command.id %>']

  async run(): Promise<void> {
    await this.parse(Migrate)
    upgradeLocalDocs()
  }
}
