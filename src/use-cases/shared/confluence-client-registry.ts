import {ConfluenceClient, createConfluenceClient} from '../../clients/confluence/confluence-client.js'
import {log} from '../../services/log/logger.js'
import {ConfluenceConfig} from '../../types/codoc-types.js'

/** Cache des clients Confluence par environnement. */
export class EnvRegistry {
  private clients = new Map<string, ConfluenceClient>()
  /** Connexion (test + log) par environnement, partagée par les appels concurrents. */
  private connections = new Map<string, Promise<ConfluenceClient>>()

  raw(env: ConfluenceConfig): ConfluenceClient {
    let c = this.clients.get(env.key)
    if (!c) {
      c = createConfluenceClient(env)
      this.clients.set(env.key, c)
    }
    return c
  }

  connect(env: ConfluenceConfig): Promise<ConfluenceClient> {
    let pending = this.connections.get(env.key)
    if (!pending) {
      const c = this.raw(env)
      pending = c.pages.testConnection().then((ok) => {
        if (!ok) throw new Error(`Connexion impossible à l'environnement "${env.key}" (${env.baseUrl}).`)
        log.success0(`Connecté à Confluence [${env.key}] - ${env.baseUrl}`)
        return c
      })
      // Échec : on retentera au prochain appel.
      pending.catch(() => this.connections.delete(env.key))
      this.connections.set(env.key, pending)
    }
    return pending
  }
}
