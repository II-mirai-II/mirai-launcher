import { safeStorage } from 'electron'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { GenerateManifestRequest } from '@shared/ipc'
import { isPresetModpack, PRESET } from '@shared/preset'
import type { PackCheckResult, PackFile, PackManifest, PackState, PackSyncResult } from '@shared/types'
import { getConfig, readJsonFile, updateConfig, writeJsonAtomic } from './config'
import { downloadFile, fetchText, USER_AGENT } from './download'
import { runTask } from './events'
import { createInstance, findInstance, isInstalled, saveInstance, slugify } from './instances'
import { CLIENT_FORMAT, PACK_FILE_NAME, PackError, resolveCommitSha, sha1Hex, validatePackManifest } from './modpack-core'
import { generateManifest, syncPackFiles } from './modpack-sync'
import { paths } from './paths'
import { renameServerInFile } from './servers-dat'
import { installInstance } from './versions'
import { ulog } from './update-log'
import { t } from './i18n'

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
      throw new Error(t('err.noEncryption'))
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
/** API do GitHub. Com MIRAI_RAW_BASE_URL (testes) e sem esta variável, a resolução de commit é pulada. */
const API_BASE_URL = process.env.MIRAI_GITHUB_API_URL ?? (process.env.MIRAI_RAW_BASE_URL ? null : 'https://api.github.com')

function repoRaw(repo: string, ref: string, path: string): string {
  const encoded = path.split('/').map(encodeURIComponent).join('/')
  return `${RAW_BASE_URL}/${repo}/${ref}/${encoded}`
}

function packInstanceId(repo: string): string {
  return `pack-${slugify(repo.replace('/', '-'))}`
}

interface RemoteManifest {
  manifest: PackManifest
  sha1: string
  repo: string
  /** Branch/tag configurada (é o que fica registrado no estado). */
  ref: string
  /** De onde os arquivos são lidos: o SHA do commit, ou a própria branch se a API não respondeu. */
  pin: string
}

async function fetchRemoteManifest(): Promise<RemoteManifest> {
  const { repo, ref } = getConfig().modpack
  if (!repo) throw new PackError(t('err.noRepo'))
  const started = Date.now()
  const api = API_BASE_URL
  const sha = api ? await resolveCommitSha(api, repo, ref, { 'User-Agent': USER_AGENT, ...(await headersFor(`${api}/`)) }) : null
  // Sem o SHA (API fora ou limite de 60 consultas por hora por IP), lê pela branch: o CDN pode estar até ~5 min atrás.
  if (api && !sha) ulog('warn', `modpack: a API do GitHub não deu o commit de ${repo}@${ref} (${Date.now() - started} ms); lendo pela branch`)
  const pin = sha ?? ref
  const url = repoRaw(repo, pin, PACK_FILE_NAME)
  let text: string
  try {
    text = await fetchText(url, { headers: await headersFor(url) })
  } catch (err) {
    ulog('warn', `modpack: não deu para ler ${PACK_FILE_NAME} de ${repo}@${pin} (${Date.now() - started} ms):`, err)
    throw new PackError(t('err.packRead', { file: PACK_FILE_NAME, repo, ref }))
  }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new PackError(t('err.packJson', { file: PACK_FILE_NAME }))
  }
  return { manifest: validatePackManifest(raw), sha1: sha1Hex(text), repo, ref, pin }
}

async function readState(instanceDir: string): Promise<PackState | null> {
  return readJsonFile<PackState>(join(instanceDir, STATE_FILE))
}

/** Estado da última sincronização de uma instância de modpack (null = não é de modpack). */
export const readPackState = readState

// ---------- API usada pelo IPC ----------

export async function checkPack(): Promise<PackCheckResult> {
  const started = Date.now()
  const remote = await fetchRemoteManifest()
  const id = packInstanceId(remote.repo)
  const inst = await findInstance(id)
  const state = inst ? await readState(paths.instanceDir(id)) : null
  const upToDate =
    state !== null &&
    state.repo === remote.repo &&
    state.ref === remote.ref &&
    state.manifestSha1 === remote.sha1 &&
    (state.clientFormat ?? 1) === CLIENT_FORMAT &&
    inst !== null &&
    (await isInstalled(inst))
  ulog('info', `modpack: ${remote.manifest.name} ${remote.manifest.version} no GitHub, instalado ${state?.version ?? 'nenhum'}${upToDate ? '' : ' (atualizar)'} (${Date.now() - started} ms)`)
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
    progress('manifest', t('progress.packManifest'))
    const { manifest, sha1, repo, ref, pin } = await fetchRemoteManifest()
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
    progress('files', t('progress.packCompare'))
    const outcome = await syncPackFiles({
      manifest,
      instanceDir,
      previous,
      onProgress: (done, total, file) => progress('files', t('progress.packDownload', { file }), done, total),
      download: async (file: PackFile, dest) => {
        const url = file.url ?? repoRaw(repo, pin, file.path)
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
      syncedAt: Date.now(),
      clientFormat: CLIENT_FORMAT,
      ...(manifest.client ? { client: manifest.client } : {})
    }
    await writeJsonAtomic(join(instanceDir, STATE_FILE), state)
    // O servers.dat não é sobrescrito (é do jogador); se o servidor do grupo mudou de nome, renomeia a entrada dele.
    if (PRESET?.serverAddress && isPresetModpack(PRESET, repo)) {
      await renameServerInFile(join(instanceDir, 'servers.dat'), PRESET.serverAddress, manifest.name)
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
