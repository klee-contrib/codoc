import {Command, Flags} from '@oclif/core'

import {loadRawConfig} from '../config/codoc-config-raw.js'
import {confluenceAccessInputs} from '../config/codoc-inputs.js'
import {requestAll, resolveInputs} from '../services/resolve-inputs.js'
import {checkLocalDocsFormat} from '../use-cases/shared/local-docs-migration.js'
import {sync} from '../use-cases/sync/sync.js'

export default class Sync extends Command {
  static description = 'Synchronise chaque doc locale et Confluence, puis importe les tickets Jira (jira.issues)'

  static flags = {
    env: Flags.string({
      description: 'Ne synchronise que cet environnement Confluence (clé). Par défaut : tous.',
    }),
    confirm: Flags.boolean({
      char: 'f',
      allowNo: true,
      description:
        'Répond automatiquement aux suppressions de pages et adoptions de page en conflit de titre : ' +
        '--confirm accepte tout (CI), --no-confirm refuse tout (rien de risqué ne se fait). ' +
        'Non fourni : demande à chaque cas, comme en local. Vaut aussi pour les tickets Jira sortis de leur requête.',
    }),
    jira: Flags.boolean({
      allowNo: true,
      description:
        'Importe aussi les tickets Jira (`jira.issues` de codoc.yaml, comme `codoc jira pull`) après les docs. ' +
        'Par défaut : oui, sauf avec --env.',
    }),
  }

  async run() {
    const {flags} = await this.parse(Sync)

    const access = confluenceAccessInputs(loadRawConfig().atlassian?.environments)
    await resolveInputs(access, requestAll(access))
    checkLocalDocsFormat()

    await sync({
      env: flags.env,
      confirm: flags.confirm,
      jira: flags.jira,
    })
  }
}
