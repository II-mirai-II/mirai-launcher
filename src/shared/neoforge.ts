/**
 * Mapeamento entre versões do NeoForge e versões do Minecraft (funções puras).
 *
 * Formatos reais publicados em maven.neoforged.net:
 *  - Antigo:  A.B.build[-beta]            -> MC 1.A.B  (ou 1.A quando B == 0)   ex.: 21.1.80 -> 1.21.1, 21.0.5 -> 1.21
 *  - Novo:    YY.D.H.build[-beta]         -> MC YY.D[.H] (H == 0 é omitido)      ex.: 26.1.2.112 -> 26.1.2, 26.2.0.88 -> 26.2
 *  - Descartadas: snapshots (`-alpha`, `+snapshot-N`) e builds de brincadeira (`0.25w14craftmine.N`).
 */

export interface NeoForgeEntry {
  version: string
  minecraft: string
  beta: boolean
}

const OLD_FORMAT = /^(\d+)\.(\d+)\.(\d+)(-beta)?$/
const NEW_FORMAT = /^(\d+)\.(\d+)\.(\d+)\.(\d+)(-beta)?$/

/** Primeiro "major" que usa o esquema novo de versionamento por ano. */
const NEW_SCHEME_MIN_MAJOR = 26

export function parseNeoForgeVersion(version: string): NeoForgeEntry | null {
  const novo = NEW_FORMAT.exec(version)
  if (novo && Number(novo[1]) >= NEW_SCHEME_MIN_MAJOR) {
    const [, yy, d, h, , beta] = novo
    const minecraft = Number(h) === 0 ? `${yy}.${d}` : `${yy}.${d}.${h}`
    return { version, minecraft, beta: Boolean(beta) }
  }

  const antigo = OLD_FORMAT.exec(version)
  if (antigo && Number(antigo[1]) < NEW_SCHEME_MIN_MAJOR) {
    const [, a, b, , beta] = antigo
    const minecraft = Number(b) === 0 ? `1.${a}` : `1.${a}.${b}`
    return { version, minecraft, beta: Boolean(beta) }
  }

  return null
}

/** Compara strings de versão numéricas separadas por ponto (ignora sufixos como `-beta`). */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('-')[0].split('.').map(Number)
  const pb = b.split('-')[0].split('.').map(Number)
  const len = Math.max(pa.length, pb.length)
  for (let i = 0; i < len; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (diff !== 0) return diff
  }
  return 0
}

/** Converte "1.21.1" em chave comparável: remove o "1." inicial do esquema antigo. */
function mcSortKey(mc: string): string {
  return mc.startsWith('1.') ? mc.slice(2) : mc
}

/**
 * Pasta (em minecraft/versions) criada pelo instalador para esta versão do NeoForge.
 * O nome padrão é "neoforge-<versão>"; sem ele, aceita outro nome com "neoforge" desde que a versão
 * apareça inteira. Uma busca por substring confundiria 21.1.8 com 21.1.80.
 */
export function findNeoForgeVersionDir(dirs: string[], version: string): string | null {
  const exact = `neoforge-${version}`.toLowerCase()
  const byName = dirs.find((d) => d.toLowerCase() === exact)
  if (byName) return byName
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const whole = new RegExp(`(^|[^\\d.])${escaped}($|[^\\d.])`)
  return dirs.find((d) => d.toLowerCase().includes('neoforge') && whole.test(d)) ?? null
}

export interface MinecraftNeoForgeGroup {
  minecraft: string
  /** Mais recente primeiro. */
  versions: NeoForgeEntry[]
}

/**
 * Agrupa as versões do NeoForge por versão do Minecraft, com Minecraft mais recente primeiro.
 * Dentro de cada grupo, a versão mais recente vem primeiro.
 */
export function groupByMinecraft(allVersions: string[], includeBeta: boolean): MinecraftNeoForgeGroup[] {
  const groups = new Map<string, NeoForgeEntry[]>()
  for (const raw of allVersions) {
    const entry = parseNeoForgeVersion(raw)
    if (!entry) continue
    if (entry.beta && !includeBeta) continue
    const list = groups.get(entry.minecraft) ?? []
    list.push(entry)
    groups.set(entry.minecraft, list)
  }

  const result: MinecraftNeoForgeGroup[] = []
  for (const [minecraft, versions] of groups) {
    versions.sort((x, y) => compareVersions(y.version, x.version))
    result.push({ minecraft, versions })
  }
  // Esquema novo (YY.*) é sempre mais recente que o antigo (1.*): comparar como número resolve (26 > 21).
  result.sort((x, y) => compareVersions(mcSortKey(y.minecraft), mcSortKey(x.minecraft)))
  return result
}
