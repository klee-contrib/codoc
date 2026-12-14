import {Args, Command, Flags} from '@oclif/core'

import {INPUTS} from '../config/codoc-inputs.js'
import {resolveInputs} from '../services/resolve-inputs.js'
import {checkLocalDocsFormat} from '../use-cases/shared/local-docs-migration.js'
import {publish} from '../use-cases/publish/publish.js'

export default class Publish extends Command {
  static description =
    'Publie une doc locale (fichier ou dossier) vers Confluence, avec ajout optionnel à codoc.yaml. ' +
    'Toute information non fournie en flag (ni en variable d’environnement, ni dans codoc.yaml) est demandée en console ' +
    '(terminal interactif uniquement : sinon la commande échoue en listant ce qui manque).'

  static args = {
    path: Args.string({
      description: 'Chemin local relatif de la doc .md ou du dossier à publier',
      required: false,
    }),
  }

  static flags = {
    'in-config': Flags.boolean({
      allowNo: true,
      description:
        "Ajoute l'entrée codoc.yaml de cette doc. --no-in-config publie sans toucher ni à " +
        'codoc.yaml ni à codoc.lock (publication ponctuelle, non suivie par `codoc sync`). ' +
        'Non fourni : demande en fin de commande. Ignoré si le domaine est absent de codoc.yaml et non ajouté.',
    }),
    'keep-existing': Flags.boolean({
      allowNo: true,
      description:
        'Si une entrée codoc.yaml existe déjà pour ce chemin, la met à jour en place (--keep-existing, ' +
        'valeurs existantes comme défauts) ou en crée une séparée (--no-keep-existing). ' +
        'Non fourni : demande le cas échéant.',
    }),
    'parent-page': Flags.string({
      description:
        'URL de la page Confluence parente cible ("" pour aucun parent). Par défaut : celle de la config ' +
        'existante, sinon prompt. L’environnement est déduit de son domaine (absent de codoc.yaml : ajout proposé, ' +
        'sinon publication ponctuelle).',
    }),
    title: Flags.string({
      description:
        'Titre de la page Confluence (fichier unique uniquement), utilisé si le .md n\'a pas de « # Titre » en tête : sinon ce H1 fait le titre.',
    }),
    prefix: Flags.string({
      description:
        'Préfixe ajouté devant le titre de la page (ou de chaque page, pour un dossier). Par défaut : ' +
        'celui de la config existante, sinon aucun (prompt, vide accepté).',
    }),
    'maintained-in': Flags.string({
      options: ['both', 'code', 'confluence'],
      description:
        'Source de vérité enregistrée pour les prochains `codoc sync` : both → modifiable des deux côtés ' +
        '(merge au sync) ; code → le .md local fait foi ; confluence → la page fait foi. Par défaut : both. N’affecte pas cette publication elle-même ' +
        '(toujours un envoi local → Confluence).',
    }),
  }

  async run() {
    const {args, flags} = await this.parse(Publish)
    // Publication ponctuelle (--no-in-config) : codoc.lock n'est pas touché.
    if (flags['in-config'] !== false) checkLocalDocsFormat()

    // Identifiants résolus par le use-case, une fois l'environnement cible connu.
    const {docPath} = await resolveInputs(INPUTS, {docPath: {flag: args.path}})

    await publish(docPath, {
      inConfig: flags['in-config'],
      keepExisting: flags['keep-existing'],
      parentPage: flags['parent-page'],
      title: flags.title,
      prefix: flags.prefix,
      maintainedIn: flags['maintained-in'],
    })
  }
}
