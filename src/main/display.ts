import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DISPLAY_BASELINE, displayNotice, MAX_FPS, planDisplay, seenAfterCheck, type DisplayCheck, type DisplayRecord, type VrrStatus } from '@shared/display'
import { isHighRefresh, planVideo, readJsonPath, readOption, setOption, writeJsonPath, type DisplayInfo } from '@shared/graphics'
import { getConfig, readJsonFile, updateConfig, writeJsonAtomic } from './config'
import { primaryDisplay } from './hardware'
import { t } from './i18n'
import { readVrr } from './vrr'

/**
 * Grava no jogo o ajuste para o monitor (a regra está em src/shared/display.ts). Acontece em dois momentos: com o menu
 * aberto, para o jogador ver o aviso e já abrir o jogo certo, e de novo no Jogar, para a instalação que acabou de
 * nascer. Falhar aqui nunca impede o jogo de abrir.
 */

const RECORD_FILE = '.mirai-display.json'
const SODIUM_FILE = 'config/sodium-options.json'

/** Uma gravação por vez: o ajuste do menu e o do Jogar mexem no mesmo options.txt. */
let queue: Promise<unknown> = Promise.resolve()
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const next = queue.then(fn, fn)
  queue = next.catch(() => undefined)
  return next
}

const readText = (path: string): Promise<string | null> => readFile(path, 'utf8').catch(() => null)

async function readRecord(instanceDir: string): Promise<DisplayRecord | null> {
  const r = await readJsonFile<Partial<DisplayRecord>>(join(instanceDir, RECORD_FILE))
  if (!r || typeof r.key !== 'string') return null
  return { key: r.key, applied: r.applied ?? {}, forced: Array.isArray(r.forced) ? r.forced : [], force: r.force }
}

/** Aplica o ajuste. Devolve o que mudou nos arquivos ("maxFps=120"), e o limite de FPS que está no jogo no fim. */
async function apply(instanceDir: string, display: DisplayInfo | null, vrr: VrrStatus): Promise<{ changed: string[]; fps: string | null }> {
  const optionsPath = join(instanceDir, 'options.txt')
  const options = await readText(optionsPath)
  // O pack ainda não pôs o options.txt dele: fica para depois da instalação.
  if (options === null) return { changed: [], fps: null }
  const record = await readRecord(instanceDir)
  const plan = planDisplay(display, vrr, record)
  if (!plan) return { changed: [], fps: readOption(options, 'maxFps') }

  const sodiumPath = join(instanceDir, SODIUM_FILE)
  const sodium = await readJsonFile<Record<string, unknown>>(sodiumPath)
  const current: Record<string, string | null> = {}
  for (const k of Object.keys(plan.target)) {
    if (k.startsWith('options:')) current[k] = readOption(options, k.slice(8))
    else current[k] = sodium ? readJsonPath(sodium, k.slice(7)) : null
  }
  const video = planVideo(current, plan.target, record?.applied ?? null, DISPLAY_BASELINE, plan.force)
  const applied = { ...plan.target }
  const changed: string[] = []
  let text = options
  let sodiumChanged = false
  // O Sodium só cria o arquivo na primeira abertura do jogo: fora do registro, a opção dele entra na próxima vez.
  if (!sodium) for (const k of Object.keys(applied)) if (k.startsWith('sodium:')) delete applied[k]
  for (const [k, v] of Object.entries(video.set)) {
    if (k.startsWith('options:')) {
      text = setOption(text, k.slice(8), v)
      changed.push(`${k.slice(8)}=${v}`)
    } else if (sodium) {
      writeJsonPath(sodium, k.slice(7), v)
      sodiumChanged = true
      changed.push(`${k.slice(7)}=${v}`)
    }
  }
  if (text !== options) await writeFile(optionsPath, text, 'utf8')
  if (sodium && sodiumChanged) await writeFile(sodiumPath, JSON.stringify(sodium, null, 2), 'utf8')
  await writeJsonAtomic(join(instanceDir, RECORD_FILE), { ...plan.next, applied } satisfies DisplayRecord)
  return { changed, fps: readOption(text, 'maxFps') }
}

/** No Jogar: aplica (ou completa) o ajuste antes de o jogo abrir. */
export async function applyDisplay(instanceDir: string, log: (line: string) => void): Promise<void> {
  try {
    const display = await primaryDisplay()
    const vrr = await readVrr(display, 10 * 60 * 1000)
    const { changed } = await serial(() => apply(instanceDir, display, vrr))
    if (changed.length) log(t('log.display', { hz: display?.refreshHz ?? '?', list: changed.join(', ') }))
  } catch (err) {
    log(`⚠ ${t('log.graphicsFailed', { error: (err as Error).message })}`)
  }
}

/**
 * No menu: lê o monitor, aplica na hora e diz o que mostrar. `instanceDir` null = o modpack ainda não foi instalado.
 * `busy` é conferido logo antes de gravar: com o jogo abrindo ou aberto, os arquivos são dele.
 */
export async function checkDisplay(instanceDir: string | null, busy: () => boolean): Promise<DisplayCheck> {
  const nothing: DisplayCheck = { notice: null, fpsChanged: null, vrr: null }
  if (busy()) return nothing
  const display = await primaryDisplay()
  if (!display) return nothing
  const fast = isHighRefresh(display)
  const vrr = await readVrr(display)
  const result = await serial(async () => (busy() ? null : instanceDir ? await apply(instanceDir, display, vrr) : { changed: [], fps: null }))
  if (!result) return nothing

  const before = getConfig().displayNoticesSeen
  const seen = seenAfterCheck(vrr, before)
  if (seen.length !== before.length) await updateConfig({ displayNoticesSeen: seen })
  const fpsChanged = !fast && result.changed.some((c) => c.startsWith(`${MAX_FPS.slice(8)}=`)) ? { hz: display.refreshHz, fps: Number(result.fps) } : null
  return { notice: displayNotice(display, vrr, result.fps, seen), fpsChanged, vrr: fast ? vrr.state : null }
}

/** O jogador fechou o aviso: não volta para este monitor neste estado. */
export async function dismissDisplayNotice(id: string): Promise<void> {
  const seen = getConfig().displayNoticesSeen
  if (!seen.includes(id)) await updateConfig({ displayNoticesSeen: [...seen, id] })
}

/** "Restaurar recomendado": o ajuste do monitor também volta, por cima do que o jogador mudou. */
export async function requestDisplayRestore(instanceDir: string): Promise<void> {
  await serial(async () => {
    const record = await readRecord(instanceDir)
    if (record) await writeJsonAtomic(join(instanceDir, RECORD_FILE), { ...record, force: true } satisfies DisplayRecord)
  })
}
