import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { validateSkinPng } from '@shared/png'
import type { DefaultSkins, SkinModel } from '@shared/types'
import { USER_AGENT } from './download'
import { paths } from './paths'
import { fileRangeSource, httpRangeSource, readZipEntries, type RangeSource } from './zip-range'

/**
 * Skins padrão do jogo (Steve e Alex) para a pré-visualização de quem ainda não escolheu uma skin.
 * O launcher não embute arte da Mojang: as texturas são lidas do próprio client.jar do Minecraft,
 * primeiro de um já baixado em minecraft/versions e, se não houver, do servidor oficial da Mojang
 * lendo só o pedaço necessário do .jar (HTTP Range). O resultado fica em cache na pasta skins/.
 */

const ENTRIES: Record<SkinModel, string[]> = {
  // 1.19.3+ (várias skins padrão) e versões anteriores.
  classic: ['assets/minecraft/textures/entity/player/wide/steve.png', 'assets/minecraft/textures/entity/steve.png'],
  slim: ['assets/minecraft/textures/entity/player/slim/alex.png', 'assets/minecraft/textures/entity/alex.png']
}
const MODELS: SkinModel[] = ['classic', 'slim']
const cacheFile = (model: SkinModel): string => join(paths.skins(), `padrao-${model === 'classic' ? 'steve' : 'alex'}.png`)
const VERSION_MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json'

type Found = Partial<Record<SkinModel, Buffer>>

/** Preenche em `into` só os modelos que ainda faltam. */
function fill(into: Found, from: Found): void {
  for (const model of MODELS) into[model] ??= from[model]
}

function pick(entries: Map<string, Buffer>): Found {
  const out: Found = {}
  for (const model of MODELS) {
    const png = ENTRIES[model].map((name) => entries.get(name)).find(Boolean)
    if (!png) continue
    try {
      validateSkinPng(png)
      out[model] = png
    } catch {
      // textura inesperada: ignora
    }
  }
  return out
}

async function fromSource(open: () => Promise<RangeSource>): Promise<Found> {
  const source = await open()
  try {
    return pick(await readZipEntries(source, MODELS.flatMap((m) => ENTRIES[m])))
  } finally {
    await source.close?.()
  }
}

/** client.jar já baixados (versions/<id>/<id>.jar), do mais recente para o mais antigo. */
async function localJars(): Promise<string[]> {
  const root = join(paths.minecraft(), 'versions')
  const dirs = await readdir(root).catch(() => [] as string[])
  const jars: { file: string; mtime: number }[] = []
  for (const id of dirs) {
    const file = join(root, id, `${id}.jar`)
    const info = await stat(file).catch(() => null)
    if (info?.isFile() && info.size > 1_000_000) jars.push({ file, mtime: info.mtimeMs })
  }
  return jars.sort((a, b) => b.mtime - a.mtime).map((j) => j.file)
}

async function remoteClientJarUrl(): Promise<string> {
  const headers = { 'User-Agent': USER_AGENT }
  const json = async (url: string): Promise<any> => {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) })
    if (!res.ok) throw new Error(`HTTP ${res.status} em ${url}`)
    return res.json()
  }
  const manifest = await json(VERSION_MANIFEST)
  const latest = manifest.versions.find((v: { id: string }) => v.id === manifest.latest.release)
  const version = await json(latest.url)
  return version.downloads.client.url as string
}

async function findDefaultSkins(): Promise<Found> {
  const found: Found = {}
  const missing = (): boolean => MODELS.some((m) => !found[m])

  for (const model of MODELS) {
    const cached = await readFile(cacheFile(model)).catch(() => null)
    if (cached) found[model] = cached
  }
  if (!missing()) return found

  const fresh: Found = {}
  for (const jar of await localJars()) {
    if (MODELS.every((m) => found[m] || fresh[m])) break
    fill(fresh, await fromSource(() => fileRangeSource(jar)).catch(() => ({})))
  }
  if (MODELS.some((m) => !found[m] && !fresh[m])) {
    try {
      const url = await remoteClientJarUrl()
      fill(fresh, await fromSource(() => httpRangeSource(url, { 'User-Agent': USER_AGENT })))
    } catch (err) {
      console.warn('Skins padrão indisponíveis agora:', err instanceof Error ? err.message : err)
    }
  }

  await mkdir(paths.skins(), { recursive: true })
  for (const model of MODELS) {
    const png = fresh[model]
    if (!png || found[model]) continue
    found[model] = png
    await writeFile(cacheFile(model), png).catch(() => undefined)
  }
  return found
}

let known: Found = {}
let inflight: Promise<Found> | null = null

export async function getDefaultSkins(): Promise<DefaultSkins> {
  // Depois de achar as duas, não procura mais; se faltou alguma (offline), tenta de novo na próxima chamada.
  if (MODELS.some((m) => !known[m])) {
    inflight ??= findDefaultSkins().finally(() => (inflight = null))
    known = await inflight
  }
  const url = (png?: Buffer): string | null => (png ? `data:image/png;base64,${png.toString('base64')}` : null)
  return { classic: url(known.classic), slim: url(known.slim) }
}
