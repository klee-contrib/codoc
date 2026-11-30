import {ConfluenceHttp} from '../confluence-client.js'

export class ConfluenceUsersClient {
  // Mémoïse par accountId (succès ET échec) : un pull de dossier mentionne souvent les mêmes personnes.
  private readonly displayNames = new Map<string, Promise<string | undefined>>()

  constructor(private readonly http: ConfluenceHttp) {}

  /**
   * Nom affiché d'un utilisateur (v1 `GET user?accountId=…` - Cloud n'accepte plus username/userkey).
   * `undefined` si la réponse n'a pas de nom ; rejette en cas d'erreur HTTP/réseau.
   */
  getDisplayName(accountId: string): Promise<string | undefined> {
    let pending = this.displayNames.get(accountId)
    if (!pending) {
      pending = this.http.v1
        .get('user', {searchParams: {accountId}})
        .json<{displayName?: string; publicName?: string}>()
        .then((user) => user.displayName ?? user.publicName)
      this.displayNames.set(accountId, pending)
    }
    return pending
  }
}
