import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { DEFAULT_FLUIDITY, normalizeFluidity } from '@shared/fluidity'
import { isGraphicsChoice, normalizeGraphicsChoice } from '@shared/graphics'
import { DEFAULT_HORIZON, normalizeHorizon } from '@shared/horizon'
import { DEFAULT_HUD, normalizeHud } from '@shared/hud'
import { DEFAULT_LANGUAGE, isLanguage, setActiveLanguage, type Language } from '@shared/i18n'
import { isValidNickname } from '@shared/nickname'
import { applyPreset, PRESET } from '@shared/preset'
import { DEFAULT_SHADER, isShaderId } from '@shared/shaders'
import { DEFAULT_SESSION_PORT, type AppConfig, type ConfigPatch } from '@shared/types'
import { t } from './i18n'
import { paths } from './paths'

export const DEFAULT_JAVA_MAJOR = 25

function defaultConfig(): AppConfig {
  return {
    clientId: randomUUID(),
    nickname: `Dev${Math.floor(1000 + Math.random() * 9000)}`,
    skinModel: 'classic',
    activeInstanceId: null,
    memoryAuto: true,
    memoryMb: 4096,
    showBetas: false,
    javaMajor: DEFAULT_JAVA_MAJOR,
    modpack: { repo: '', ref: 'main' },
    session: {
      mode: 'solo',
      hostName: 'Sessão de teste',
      hostPort: DEFAULT_SESSION_PORT,
      hostPassword: '',
      joinAddress: '',
      joinPassword: ''
    },
    onboarded: false,
    joinOnPlay: true,
    trayWhilePlaying: true,
    miraiCape: true,
    discordPresence: true,
    uiVolume: 0.3,
    graphicsTier: 'auto',
    shader: DEFAULT_SHADER,
    hud: DEFAULT_HUD,
    fluidity: DEFAULT_FLUIDITY,
    horizon: DEFAULT_HORIZON,
    displayNoticesSeen: [],
    language: DEFAULT_LANGUAGE
  }
}

let cached: AppConfig | null = null

/** Grava JSON de forma atômica (arquivo temporário + rename). */
export async function writeJsonAtomic(file: string, data: unknown): Promise<void> {
  await mkdir(dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  await writeFile(tmp, JSON.stringify(data, null, 2), 'utf8')
  await rename(tmp, file)
}

export async function readJsonFile<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as T
  } catch {
    return null
  }
}

/**
 * Lê o config.json. Ausente -> null. Ilegível (JSON quebrado, por exemplo editado à mão) -> o arquivo
 * é guardado ao lado como config.corrompido-<data>.json antes de voltar aos padrões, em vez de ser
 * sobrescrito sem deixar rastro.
 */
async function readStoredConfig(file: string): Promise<Partial<AppConfig> | null> {
  let text: string
  try {
    text = await readFile(file, 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw err
  }
  try {
    const parsed: unknown = JSON.parse(text.replace(/^\uFEFF/, ''))
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) return parsed as Partial<AppConfig>
  } catch {
    // tratado abaixo
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const backup = join(dirname(file), `config.corrompido-${stamp}.json`)
  await rename(file, backup).catch(() => undefined)
  console.error(`config.json ilegível; guardado em ${backup} e recriado com os padrões.`)
  return null
}

export async function loadConfig(): Promise<AppConfig> {
  if (cached) return cached
  const defaults = defaultConfig()
  const stored = await readStoredConfig(paths.config())
  cached = applyPreset(
    {
      ...defaults,
      ...stored,
      modpack: { ...defaults.modpack, ...stored?.modpack },
      session: { ...defaults.session, ...stored?.session }
    },
    PRESET,
    !stored
  )
  if (!isLanguage(cached.language)) cached.language = DEFAULT_LANGUAGE
  if (!Array.isArray(cached.displayNoticesSeen)) cached.displayNoticesSeen = []
  // Launchers até a 2.3 gravavam a faixa (forte, fraco...): vira o nível equivalente.
  cached.graphicsTier = normalizeGraphicsChoice(cached.graphicsTier)
  if (!isShaderId(cached.shader)) cached.shader = DEFAULT_SHADER
  cached.hud = normalizeHud(cached.hud)
  cached.fluidity = normalizeFluidity(cached.fluidity)
  cached.horizon = normalizeHorizon(cached.horizon)
  setActiveLanguage(cached.language)
  if (!stored) await writeJsonAtomic(paths.config(), cached)
  return cached
}

/** Idioma atual; antes de a config carregar, o padrão. */
export function currentLanguage(): Language {
  return cached?.language ?? DEFAULT_LANGUAGE
}

export function getConfig(): AppConfig {
  if (!cached) throw new Error(t('err.configNotLoaded'))
  return cached
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' ? Math.round(value) : NaN
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
}

const REPO_REGEX = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/
const REF_REGEX = /^[A-Za-z0-9_./-]+$/

/** Aplica um patch validando cada campo; valores inválidos são ignorados (ou rejeitados com mensagem). */
export async function updateConfig(patch: ConfigPatch): Promise<AppConfig> {
  const current = await loadConfig()
  const next: AppConfig = { ...current, modpack: { ...current.modpack }, session: { ...current.session } }

  if (patch.nickname !== undefined) {
    if (!isValidNickname(patch.nickname)) throw new Error(t('err.nickname'))
    next.nickname = patch.nickname
  }
  if (patch.skinModel === 'classic' || patch.skinModel === 'slim') next.skinModel = patch.skinModel
  if (patch.activeInstanceId !== undefined) next.activeInstanceId = patch.activeInstanceId
  if (patch.memoryMb !== undefined) next.memoryMb = clampInt(patch.memoryMb, 1024, 32768, current.memoryMb)
  if (patch.memoryAuto !== undefined) next.memoryAuto = Boolean(patch.memoryAuto)
  if (patch.showBetas !== undefined) next.showBetas = Boolean(patch.showBetas)
  if (patch.javaMajor !== undefined) next.javaMajor = clampInt(patch.javaMajor, 8, 99, current.javaMajor)
  if (patch.onboarded !== undefined) next.onboarded = Boolean(patch.onboarded)
  if (patch.joinOnPlay !== undefined) next.joinOnPlay = Boolean(patch.joinOnPlay)
  if (patch.trayWhilePlaying !== undefined) next.trayWhilePlaying = Boolean(patch.trayWhilePlaying)
  if (patch.miraiCape !== undefined) next.miraiCape = Boolean(patch.miraiCape)
  if (patch.discordPresence !== undefined) next.discordPresence = Boolean(patch.discordPresence)
  if (isGraphicsChoice(patch.graphicsTier)) next.graphicsTier = patch.graphicsTier
  if (isShaderId(patch.shader)) next.shader = patch.shader
  if (patch.hud !== undefined) next.hud = normalizeHud(patch.hud, current.hud)
  if (patch.fluidity !== undefined) next.fluidity = normalizeFluidity(patch.fluidity, current.fluidity)
  if (patch.horizon !== undefined) next.horizon = normalizeHorizon(patch.horizon, current.horizon)
  if (patch.gpuBenchmark === null) next.gpuBenchmark = null
  else if (
    patch.gpuBenchmark &&
    typeof patch.gpuBenchmark.gpu === 'string' &&
    patch.gpuBenchmark.gpu.length <= 200 &&
    typeof patch.gpuBenchmark.score === 'number' &&
    Number.isFinite(patch.gpuBenchmark.score)
  ) {
    next.gpuBenchmark = { gpu: patch.gpuBenchmark.gpu, score: Math.min(2000, Math.max(1, Math.round(patch.gpuBenchmark.score))), at: Date.now() }
  }
  if (Array.isArray(patch.displayNoticesSeen)) next.displayNoticesSeen = patch.displayNoticesSeen.filter((id) => typeof id === 'string' && id.length <= 100).slice(-20)
  if (isLanguage(patch.language)) next.language = patch.language
  if (typeof patch.uiVolume === 'number' && Number.isFinite(patch.uiVolume)) next.uiVolume = Math.min(1, Math.max(0, patch.uiVolume))

  if (patch.modpack) {
    const { repo, ref } = patch.modpack
    if (repo !== undefined) {
      const trimmed = repo.trim()
      if (trimmed && !REPO_REGEX.test(trimmed)) throw new Error(t('err.repo'))
      next.modpack.repo = trimmed
    }
    if (ref !== undefined) {
      const trimmed = ref.trim() || 'main'
      if (!REF_REGEX.test(trimmed) || trimmed.includes('..')) throw new Error(t('err.ref'))
      next.modpack.ref = trimmed
    }
  }

  if (patch.session) {
    const s = patch.session
    if (s.mode === 'solo' || s.mode === 'host' || s.mode === 'join') next.session.mode = s.mode
    if (s.hostName !== undefined) next.session.hostName = s.hostName.trim().slice(0, 40) || current.session.hostName
    if (s.hostPort !== undefined) next.session.hostPort = clampInt(s.hostPort, 1024, 65535, current.session.hostPort)
    if (s.hostPassword !== undefined) next.session.hostPassword = s.hostPassword.slice(0, 64)
    if (s.joinAddress !== undefined) next.session.joinAddress = s.joinAddress.trim()
    if (s.joinPassword !== undefined) next.session.joinPassword = s.joinPassword.slice(0, 64)
  }

  cached = next
  setActiveLanguage(next.language)
  await writeJsonAtomic(paths.config(), next)
  return next
}
