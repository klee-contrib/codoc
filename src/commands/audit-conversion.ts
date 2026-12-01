import path from 'path'

import {Args, Command, Flags} from '@oclif/core'

import {loadRawConfig} from '../config/codoc-config-raw.js'
import {PROJECT_ROOT} from '../config/codoc-paths.js'
import {confluenceAccessInputs} from '../config/codoc-inputs.js'
import {writeFile} from '../services/files-service.js'
import {log} from '../services/log/logger.js'
import {requestAll, resolveInputs} from '../services/resolve-inputs.js'
import {auditConversion} from '../use-cases/audit/audit-conversion.js'
import {auditPageLine, auditSummaryLines, formatAuditReport, summarizeAudit} from '../use-cases/audit/audit-report.js'

export default class AuditConversion extends Command {
  static description =
    'Mesure la fidélité de la conversion Confluence ↔ markdown : simule un pull puis un publish de chaque page ' +
    '(sans rien modifier) et liste ce qui serait perdu ou modifié (macros, attributs, texte). ' +
    'Sans URL : toutes les pages suivies dans codoc.lock. Rapport détaillé écrit en markdown.'

  static examples = [
    '<%= config.bin %> <%= command.id %>',
    '<%= config.bin %> <%= command.id %> https://xxx.atlassian.net/wiki/spaces/DOCS/pages/123456 --recursive',
    '<%= config.bin %> <%= command.id %> https://xxx.atlassian.net/wiki/spaces/DOCS/folder/98765 -o audit.md',
  ]

  static args = {
    url: Args.string({
      description: 'URL d’une page ou d’un dossier Confluence. Par défaut : toutes les pages de codoc.lock.',
    }),
  }

  static flags = {
    env: Flags.string({
      description: 'Environnement Confluence (clé). Par défaut : déduit de l’URL, ou tous les environnements du lock.',
    }),
    recursive: Flags.boolean({
      char: 'r',
      description: 'Avec une URL de page : audite aussi ses sous-pages.',
    }),
    'images-dir': Flags.string({
      description:
        'Dossier d’images supposé pour les pages hors codoc.yaml, comme `pull --images-dir` ' +
        '("" pour aucun : les draw.io restent des macros). Par défaut : doc/img.',
    }),
    output: Flags.string({
      char: 'o',
      description: 'Fichier du rapport détaillé (markdown).',
      default: 'codoc-audit.md',
    }),
  }

  async run(): Promise<void> {
    const {args, flags} = await this.parse(AuditConversion)

    const access = confluenceAccessInputs(loadRawConfig().atlassian?.environments)
    await resolveInputs(access, requestAll(access))

    const result = await auditConversion({
      url: args.url,
      env: flags.env,
      recursive: flags.recursive,
      imagesDir: flags['images-dir'],
      onPage: (page) => log.raw(`  ${auditPageLine(page)}`),
    })
    if (!result.pages.length && !result.failures.length) {
      this.error('Aucune page à auditer : passe une URL Confluence ou suis des docs dans codoc.lock.', {exit: 1})
    }

    writeFile(path.resolve(PROJECT_ROOT, flags.output), formatAuditReport(result))
    log.blank()
    for (const line of auditSummaryLines(summarizeAudit(result))) log.raw(line)
    log.info0(`Rapport détaillé : ${flags.output}`)
  }
}
