// accountIds des mentions utilisateur d'un Storage Format, sans doublon, dans l'ordre d'apparition.
// Sert à résoudre les noms (I/O réseau) AVANT la conversion synchrone.
// Ex. `userAccountIds('<ri:user ri:account-id="a" /><ri:user ri:account-id="a" />')` → `["a"]`
export function userAccountIds(storageXml: string): string[] {
  const ids = new Set<string>();
  for (const m of storageXml.matchAll(/<ri:user\b[^>]*?\bri:account-id="([^"]+)"/g)) ids.add(m[1]);
  return [...ids];
}
