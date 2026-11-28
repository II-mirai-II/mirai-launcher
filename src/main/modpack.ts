import { safeStorage } from 'electron'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { GenerateManifestRequest } from '@shared/ipc'
import { PRESET } from '@shared/preset'
import type { PackCheckResult, PackFile, PackManifest, PackState, PackSyncResult } from '@shared/types'
import { getConfig, readJsonFile, updateConfig, writeJsonAtomic } from './config'
import { downloadFile, fetchText } from './download'
import { runTask } from './events'
import { createInstance, findInstance, isInstalled, saveInstance, slugify } from './instances'
import { PACK_FILE_NAME, PackError, sha1Hex, validatePackManifest } from './modpack-core'
import { generateManifest, syncPackFiles } from './modpack-sync'
import { paths } from './paths'
import { renameServerInFile } from './servers-dat'
import { installInstance } from './versions'

const STATE_FILE = '.mirai-pack-state.json'
const GITHUB_HOSTS = new Set(['raw.githubusercontent.com', 'api.github.com'])

// ---------- Token do GitHub (repositórios privados) ----------

interface Secrets {
  githubToken?: string
}

async function readSecrets(): Promise<Secrets> {
  return (await readJsonFile<Secrets>(paths.secrets())) ?? {}
}

async function getToken(): Promise<string | null> {
  const stored = (await readSecrets()).githubToken
  if (!stored || !safeStorage.isEncryptionAvailable()) return null
  try {
    return safeStorage.decryptString(Buffer.from(stored, 'base64'))
  } catch {
    return null
  }
}

/** Salva (criptografado pelo Windows/DPAPI) ou remove o token. Sem `token`, só informa se existe. */
export async function setGithubToken(token?: string): Promise<{ hasToken: boolean }> {
  if (token !== undefined) {
    const trimmed = token.trim()
    if (trimmed && !safeStorage.isEncryptionAvailable()) {
      throw new Error('A criptografia do sistema não está disponível; o token não pode ser salvo com segurança.')
    }
    const secrets = await readSecrets()
    if (trimmed) secrets.githubToken = safeStorage.encryptString(trimmed).toString('base64')
    else delete secrets.githubToken
    await writeJsonAtomic(paths.secrets(), secrets)
  }
  return { hasToken: Boolean((await readSecrets()).githubToken) }
}

/** O token só é enviado para hosts do GitHub, nunca para URLs arbitrárias do manifesto. */
async function headersFor(url: string): Promise<Record<string, string>> {
  try {
    if (!GITHUB_HOSTS.has(new URL(url).hostname)) return {}
  } catch {
    return {}
  }
  const token = await getToken()
  return token ? { Authorization: `token ${token}` } : {}
}

// ---------- Manifesto remoto ----------

/** Base dos arquivos do repositório. MIRAI_RAW_BASE_URL existe só para testes automatizados (servidor local). */
const RAW_BASE_URL = process.env.MIRAI_RAW_BASE_URL ?? 'https://raw.githubusercontent.com'

function repoRaw(repo: string, ref: string, path: string): string {
  const encoded = path.split('/').map(encodeURIComponent).join('/')
  return `${RAW_BASE_URL}/${repo}/${ref}/${encoded}`
}

function packInstanceId(repo: string): string {
  return `pack-${slugify(repo.replace('/', '-'))}`
}

async function fetchRemoteManifest(): Promise<{ manifest: PackManifest; sha1: string; repo: string; ref: string }> {
  const { repo, ref } = getConfig().modpack
  if (!repo) throw new PackError('Informe o repositório do modpack (dono/repositorio) na aba Modpack.')
  const url = repoRaw(repo, ref, PACK_FILE_NAME)
  let text: string
  try {
    text = await fetchText(url, { headers: await headersFor(url) })
  } catch {
    throw new PackError(`Não foi possível ler ${PACK_FILE_NAME} em ${repo}@${ref}. Confira o repositório, a branch e, se for privado, o token.`)
  }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new PackError(`${PACK_FILE_NAME} não é um JSON válido.`)
  }
  return { manifest: validatePackManifest(raw), sha1: sha1Hex(text), repo, ref }
}

async function readState(instanceDir: string): Promise<PackState | null> {
  return readJsonFile<PackState>(join(instanceDir, STATE_FILE))
}

// ---------- API usada pelo IPC ----------

export async function checkPack(): Promise<PackCheckResult> {
  const remote = await fetchRemoteManifest()
  const id = packInstanceId(remote.repo)
  const inst = await findInstance(id)
  const state = inst ? await readState(paths.instanceDir(id)) : null
  const upToDate =
    state !== null &&
    state.repo === remote.repo &&
    state.ref === remote.ref &&
    state.manifestSha1 === remote.sha1 &&
    inst !== null &&
    (await isInstalled(inst))
  return {
    remote: {
      name: remote.manifest.name,
      version: remote.manifest.version,
      minecraft: remote.manifest.minecraft,
      neoforge: remote.manifest.neoforge,
      fileCount: remote.manifest.files.length
    },
    installedVersion: state?.version ?? null,
    updateAvailable: !upToDate,
    instanceId: inst ? id : null
  }
}

export async function syncPack(): Promise<PackSyncResult> {
  return runTask('modpack', async (progress) => {
    progress('manifest', 'Lendo o manifesto do modpack...')
    const { manifest, sha1, repo, ref } = await fetchRemoteManifest()
    const id = packInstanceId(repo)

    let inst = await findInstance(id)
    if (!inst) {
      inst = await createInstance({ id, name: manifest.name, minecraft: manifest.minecraft, neoforge: manifest.neoforge, origin: 'modpack' })
    } else if (inst.minecraft !== manifest.minecraft || inst.neoforge !== manifest.neoforge) {
      inst = { ...inst, name: manifest.name, minecraft: manifest.minecraft, neoforge: manifest.neoforge, versionId: undefined }
      await saveInstance(inst)
    } else if (inst.name !== manifest.name) {
      // Só o nome mudou: não precisa reinstalar a versão.
      inst = { ...inst, name: manifest.name }
      await saveInstance(inst)
    }

    if (!(await isInstalled(inst))) {
      inst = await installInstance(inst, progress)
    }

    const instanceDir = paths.instanceDir(id)
    const previous = await readState(instanceDir)
    progress('files', 'Comparando arquivos...')
    const outcome = await syncPackFiles({
      manifest,
      instanceDir,
      previous,
      onProgress: (done, total, file) => progress('files', `Baixando ${file}`, done, total),
      download: async (file: PackFile, dest) => {
        const url = file.url ?? repoRaw(repo, ref, file.path)
        await downloadFile(url, dest, { sha1: file.sha1, size: file.size, headers: await headersFor(url) })
      }
    })

    const state: PackState = {
      repo,
      ref,
      name: manifest.name,
      version: manifest.version,
      manifestSha1: sha1,
      files: outcome.managed,
      syncedAt: Date.now()
    }
    await writeJsonAtomic(join(instanceDir, STATE_FILE), state)
    // O servers.dat não é sobrescrito (é do jogador); se o servidor do grupo mudou de nome, renomeia a entrada dele.
    if (PRESET && PRESET.modpack.repo.toLowerCase() === repo.toLowerCase()) {
      await renameServerInFile(join(instanceDir, 'servers.dat'), PRESET.serverAddress, PRESET.name)
    }
    await updateConfig({ activeInstanceId: id })

    return { instanceId: id, downloaded: outcome.downloaded, removed: outcome.removed, kept: outcome.kept, version: manifest.version }
  })
}

export async function readLocalManifest(dir: string): Promise<PackManifest | null> {
  try {
    return validatePackManifest(JSON.parse(await readFile(join(dir, PACK_FILE_NAME), 'utf8')))
  } catch {
    return null
  }
}

export async function generatePack(req: GenerateManifestRequest): Promise<{ path: string; fileCount: number; warnings: string[] }> {
  const folders = req.folders.length > 0 || (req.files?.length ?? 0) > 0 ? req.folders : ['mods', 'config']
  const { manifest, warnings } = await generateManifest(
    req.dir,
    { name: req.name.trim(), version: req.version.trim(), minecraft: req.minecraft.trim(), neoforge: req.neoforge.trim() },
    folders,
    req.files ?? []
  )
  // Passa pelo mesmo validador usado na leitura: garante que o que geramos será aceito.
  validatePackManifest(manifest)
  const path = join(req.dir, PACK_FILE_NAME)
  await writeFile(path, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
  return { path, fileCount: manifest.files.length, warnings }
}
