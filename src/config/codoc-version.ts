import fs from 'node:fs'

/** Version du CLI codoc en cours d'exécution (package.json, même chemin relatif depuis src/ et dist/). */
export const CODOC_VERSION: string = (
  JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {version: string}
).version

/** Compare deux versions `x.y.z` (suffixe de pré-version ignoré). Ex. `compareVersions("0.10.0", "0.9.1")` → `1` */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => v.split('-')[0].split('.').map((n) => Number(n) || 0)
  const [pa, pb] = [parts(a), parts(b)]
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d) return Math.sign(d)
  }
  return 0
}
