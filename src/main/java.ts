import { execFile } from 'node:child_process'
import { access, mkdir, readdir, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { JavaRuntimeInfo } from '@shared/types'
import { downloadFile, fetchJson } from './download'
import type { ProgressFn } from './events'
import { majorOf, parseJavaVersion, pickJava, type JavaChoice } from './java-pick'
import { paths } from './paths'
import { extractZip } from './unzip'

interface AdoptiumAsset {
  release_name: string
  binary: { package: { link: string; checksum: string; size: number; name: string } }
}

const javaExe = (major: number): string => join(paths.javaDir(major), 'bin', 'java.exe')

async function exists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

export function readJavaVersion(exe: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(exe, ['-version'], { timeout: 15_000, windowsHide: true }, (err, stdout, stderr) => {
      const version = parseJavaVersion(`${stderr}\n${stdout}`)
      if (version) resolve(version)
      else reject(err ?? new Error('Não foi possível ler a versão do Java.'))
    })
  })
}

export async function describeJava(exe: string): Promise<JavaRuntimeInfo | null> {
  try {
    const version = await readJavaVersion(exe)
    return { major: majorOf(version), path: exe, version }
  } catch {
    return null
  }
}

export async function listJavaRuntimes(): Promise<JavaRuntimeInfo[]> {
  let entries: string[]
  try {
    entries = await readdir(paths.runtime())
  } catch {
    return []
  }
  const found: JavaRuntimeInfo[] = []
  for (const name of entries) {
    const match = /^java-(\d+)$/.exec(name)
    if (!match) continue
    const exe = javaExe(Number(match[1]))
    if (!(await exists(exe))) continue
    const info = await describeJava(exe)
    if (info) found.push(info)
  }
  return found.sort((a, b) => a.major - b.major)
}

/** Baixa e instala o JRE Temurin do major pedido em runtime/java-<major>. */
export async function installJava(major: number, progress: ProgressFn): Promise<JavaRuntimeInfo> {
  progress('metadata', `Consultando Adoptium (Temurin ${major})...`)
  const url = `https://api.adoptium.net/v3/assets/latest/${major}/hotspot?architecture=x64&image_type=jre&os=windows&vendor=eclipse`
  const assets = await fetchJson<AdoptiumAsset[]>(url)
  const pkg = assets[0]?.binary?.package
  if (!pkg?.link || !pkg.checksum) {
    throw new Error(`O Adoptium não oferece Temurin ${major} para Windows x64.`)
  }

  await mkdir(paths.cache(), { recursive: true })
  const zipPath = join(paths.cache(), pkg.name)
  await downloadFile(pkg.link, zipPath, {
    sha256: pkg.checksum,
    size: pkg.size,
    onProgress: (received, total) => progress('download', `Baixando Java ${major}...`, received, total)
  })

  const target = paths.javaDir(major)
  const staging = `${target}.tmp`
  await rm(staging, { recursive: true, force: true })
  progress('extract', 'Extraindo Java...')
  await extractZip(zipPath, staging, (done, total) => progress('extract', 'Extraindo Java...', done, total))

  // O zip traz uma única pasta raiz (ex.: jdk-25.0.4+1-jre): ela vira o diretório final.
  const roots = await readdir(staging)
  if (roots.length !== 1) throw new Error('Estrutura inesperada no zip do Java.')
  await rm(target, { recursive: true, force: true })
  await mkdir(paths.runtime(), { recursive: true })
  await rename(join(staging, roots[0]), target)
  await rm(staging, { recursive: true, force: true })
  await rm(zipPath, { force: true })

  progress('verify', 'Verificando instalação...')
  const info = await describeJava(javaExe(major))
  if (!info) throw new Error('O Java foi extraído, mas não executou. Verifique antivírus ou espaço em disco.')
  return info
}

/**
 * Garante um Java utilizável para a versão exigida, instalando o exato se não houver nenhum compatível.
 * `manualPath` (Java definido na instância) tem prioridade.
 */
export async function ensureJava(requiredMajor: number, progress: ProgressFn, manualPath?: string): Promise<JavaChoice> {
  if (manualPath) {
    const info = await describeJava(manualPath)
    if (!info) throw new Error(`O Java configurado na instância não pôde ser executado: ${manualPath}`)
    return { runtime: info }
  }
  const choice = pickJava(requiredMajor, await listJavaRuntimes())
  if (choice) return choice
  progress('java', `Java ${requiredMajor} é necessário e não está instalado. Instalando...`)
  return { runtime: await installJava(requiredMajor, progress) }
}
