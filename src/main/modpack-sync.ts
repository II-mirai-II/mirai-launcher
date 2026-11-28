import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readdir, rmdir, stat, unlink } from 'node:fs/promises'
import { dirname, join, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import type { PackFile, PackManifest, PackState } from '@shared/types'
import { planSync, resolveInside, type LocalFile } from './modpack-core'

export interface SyncArgs {
  manifest: PackManifest
  instanceDir: string
  previous: PackState | null
  /** Baixa `file` para `dest` já verificando sha1/size. Deve lançar em caso de falha. */
  download: (file: PackFile, dest: string) => Promise<void>
  onProgress?: (done: number, total: number, file: string) => void
  concurrency?: number
}

export interface SyncOutcome {
  /** path -> sha1 dos arquivos que passam a ser gerenciados pelo launcher. */
  managed: Record<string, string>
  downloaded: number
  removed: number
  kept: number
}

async function sha1Of(path: string): Promise<string> {
  const hash = createHash('sha1')
  await pipeline(createReadStream(path), hash)
  return hash.digest('hex')
}

async function inspect(instanceDir: string, path: string, expectedSize?: number): Promise<LocalFile> {
  try {
    const info = await stat(resolveInside(instanceDir, path))
    if (!info.isFile()) return { exists: true, size: info.size }
    if (expectedSize !== undefined && info.size !== expectedSize) return { exists: true, size: info.size }
    return { exists: true, size: info.size, sha1: await sha1Of(resolveInside(instanceDir, path)) }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { exists: false }
    throw err
  }
}

async function pruneEmptyDirs(instanceDir: string, fromDir: string): Promise<void> {
  const root = resolve(instanceDir)
  let dir = resolve(fromDir)
  // Só apaga subpastas vazias; as pastas de primeiro nível (mods/, config/) permanecem.
  while (dir.startsWith(root + sep) && dirname(dir) !== root) {
    if ((await readdir(dir)).length > 0) return
    await rmdir(dir)
    dir = dirname(dir)
  }
}

async function runPool<T>(items: T[], concurrency: number, worker: (item: T) => Promise<void>): Promise<void> {
  let next = 0
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++]
      await worker(item)
    }
  })
  await Promise.all(runners)
}

/** Sincroniza a pasta da instância com o manifesto. Não toca em nada que o launcher não tenha instalado. */
export async function syncPackFiles(args: SyncArgs): Promise<SyncOutcome> {
  const { manifest, instanceDir, previous } = args

  const local = new Map<string, LocalFile>()
  for (const file of manifest.files) local.set(file.path, await inspect(instanceDir, file.path, file.size))
  for (const path of Object.keys(previous?.files ?? {})) {
    if (!local.has(path)) local.set(path, await inspect(instanceDir, path))
  }

  const plan = planSync(manifest, previous, local)

  let done = 0
  const total = plan.download.length
  await runPool(plan.download, args.concurrency ?? 4, async (file) => {
    await args.download(file, resolveInside(instanceDir, file.path))
    args.onProgress?.(++done, total, file.path)
  })

  for (const path of plan.remove) {
    const full = resolveInside(instanceDir, path)
    await unlink(full)
    await pruneEmptyDirs(instanceDir, dirname(full))
  }

  // Quem fica sob gestão do launcher: o que baixamos agora + o que já estava idêntico ao manifesto/instalado antes.
  const downloaded = new Set(plan.download.map((f) => f.path))
  const managed: Record<string, string> = {}
  for (const file of manifest.files) {
    const cur = local.get(file.path)
    const prevSha = previous?.files[file.path]
    if (downloaded.has(file.path)) managed[file.path] = file.sha1
    else if (prevSha && cur?.sha1 === prevSha) managed[file.path] = prevSha
    else if (file.overwrite !== false && cur?.sha1 === file.sha1) managed[file.path] = file.sha1
  }

  return { managed, downloaded: plan.download.length, removed: plan.remove.length, kept: plan.kept.length }
}

export interface GeneratedPack {
  manifest: PackManifest
  warnings: string[]
}

const GITHUB_FILE_LIMIT = 95 * 1024 * 1024

async function* walk(base: string, rel: string): AsyncGenerator<string> {
  const entries = await readdir(join(base, rel), { withFileTypes: true })
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const childRel = `${rel}/${entry.name}`
    if (entry.isDirectory()) yield* walk(base, childRel)
    else if (entry.isFile()) yield childRel
  }
}

/** Gera o manifesto a partir de uma pasta (raiz do repositório do modpack). */
export async function generateManifest(
  dir: string,
  meta: { name: string; version: string; minecraft: string; neoforge: string },
  folders: string[],
  /** Arquivos soltos na raiz (ex.: options.txt). Sempre com overwrite:false: valem na primeira instalação. */
  rootFiles: string[] = []
): Promise<GeneratedPack> {
  const files: PackFile[] = []
  const warnings: string[] = []
  for (const name of rootFiles) {
    if (name.includes('/') || name.includes('\\') || name.startsWith('.')) continue
    try {
      const info = await stat(join(dir, name))
      if (!info.isFile()) continue
      files.push({ path: name, sha1: await sha1Of(join(dir, name)), size: info.size, overwrite: false })
    } catch {
      warnings.push(`"${name}" não foi encontrado na pasta e ficou fora do manifesto.`)
    }
  }
  for (const folder of folders) {
    try {
      if (!(await stat(join(dir, folder))).isDirectory()) continue
    } catch {
      continue // a pasta não existe: ignorar
    }
    for await (const path of walk(dir, folder)) {
      const full = join(dir, path)
      const info = await stat(full)
      if (info.size > GITHUB_FILE_LIMIT) {
        warnings.push(`"${path}" tem ${(info.size / 1048576).toFixed(0)} MB e passa do limite do GitHub (100 MB). Hospede em um Release e use o campo "url".`)
      }
      // Configs de usuário não devem ser sobrescritas a cada atualização.
      const isConfig = path.startsWith('config/') || path.startsWith('defaultconfigs/')
      files.push({ path, sha1: await sha1Of(full), size: info.size, ...(isConfig ? { overwrite: false } : {}) })
    }
  }
  files.sort((a, b) => a.path.localeCompare(b.path))
  return { manifest: { formatVersion: 1, ...meta, files }, warnings }
}
