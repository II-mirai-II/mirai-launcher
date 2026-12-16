import { createHash } from 'node:crypto'
import { isAbsolute, normalize, resolve, sep } from 'node:path'
import { GRAPHICS_PRESETS, GRAPHICS_TIERS, type GraphicsPreset, type GraphicsTier } from '@shared/graphics'
import type { PackClientDefaults, PackFile, PackGraphicsTier, PackKeybinds, PackManifest, PackPreset, PackState } from '@shared/types'
import { t } from './i18n'

/** Funções puras do modpack: validação do manifesto, segurança de caminhos e plano de sincronização. */

export class PackError extends Error {}

export const PACK_FILE_NAME = 'mirai-pack.json'

/** Caminho relativo seguro: sem absoluto, sem "..", sem unidade (C:), sem barra invertida. */
export function isSafeRelativePath(path: string): boolean {
  if (!path || path.includes('\\') || path.includes('\0')) return false
  if (isAbsolute(path) || /^[A-Za-z]:/.test(path)) return false
  const segments = path.split('/')
  if (segments.some((s) => s === '' || s === '.' || s === '..')) return false
  return normalize(path).split(sep).every((s) => s !== '..')
}

/** Resolve `rel` dentro de `base`, garantindo que o resultado não escape. */
export function resolveInside(base: string, rel: string): string {
  if (!isSafeRelativePath(rel)) throw new PackError(t('err.packUnsafePath', { path: rel }))
  const root = resolve(base)
  const full = resolve(root, rel)
  if (!full.startsWith(root + sep)) throw new PackError(t('err.packOutside', { path: rel }))
  return full
}

const SHA1_REGEX = /^[a-f0-9]{40}$/i

function str(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') throw new PackError(t('err.packField', { field }))
  return value.trim()
}

function parseFile(raw: unknown, index: number): PackFile {
  if (typeof raw !== 'object' || raw === null) throw new PackError(t('err.packFileEntry', { index }))
  const f = raw as Record<string, unknown>
  const path = str(f.path, `files[${index}].path`)
  if (!isSafeRelativePath(path)) throw new PackError(t('err.packUnsafePath', { path }))
  const sha1 = str(f.sha1, `files[${index}].sha1`)
  if (!SHA1_REGEX.test(sha1)) throw new PackError(t('err.packSha1', { path }))
  if (typeof f.size !== 'number' || !Number.isInteger(f.size) || f.size < 0) {
    throw new PackError(t('err.packSize', { path }))
  }
  const file: PackFile = { path, sha1: sha1.toLowerCase(), size: f.size }
  if (f.url !== undefined) {
    const url = str(f.url, `files[${index}].url`)
    if (!/^https:\/\//i.test(url)) throw new PackError(`A URL de "${path}" precisa ser https.`)
    file.url = url
  }
  if (f.overwrite !== undefined) file.overwrite = f.overwrite !== false
  return file
}

export function validatePackManifest(raw: unknown): PackManifest {
  if (typeof raw !== 'object' || raw === null) throw new PackError(t('err.packNotObject'))
  const m = raw as Record<string, unknown>
  if (m.formatVersion !== 1) throw new PackError(t('err.packFormat'))
  if (!Array.isArray(m.files)) throw new PackError(t('err.packFiles'))

  const files = m.files.map(parseFile)
  const seen = new Set<string>()
  for (const f of files) {
    const key = f.path.toLowerCase() // o Windows não diferencia maiúsculas
    if (seen.has(key)) throw new PackError(t('err.packDuplicate', { path: f.path }))
    seen.add(key)
  }

  const client = parseClient(m.client, files)
  return {
    formatVersion: 1,
    name: str(m.name, 'name'),
    version: str(m.version, 'version'),
    minecraft: str(m.minecraft, 'minecraft'),
    neoforge: str(m.neoforge, 'neoforge'),
    files,
    ...(client ? { client } : {})
  }
}

const PROFILE_REGEX = /^[\w.-]{1,64}$/

/**
 * Bloco "client" (texture packs ligados e gráficos por faixa de PC). É opcional e só aponta para
 * arquivos do próprio manifesto: qualquer coisa fora disso é descartada sem derrubar o pack.
 */
function parseClient(raw: unknown, files: PackFile[]): PackClientDefaults | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined
  const c = raw as Record<string, unknown>
  const inPack = new Set(files.map((f) => f.path))
  const fileIn = (v: unknown, folder: string): string | null =>
    typeof v === 'string' && v.startsWith(`${folder}/`) && !v.slice(folder.length + 1).includes('/') && inPack.has(v) ? v : null

  const resourcePacks = Array.isArray(c.resourcePacks) ? c.resourcePacks.map((p) => fileIn(p, 'resourcepacks')).filter((p): p is string => p !== null) : []
  let graphics: Record<GraphicsTier, PackGraphicsTier> | undefined
  if (typeof c.graphics === 'object' && c.graphics !== null) {
    const g = c.graphics as Record<string, unknown>
    const out: Partial<Record<GraphicsTier, PackGraphicsTier>> = {}
    for (const tier of GRAPHICS_TIERS) {
      const t = g[tier] as Record<string, unknown> | undefined
      const shader = fileIn(t?.shader, 'shaderpacks')
      if (!t || !shader || typeof t.profile !== 'string' || !PROFILE_REGEX.test(t.profile)) continue
      const rd = typeof t.renderDistance === 'number' && Number.isInteger(t.renderDistance) && t.renderDistance >= 2 && t.renderDistance <= 32 ? t.renderDistance : undefined
      out[tier] = { shader, profile: t.profile, ...(t.enabled === false ? { enabled: false } : {}), ...(rd ? { renderDistance: rd } : {}) }
    }
    // Faixa faltando deixaria um PC sem decisão: só vale com as quatro.
    if (GRAPHICS_TIERS.every((t) => out[t])) graphics = out as Record<GraphicsTier, PackGraphicsTier>
  }
  let presets: Record<GraphicsPreset, PackPreset> | undefined
  if (typeof c.presets === 'object' && c.presets !== null) {
    const g = c.presets as Record<string, unknown>
    const out: Partial<Record<GraphicsPreset, PackPreset>> = {}
    for (const preset of GRAPHICS_PRESETS) {
      const t = g[preset] as Record<string, unknown> | undefined
      const shader = fileIn(t?.shader, 'shaderpacks')
      if (!t || !shader || typeof t.profile !== 'string' || !PROFILE_REGEX.test(t.profile)) continue
      const shaderOptions = stringMap(t.shaderOptions, SHADER_OPTION_REGEX)
      const options = stringMap(t.options, OPTION_REGEX)
      const sodium = stringMap(t.sodium, JSON_PATH_REGEX)
      out[preset] = {
        shader,
        profile: t.profile,
        ...(t.enabled === false ? { enabled: false } : {}),
        ...(shaderOptions ? { shaderOptions } : {}),
        ...(options ? { options } : {}),
        ...(sodium ? { sodium } : {})
      }
    }
    // Nível faltando deixaria um PC sem decisão: só vale com os seis.
    if (GRAPHICS_PRESETS.every((p) => out[p])) presets = out as Record<GraphicsPreset, PackPreset>
  }
  const videoBaseline = stringMap(c.videoBaseline, /^(options:[A-Za-z][\w.]*|sodium:[a-z_]+(\.[a-z_]+)*)$/)
  const keybinds = parseKeybinds(c.keybinds)
  if (!resourcePacks.length && !graphics && !presets && !keybinds) return undefined
  return {
    resourcePacks,
    ...(graphics ? { graphics } : {}),
    ...(presets ? { presets } : {}),
    ...(videoBaseline ? { videoBaseline } : {}),
    ...(keybinds ? { keybinds } : {})
  }
}

const SHADER_OPTION_REGEX = /^[A-Za-z0-9_]+$/
/** Linha do options.txt (sem as teclas, que têm bloco próprio). */
const OPTION_REGEX = /^(?!key_)[A-Za-z][\w.]*$/
const JSON_PATH_REGEX = /^[a-z_]+(\.[a-z_]+)*$/
/** Valor sem quebra de linha (vai para uma linha de arquivo). */
const SAFE_VALUE = /^[^\r\n]{0,200}$/

/** Objeto chave -> texto: só as entradas válidas; nenhuma = undefined. Números e booleanos viram texto. */
function stringMap(raw: unknown, keyRegex: RegExp): Record<string, string> | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!keyRegex.test(k)) continue
    if (typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean') continue
    const text = String(v)
    if (SAFE_VALUE.test(text)) out[k] = text
  }
  return Object.keys(out).length ? out : undefined
}

/** Tecla do options.txt: "key.keyboard.b", "key.mouse.left", "key.keyboard.b:SHIFT". */
const KEY_VALUE_REGEX = /^key\.(keyboard|mouse)\.[a-z0-9._]+(:(SHIFT|CONTROL|ALT|NONE))?$/
/** Nome da ação (o que vem depois de "key_"): ids de mod podem ter espaço ("Toggle Suit Flight"). */
const KEY_NAME_REGEX = /^[^\r\n:]{1,120}$/

function parseKeybinds(raw: unknown): PackKeybinds | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined
  const k = raw as Record<string, unknown>
  if (typeof k.revision !== 'number' || !Number.isInteger(k.revision) || k.revision < 1) return undefined
  const keys = stringMap(k.keys, KEY_NAME_REGEX)
  if (!keys) return undefined
  const valid = (m: Record<string, string> | undefined): Record<string, string> | undefined => {
    if (!m) return undefined
    const out = Object.fromEntries(Object.entries(m).filter(([, v]) => KEY_VALUE_REGEX.test(v)))
    return Object.keys(out).length ? out : undefined
  }
  const prefixes = (v: unknown): string[] | undefined => {
    const list = Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && KEY_NAME_REGEX.test(x)) : []
    return list.length ? list : undefined
  }
  const validKeys = valid(keys)
  if (!validKeys) return undefined
  const baseline = valid(stringMap(k.baseline, KEY_NAME_REGEX))
  const guiOnly = prefixes(k.guiOnly)
  const vehicleOnly = prefixes(k.vehicleOnly)
  const shared = prefixes(k.shared)
  return {
    revision: k.revision,
    keys: validKeys,
    ...(baseline ? { baseline } : {}),
    ...(guiOnly ? { guiOnly } : {}),
    ...(vehicleOnly ? { vehicleOnly } : {}),
    ...(shared ? { shared } : {})
  }
}

const COMMIT_SHA_REGEX = /^[0-9a-f]{40}$/i

export function isCommitSha(ref: string): boolean {
  return COMMIT_SHA_REGEX.test(ref)
}

/**
 * Resolve branch/tag para o SHA do commit atual pela API do GitHub. O raw.githubusercontent.com
 * guarda cada URL de branch em cache por até 5 minutos: logo após um push, manifesto e arquivos
 * podem vir de commits diferentes. Com o SHA, a sincronização inteira lê um único commit.
 * Devolve null se não for possível (sem internet, limite da API etc.): quem chama usa a branch mesmo.
 */
export async function resolveCommitSha(
  apiBase: string,
  repo: string,
  ref: string,
  headers: Record<string, string>,
  fetchImpl: typeof fetch = fetch
): Promise<string | null> {
  if (isCommitSha(ref)) return ref.toLowerCase()
  try {
    const res = await fetchImpl(`${apiBase}/repos/${repo}/commits/${encodeURIComponent(ref)}`, {
      headers: { Accept: 'application/vnd.github.sha', ...headers },
      signal: AbortSignal.timeout(10_000)
    })
    if (!res.ok) return null
    const sha = (await res.text()).trim()
    return isCommitSha(sha) ? sha.toLowerCase() : null
  } catch {
    return null
  }
}

export function sha1Hex(text: string | Buffer): string {
  return createHash('sha1').update(text).digest('hex')
}

/** Estado do arquivo local usado pelo planejamento (sha1 só é calculado quando o tamanho confere). */
export interface LocalFile {
  exists: boolean
  size?: number
  sha1?: string
}

export interface SyncPlan {
  download: PackFile[]
  /** Arquivos instalados antes pelo launcher que saíram do manifesto e estão intactos. */
  remove: string[]
  /** Já atualizados ou protegidos (overwrite:false / editados pelo usuário). */
  kept: string[]
}

/**
 * Decide o que baixar, remover e manter.
 *  - Só remove o que o launcher instalou e que continua idêntico ao instalado (edição do usuário é preservada).
 *  - Arquivos que o dev colocou à mão e não estão no manifesto nunca são tocados.
 */
export function planSync(manifest: PackManifest, state: PackState | null, local: Map<string, LocalFile>): SyncPlan {
  const plan: SyncPlan = { download: [], remove: [], kept: [] }
  // O Windows não diferencia maiúsculas: se o manifesto só trocou "A.jar" por "a.jar", é o mesmo
  // arquivo no disco, e apagar o caminho antigo apagaria o novo.
  const inManifest = new Set(manifest.files.map((f) => f.path.toLowerCase()))

  for (const file of manifest.files) {
    const current = local.get(file.path)
    if (!current?.exists) {
      plan.download.push(file)
    } else if (file.overwrite === false) {
      plan.kept.push(file.path)
    } else if (current.sha1 === file.sha1) {
      plan.kept.push(file.path)
    } else {
      plan.download.push(file)
    }
  }

  for (const [path, installedSha1] of Object.entries(state?.files ?? {})) {
    if (inManifest.has(path.toLowerCase())) continue
    const current = local.get(path)
    if (current?.exists && current.sha1 === installedSha1) plan.remove.push(path)
    else if (current?.exists) plan.kept.push(path)
  }
  return plan
}
