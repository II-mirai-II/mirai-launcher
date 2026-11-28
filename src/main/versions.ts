import { spawn } from 'node:child_process'
import { mkdir, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { MinecraftFolder, Version, type ResolvedVersion } from '@xmcl/core'
import {
  ProgressTrackerMultiple,
  createDefaultNodeInstallRuntime,
  executeInstallManifest,
  resolveAssetMetadataInstallManifest,
  resolveAssetObjectInstallFiles,
  resolveLibraryInstallFiles,
  type InstallFile
} from '@xmcl/installer'
import { groupByMinecraft, type MinecraftNeoForgeGroup } from '@shared/neoforge'
import type { Instance } from '@shared/types'
import { readJsonFile, writeJsonAtomic } from './config'
import { downloadFile, fetchJson, fetchText, hashFile } from './download'
import type { ProgressFn } from './events'
import { ensureJava } from './java'
import { saveInstance } from './instances'
import { paths } from './paths'

const NEOFORGE_VERSIONS_URL = 'https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge'
const MOJANG_MANIFEST_URL = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json'
const CACHE_TTL_MS = 10 * 60 * 1000

interface VersionListCache {
  fetchedAt: number
  versions: string[]
}

interface MojangManifest {
  versions: { id: string; type: string; url: string; sha1: string }[]
}

/** Lista as versões do NeoForge (rede, com cache em disco como fallback offline). */
export async function listNeoForgeGroups(includeBeta: boolean, refresh = false): Promise<{ groups: MinecraftNeoForgeGroup[]; fromCache: boolean }> {
  const cacheFile = join(paths.cache(), 'neoforge-versions.json')
  const cache = await readJsonFile<VersionListCache>(cacheFile)

  if (cache && !refresh && Date.now() - cache.fetchedAt < CACHE_TTL_MS) {
    return { groups: groupByMinecraft(cache.versions, includeBeta), fromCache: true }
  }
  try {
    const data = await fetchJson<{ versions: string[] }>(NEOFORGE_VERSIONS_URL)
    await writeJsonAtomic(cacheFile, { fetchedAt: Date.now(), versions: data.versions } satisfies VersionListCache)
    return { groups: groupByMinecraft(data.versions, includeBeta), fromCache: false }
  } catch (err) {
    if (cache) return { groups: groupByMinecraft(cache.versions, includeBeta), fromCache: true }
    throw new Error(`Não foi possível obter a lista de versões do NeoForge (sem internet?): ${err instanceof Error ? err.message : err}`)
  }
}

async function getMojangManifest(): Promise<MojangManifest> {
  const cacheFile = join(paths.cache(), 'mojang-manifest.json')
  try {
    const manifest = await fetchJson<MojangManifest>(MOJANG_MANIFEST_URL)
    await writeJsonAtomic(cacheFile, manifest)
    return manifest
  } catch (err) {
    const cached = await readJsonFile<MojangManifest>(cacheFile)
    if (cached) return cached
    throw new Error(`Não foi possível obter o manifesto de versões da Mojang: ${err instanceof Error ? err.message : err}`)
  }
}

/** Baixa só se o arquivo não existir ou o SHA-1 divergir. */
async function ensureFile(url: string, dest: string, sha1: string, size?: number): Promise<void> {
  if ((await hashFile(dest, 'sha1')) === sha1.toLowerCase()) return
  await downloadFile(url, dest, { sha1, size })
}

async function installFiles(files: InstallFile[], label: string, progress: ProgressFn): Promise<void> {
  if (files.length === 0) return
  const tracker = new ProgressTrackerMultiple()
  const runtime = createDefaultNodeInstallRuntime({ tracker, maxConcurrency: 8 })
  const timer = setInterval(() => progress('download', label, tracker.progress, tracker.total), 300)
  try {
    await executeInstallManifest({ schemaVersion: 1, tasks: [{ id: 'files', type: 'files', files }] }, runtime)
  } finally {
    clearInterval(timer)
  }
}

/** Libraries + assets de uma versão já resolvida. */
async function installDependencies(resolved: ResolvedVersion, folder: MinecraftFolder, progress: ProgressFn): Promise<void> {
  progress('libraries', 'Verificando bibliotecas...')
  await installFiles(resolveLibraryInstallFiles(resolved.libraries, folder), 'Baixando bibliotecas...', progress)

  progress('assets', 'Obtendo índice de assets...')
  await executeInstallManifest(resolveAssetMetadataInstallManifest(resolved, folder), createDefaultNodeInstallRuntime())
  const assetFiles = await resolveAssetObjectInstallFiles(resolved, folder)
  for (const file of assetFiles) file.trustExistingSize = true // evita re-hash de milhares de arquivos
  await installFiles(assetFiles, 'Baixando assets...', progress)
}

function neoForgeInstallerUrl(version: string): string {
  return `https://maven.neoforged.net/releases/net/neoforged/neoforge/${version}/neoforge-${version}-installer.jar`
}

/** Baixa (e verifica pelo .sha1 do Maven) o instalador do NeoForge para o cache. */
export async function downloadNeoForgeInstaller(neoforge: string, progress: ProgressFn): Promise<string> {
  const installerJar = join(paths.cache(), 'installers', `neoforge-${neoforge}-installer.jar`)
  const url = neoForgeInstallerUrl(neoforge)
  progress('neoforge', `Baixando instalador do NeoForge ${neoforge}...`)
  const expectedSha1 = (await fetchText(`${url}.sha1`)).trim().split(/\s+/)[0]
  await ensureFile(url, installerJar, expectedSha1)
  return installerJar
}

/** Garante o json do Minecraft vanilla no disco e o resolve (usado para descobrir o Java exigido). */
export async function resolveVanilla(minecraft: string): Promise<ResolvedVersion> {
  const mcDir = paths.minecraft()
  await mkdir(mcDir, { recursive: true })
  const manifest = await getMojangManifest()
  const entry = manifest.versions.find((v) => v.id === minecraft)
  if (!entry) throw new Error(`O Minecraft ${minecraft} não existe no manifesto da Mojang.`)
  await ensureFile(entry.url, MinecraftFolder.from(mcDir).getVersionJson(minecraft), entry.sha1)
  return Version.parse(mcDir, minecraft)
}

/** Executa o instalador do NeoForge com os argumentos dados (--installClient / --installServer). */
export async function runNeoForgeInstaller(javaPath: string, installerJar: string, args: string[], cwd: string, progress: ProgressFn): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(javaPath, ['-jar', installerJar, ...args], { cwd, windowsHide: true })
    let tail = ''
    const onData = (buf: Buffer): void => {
      const text = buf.toString('utf8')
      tail = (tail + text).slice(-4000)
      // O instalador lista milhares de arquivos .class; só as linhas de etapa interessam.
      const last = text
        .split(/\r?\n/)
        .filter((l) => l.trim() && !l.trim().endsWith('.class'))
        .pop()
      if (last) progress('neoforge', `NeoForge: ${last.trim().slice(0, 120)}`)
    }
    child.stdout.on('data', onData)
    child.stderr.on('data', onData)
    child.on('error', reject)
    child.on('close', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`O instalador do NeoForge falhou (código ${code}).\n${tail.trim().split(/\r?\n/).slice(-8).join('\n')}`))
    })
  })
}

/** Encontra a pasta de versão criada pelo instalador do NeoForge. */
async function findNeoForgeVersionId(mcDir: string, neoforge: string): Promise<string> {
  const dirs = await readdir(join(mcDir, 'versions'))
  const found = dirs.find((d) => d.toLowerCase().includes('neoforge') && d.includes(neoforge))
  if (!found) throw new Error(`O NeoForge ${neoforge} foi instalado, mas a pasta de versão não foi encontrada.`)
  return found
}

/**
 * Instala Minecraft + NeoForge + bibliotecas + assets de uma instância.
 * Idempotente: arquivos já válidos (por hash) não são baixados novamente.
 */
export async function installInstance(inst: Instance, progress: ProgressFn): Promise<Instance> {
  const mcDir = paths.minecraft()
  const folder = MinecraftFolder.from(mcDir)
  await mkdir(mcDir, { recursive: true })

  // 1) Minecraft vanilla: json + jar
  progress('minecraft', 'Obtendo manifesto de versões...')
  const vanilla = await resolveVanilla(inst.minecraft)
  const client = vanilla.downloads.client
  if (!client) throw new Error(`A versão ${inst.minecraft} não possui client.jar.`)
  progress('minecraft', `Baixando Minecraft ${inst.minecraft}...`)
  await ensureFile(client.url, folder.getVersionJar(inst.minecraft), client.sha1, client.size)

  // 2) Java para rodar o instalador do NeoForge (o exigido pelo Minecraft)
  const java = await ensureJava(vanilla.javaVersion.majorVersion, progress, inst.javaPath)

  // 3) NeoForge via instalador oficial
  const installerJar = await downloadNeoForgeInstaller(inst.neoforge, progress)
  // O instalador exige um launcher_profiles.json no destino.
  const profiles = folder.launcherProfile
  if ((await hashFile(profiles, 'sha1')) === null) {
    await writeFile(profiles, JSON.stringify({ profiles: {}, version: 3 }), 'utf8')
  }
  progress('neoforge', 'Executando instalador do NeoForge...')
  await runNeoForgeInstaller(java.runtime.path, installerJar, ['--installClient', mcDir], mcDir, progress)
  const versionId = await findNeoForgeVersionId(mcDir, inst.neoforge)

  // 4) Bibliotecas e assets da versão combinada
  const resolved = await Version.parse(mcDir, versionId)
  await installDependencies(resolved, folder, progress)

  const updated: Instance = { ...inst, versionId }
  await saveInstance(updated)
  return updated
}
