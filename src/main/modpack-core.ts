import { createHash } from 'node:crypto'
import { isAbsolute, normalize, resolve, sep } from 'node:path'
import { MIN_SCALE, type UpscaleStep } from '@shared/fluidity'
import { GRAPHICS_PRESETS, GRAPHICS_TIERS, type GraphicsPreset, type GraphicsTier } from '@shared/graphics'
import { HORIZON_DISTANCES, HORIZON_QUALITIES, RENDER_DISTANCES, type HorizonQuality, type HorizonStep } from '@shared/horizon'
import { SHADER_LEVELS, type ShaderLevel } from '@shared/shaders'
import type {
  HorizonCost,
  MeasuredTable,
  PackClientDefaults,
  PackFile,
  PackFluidity,
  PackGraphicsTier,
  PackHorizon,
  PackKeybinds,
  PackManifest,
  PackPreset,
  PackShader,
  PackShaderLevel,
  PackShaderSource,
  PackState,
  SettingMap
} from '@shared/types'
import { t } from './i18n'

/** Funções puras do modpack: validação do manifesto, segurança de caminhos e plano de sincronização. */

export class PackError extends Error {}

export const PACK_FILE_NAME = 'mirai-pack.json'
/**
 * Versão da leitura do bloco "client". O estado da instância guarda o bloco já lido: quando o launcher passa a entender
 * algo novo, sobe este número e o pack é conferido de novo (sem baixar nada), mesmo com o manifesto igual.
 */
export const CLIENT_FORMAT = 3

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
  // Sem os níveis do pack não há opções de vídeo para acompanhar o shader.
  const shaders = presets ? parseShaders(c.shaders, inPack) : []
  const horizon = presets ? parseHorizon(c.horizon) : null
  const fluidity = presets ? parseFluidity(c.fluidity) : null
  const videoBaseline = stringMap(c.videoBaseline, /^(options:[A-Za-z][\w.]*|sodium:[a-z_]+(\.[a-z_]+)*)$/)
  const keybinds = parseKeybinds(c.keybinds)
  if (!resourcePacks.length && !graphics && !presets && !keybinds) return undefined
  return {
    resourcePacks,
    ...(graphics ? { graphics } : {}),
    ...(presets ? { presets } : {}),
    ...(shaders.length ? { shaders } : {}),
    ...(horizon ? { horizon } : {}),
    ...(fluidity ? { fluidity } : {}),
    ...(videoBaseline ? { videoBaseline } : {}),
    ...(keybinds ? { keybinds } : {})
  }
}

/** Nome de arquivo simples: "Shader v1.2 (edição).zip". */
const ZIP_NAME = /^[^\\/:*?"<>|\r\n]{1,150}\.zip$/i
const SHADER_ID = /^[a-z0-9-]{1,40}$/
const HTTPS = /^https:\/\/\S{1,400}$/

/** Catálogo da página Shaders. Shader incompleto ou inválido fica de fora, sem derrubar o pack. */
function parseShaders(raw: unknown, inPack: ReadonlySet<string>): PackShader[] {
  if (!Array.isArray(raw)) return []
  const out: PackShader[] = []
  for (const item of raw as Array<Record<string, unknown> | null>) {
    if (typeof item !== 'object' || item === null) continue
    const { id, name, author, page } = item
    if (typeof id !== 'string' || !SHADER_ID.test(id) || out.some((s) => s.id === id)) continue
    if (typeof name !== 'string' || !name || name.length > 80 || typeof author !== 'string' || author.length > 80) continue
    if (typeof page !== 'string' || !HTTPS.test(page)) continue
    const path = typeof item.file === 'string' && item.file.startsWith('shaderpacks/') ? item.file : ''
    const file = ZIP_NAME.test(path.slice(12)) ? path.slice(12) : null
    const source = parseShaderSource(item.source, file !== null && inPack.has(path))
    if (!source || (source.type !== 'page' && !file)) continue
    const levels: Partial<Record<ShaderLevel, PackShaderLevel>> = {}
    for (const level of SHADER_LEVELS) {
      const l = (item.levels as Record<string, Record<string, unknown> | undefined> | undefined)?.[level]
      if (typeof l !== 'object' || l === null) continue
      const profile = typeof l.profile === 'string' && PROFILE_REGEX.test(l.profile) ? l.profile : undefined
      const shaderOptions = stringMap(l.shaderOptions, SHADER_OPTION_REGEX)
      if (!profile && !shaderOptions) continue
      const gpuMs = typeof l.gpuMs === 'number' && l.gpuMs > 0 && l.gpuMs < 1000 ? l.gpuMs : undefined
      levels[level] = { ...(profile ? { profile } : {}), ...(shaderOptions ? { shaderOptions } : {}), ...(gpuMs ? { gpuMs } : {}) }
    }
    if (!SHADER_LEVELS.every((l) => levels[l])) continue
    const about = stringMap(item.about, /^[a-z]{2}$/)
    out.push({ id, name, author, page, file: source.type === 'page' ? null : file, source, ...(about ? { about } : {}), levels: levels as PackShader['levels'] })
  }
  return out
}

function parseShaderSource(raw: unknown, fileInPack: boolean): PackShaderSource | null {
  const s = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>
  if (s.type === 'pack') return fileInPack ? { type: 'pack' } : null
  if (s.type === 'page') return typeof s.match === 'string' && /^[\w .-]{3,60}$/.test(s.match) ? { type: 'page', match: s.match } : null
  if (s.type !== 'download' || fileInPack) return null
  if (typeof s.url !== 'string' || !HTTPS.test(s.url) || typeof s.sha1 !== 'string' || !SHA1_REGEX.test(s.sha1)) return null
  if (typeof s.size !== 'number' || !Number.isInteger(s.size) || s.size <= 0) return null
  return { type: 'download', url: s.url, sha1: s.sha1.toLowerCase(), size: s.size }
}

const JAR_NAME = /^[^\\/:*?"<>|\r\n]{1,150}\.jar$/i
const SETTING_KEY = /^[A-Za-z_]\w*(\.[A-Za-z_]\w*)*$/

/** Chaves de configuração com o tipo de cada valor; uma inválida derruba o mapa inteiro. */
function settingMap(raw: unknown): SettingMap | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const entries = Object.entries(raw as Record<string, unknown>)
  const valid = entries.every(([k, v]) => SETTING_KEY.test(k) && (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && SAFE_VALUE.test(v))))
  return valid && entries.length ? (Object.fromEntries(entries) as SettingMap) : null
}

/** Medidas por distância em chunks. */
function measuredTable(raw: unknown): MeasuredTable | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const entries = Object.entries(raw as Record<string, unknown>)
  return entries.length && entries.every(([k, v]) => /^\d{1,3}$/.test(k) && typeof v === 'number' && Math.abs(v) < 100_000) ? (Object.fromEntries(entries) as MeasuredTable) : null
}

function perQuality<T>(raw: unknown, parse: (v: unknown) => T | null): Record<HorizonQuality, T> | null {
  const out: Partial<Record<HorizonQuality, T>> = {}
  for (const q of HORIZON_QUALITIES) {
    const v = parse((raw as Record<string, unknown> | null | undefined)?.[q])
    if (v === null) return null
    out[q] = v
  }
  return out as Record<HorizonQuality, T>
}

/**
 * O mod da página Horizontes. As partes dependem umas das outras (custos, qualidades, passos): faltou uma, o bloco
 * inteiro fica de fora, e a página diz que o pack não tem o horizonte.
 */
function parseHorizon(raw: unknown): PackHorizon | null {
  if (typeof raw !== 'object' || raw === null) return null
  const h = raw as Record<string, unknown>
  const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
  const text = (v: unknown): string | null => (typeof v === 'string' && v !== '' && v.length <= 80 ? v : null)
  const positive = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null)
  const [name, version, author] = [text(h.name), text(h.version), text(h.author)]
  const [size, mapKm, minRamMb] = [positive(h.size), positive(h.mapKm), positive(h.minRamMb)]
  if (!name || !version || !author || !size || !mapKm || !minRamMb) return null
  if (typeof h.page !== 'string' || !HTTPS.test(h.page) || typeof h.url !== 'string' || !HTTPS.test(h.url)) return null
  if (typeof h.file !== 'string' || !JAR_NAME.test(h.file) || typeof h.sha1 !== 'string' || !SHA1_REGEX.test(h.sha1)) return null

  const [c, keys, cost] = [obj(h.config), obj(obj(h.config).keys), obj(h.cost)]
  const always = settingMap(c.always)
  const qualities = perQuality(c.qualities, settingMap)
  const key = (v: unknown): string | null => (typeof v === 'string' && SETTING_KEY.test(v) ? v : null)
  const [distance, overdraw, threads] = [key(keys.distance), key(keys.overdraw), key(keys.threads)]
  const configVersion = positive(c.version)
  if (typeof c.file !== 'string' || !c.file.startsWith('config/') || !isSafeRelativePath(c.file)) return null
  if (!always || !qualities || !distance || !overdraw || !threads || !configVersion) return null

  const steps = (Array.isArray(h.steps) ? h.steps : [])
    .map(obj)
    .filter((s) => HORIZON_DISTANCES.includes(s.distance as number) && HORIZON_QUALITIES.includes(s.quality as HorizonQuality) && RENDER_DISTANCES.includes(s.renderDistance as number)) as unknown as HorizonStep[]
  const overdraws = stringMap(h.overdraw, SHADER_ID)
  const costTable = (v: unknown): HorizonCost | null => {
    const renderDistance = measuredTable(obj(v).renderDistance)
    const horizon = perQuality(obj(v).horizon, (q) => {
      const tables = Object.entries(obj(q)).map(([rd, t]) => [rd, /^\d{1,2}$/.test(rd) ? measuredTable(t) : null] as const)
      return tables.length && tables.every(([, t]) => t) ? (Object.fromEntries(tables) as Record<string, MeasuredTable>) : null
    })
    return renderDistance && horizon ? { renderDistance, horizon } : null
  }
  const [plainMs, plain, shader] = [positive(cost.plainMs), costTable(cost.plain), costTable(cost.shader)]
  const [cpuMs, vramMb] = [perQuality(cost.cpuMs, measuredTable), perQuality(cost.vramMb, measuredTable)]
  const factor = Object.fromEntries(Object.entries(obj(cost.factor)).filter(([k, v]) => SHADER_ID.test(k) && positive(v) !== null)) as Record<string, number>
  const fog = Object.fromEntries(
    Object.entries(obj(h.fog)).flatMap(([id, raw]) => {
      const options = SHADER_ID.test(id) ? stringMap(raw, SHADER_OPTION_REGEX) : undefined
      return options ? [[id, options]] : []
    })
  )
  if (!steps.length || !overdraws?.outro || !plainMs || !plain || !shader || !cpuMs || !vramMb) return null
  return {
    name,
    version,
    author,
    page: h.page,
    file: h.file,
    url: h.url,
    sha1: h.sha1.toLowerCase(),
    size,
    mapKm,
    minRamMb,
    config: { file: c.file, version: configVersion, keys: { distance, overdraw, threads }, always, qualities },
    overdraw: overdraws,
    fog,
    steps: steps.map(({ distance, quality, renderDistance, loss }) => ({ distance, quality, renderDistance, ...(typeof loss === 'number' && loss >= 0 ? { loss } : {}) })),
    cost: { plainMs, plain, shader, factor, cpuMs, vramMb }
  }
}

/** Medidas do upscaler do mod do grupo. Bloco incompleto fica de fora, e o jogo segue com a imagem inteira. */
function parseFluidity(raw: unknown): PackFluidity | null {
  if (typeof raw !== 'object' || raw === null) return null
  const f = raw as Record<string, unknown>
  const steps = (Array.isArray(f.steps) ? (f.steps as Array<Partial<UpscaleStep> | null>) : []).flatMap((s): UpscaleStep[] =>
    typeof s?.scale === 'number' && Number.isInteger(s.scale) && s.scale >= MIN_SCALE && s.scale < 100 && typeof s.loss === 'number' && s.loss > 0 ? [{ scale: s.scale, loss: s.loss }] : []
  )
  const pixels = Object.fromEntries(Object.entries((f.pixels as Record<string, unknown> | null) ?? {}).filter(([k, v]) => SHADER_ID.test(k) && typeof v === 'number' && v >= 0 && v <= 1)) as Record<string, number>
  if (!steps.length || typeof f.passMs !== 'number' || !(f.passMs >= 0 && f.passMs < 100) || pixels.outro === undefined) return null
  return { steps: steps.sort((a, b) => b.scale - a.scale), passMs: f.passMs, pixels }
}

const SHADER_OPTION_REGEX = /^[A-Za-z0-9_]+$/
/** Linha do options.txt (sem as teclas, que têm bloco próprio). */
const OPTION_REGEX = /^(?!key_)[A-Za-z][\w.]*$/
const JSON_PATH_REGEX = /^[a-z_]+(\.[a-z_]+)*$/
/** Valor sem quebra de linha (vai para uma linha de arquivo). */
const SAFE_VALUE = /^[^\r\n]{0,400}$/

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
