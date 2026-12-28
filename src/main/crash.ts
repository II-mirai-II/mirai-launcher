import { app, shell } from 'electron'
import { execFile } from 'node:child_process'
import { mkdir, open, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { freemem, homedir, release, totalmem, userInfo } from 'node:os'
import { basename, join } from 'node:path'
import { promisify } from 'node:util'
import { clip, duration, isCrash, lastError, MAX_CRASH_MESSAGE, readReport, redact, type CrashDelivery, type CrashFileKind, type CrashInfo, type CrashPackage } from '@shared/crash'
import type { MemoryFailure } from '@shared/memory'
import { isPresetModpack, PRESET } from '@shared/preset'
import type { Instance } from '@shared/types'
import { getConfig } from './config'
import { emit } from './events'
import { detectHardware } from './hardware'
import { t } from './i18n'
import { readPackState } from './modpack'
import { dataRoot } from './paths'
import { sendReport } from './session'
import { buildZip, type ZipEntry } from './zip-write'

/**
 * O jogo fechou por causa de um erro: a janela do launcher volta com o motivo e um botão que junta tudo o que ajuda a
 * descobrir a causa (relatório do erro, registros, gráficos, mods e o computador) e manda para o dono do pack. Quem leva
 * até o Discord dele é o servidor do grupo; se ele não responde, o arquivo fica copiado para o jogador colar na conversa.
 */

const run = promisify(execFile)
const MB = 1024 * 1024
/** O Discord aceita até 10 MB de um bot, e o servidor de sessão, até 9 MB. */
const MAX_ZIP = 8 * MB
/** Relatos guardados neste PC. */
const KEEP = 5

/** Uma partida, do momento em que o jogo abriu até ele fechar. */
export interface GameRun {
  instance: Instance
  dir: string
  startedAt: number
  /** Últimas linhas que o jogo escreveu na saída (o que o Java diz antes de o registro do jogo começar só está aqui). */
  output: string[]
  accessToken: string
  memoryMb: number
  java: string
  joinServer?: string
}

interface Crash {
  run: GameRun
  info: CrashInfo
  code: number | null
  at: number
  reports: string[]
  files: ZipEntry[] | null
}

let last: Crash | null = null

/** Relatórios de erro gravados nesta partida, do mais novo para o mais antigo: os do jogo e os do Java. */
async function newReports(dir: string, since: number): Promise<string[]> {
  const list = async (folder: string, pattern: RegExp): Promise<string[]> => (await readdir(folder).catch(() => [] as string[])).filter((n) => pattern.test(n)).map((n) => join(folder, n))
  const found = [...(await list(join(dir, 'crash-reports'), /\.txt$/i)), ...(await list(dir, /^hs_err_pid\d+\.log$/i))]
  const dated = await Promise.all(found.map(async (file) => ({ file, at: (await stat(file).catch(() => null))?.mtimeMs ?? 0 })))
  return dated
    .filter((f) => f.at >= since - 2000)
    .sort((a, b) => b.at - a.at)
    .map((f) => f.file)
}

/** Chamado quando o processo do jogo termina. Se foi erro, avisa a tela. */
export async function gameClosed(game: GameRun, exit: { code: number | null; stopped: boolean; quit: boolean; memory: MemoryFailure | null }): Promise<void> {
  const reports = await newReports(game.dir, game.startedAt)
  if (!isCrash({ ...exit, hasReport: reports.length > 0 })) return
  const read = reports[0] ? readReport(await readClipped(reports[0], 256 * 1024, 64 * 1024)) : null
  const info: CrashInfo = {
    reason: exit.memory ?? (read?.driver ? 'driver' : read ? 'report' : 'unknown'),
    detail: read?.detail ?? lastError(game.output),
    suspect: read?.suspect ?? null,
    canSend: Boolean(PRESET?.reportsTo) && game.instance.origin === 'modpack' && isPresetModpack(PRESET, getConfig().modpack.repo)
  }
  if (info.detail) info.detail = clean(info.detail, game)
  last = { run: game, info, code: exit.code, at: Date.now(), reports, files: null }
  emit('game:log', { stream: 'launcher', line: t('log.crash', { detail: info.detail ?? info.reason }) })
  emit('game:crash', info)
}

/** Lê só o começo e o fim de um arquivo grande (o debug.log passa de 100 MB numa partida longa). */
async function readClipped(path: string, head: number, tail: number): Promise<string> {
  const file = await open(path, 'r')
  try {
    const { size } = await file.stat()
    if (size <= head + tail) return await file.readFile('utf8')
    const part = async (length: number, position: number): Promise<string> => {
      const buf = Buffer.alloc(length)
      const { bytesRead } = await file.read(buf, 0, length, position)
      return buf.toString('utf8', 0, bytesRead)
    }
    return `${await part(head, 0)}\n\n[... ${size - head - tail} bytes cortados ...]\n\n${await part(tail, size - tail)}`
  } finally {
    await file.close()
  }
}

function clean(text: string, game: GameRun): string {
  const { clientId, session } = getConfig()
  let userName = basename(homedir())
  try {
    userName = userInfo().username
  } catch {
    // fica o nome da pasta
  }
  return redact(text, { tokens: [game.accessToken, clientId, session.hostPassword, session.joinPassword], userName })
}

const CONFIGS = [
  'options.txt',
  'config/survivalplus-fluidez.json',
  'config/survivalplus-medidor.json',
  'config/iris.properties',
  'config/sodium-options.json',
  'config/DistantHorizons.toml',
  'config/fml.toml',
  '.mirai-graphics.json',
  '.mirai-display.json',
  '.mirai-horizon.json'
]

/** Pasta de mods de agora comparada com a do pack: mod a mais, a menos ou cortado no meio é causa comum de erro. */
async function modsReport(game: GameRun): Promise<string> {
  const state = await readPackState(game.dir).catch(() => null)
  const wanted = Object.keys(state?.files ?? {}).filter((p) => /^mods\/[^/]+\.jar$/i.test(p)).map((p) => p.slice(5))
  const names = (await readdir(join(game.dir, 'mods')).catch(() => [] as string[])).filter((n) => !n.startsWith('.')).sort((a, b) => a.localeCompare(b))
  const sizes = await Promise.all(names.map(async (n) => (await stat(join(game.dir, 'mods', n)).catch(() => null))?.size ?? 0))
  const have = new Set(names)
  const list = (title: string, items: string[]): string => `${title}: ${items.length ? `\n${items.map((i) => `  ${i}`).join('\n')}` : 'nenhum'}`
  return [
    `Pack ${state?.name ?? '?'} ${state?.version ?? '?'}: ${wanted.length} mods`,
    list('Faltando', wanted.filter((n) => !have.has(n))),
    list('A mais (o jogador ou o launcher pôs)', names.filter((n) => !wanted.includes(n))),
    '',
    'Na pasta agora (bytes):',
    ...names.map((n, i) => `${String(sizes[i]).padStart(12)}  ${n}`)
  ].join('\n')
}

async function summary({ run: game, info, code, at }: Crash, message: string): Promise<string> {
  const cfg = getConfig()
  const hw = await detectHardware(cfg.gpuBenchmark).catch(() => null)
  const state = await readPackState(game.dir).catch(() => null)
  const gb = (bytes: number): string => `${(bytes / 1024 ** 3).toFixed(1)} GB`
  const { session, clientId: _id, displayNoticesSeen: _seen, ...settings } = cfg
  return [
    `Jogador: ${cfg.nickname}`,
    `Quando: ${new Date(at).toLocaleString('pt-BR')} (abriu ${new Date(game.startedAt).toLocaleTimeString('pt-BR')}, ficou ${duration(at - game.startedAt)})`,
    `O que estava fazendo: ${message || '(não disse)'}`,
    '',
    `Motivo: ${info.reason}`,
    `Erro: ${info.detail ?? '(sem relatório)'}`,
    `Mod no erro (palpite): ${info.suspect ?? '-'}`,
    `Código de saída: ${code ?? '-'}`,
    '',
    `Launcher ${app.getVersion()} · pack ${state?.name ?? game.instance.name} ${state?.version ?? '?'}`,
    `Minecraft ${game.instance.minecraft} · NeoForge ${game.instance.neoforge} · Java ${game.java}`,
    `Memória do jogo: ${game.memoryMb} MB${cfg.memoryAuto ? ' (automático)' : ' (à mão)'}`,
    `Servidor ao abrir: ${game.joinServer ? 'o do grupo' : 'nenhum'} · sessão: ${session.mode}`,
    '',
    `Windows ${release()}`,
    `Processador: ${hw?.cpu ?? '?'} (${hw?.threads ?? '?'} threads)`,
    `RAM: ${gb(totalmem())}, livre agora ${gb(freemem())}`,
    `Placa de vídeo: ${hw?.gpus.map((g) => `${g.name}${g.vramMb ? ` (${g.vramMb} MB)` : ''}`).join(' + ') || '?'}`,
    `Monitor: ${hw?.display ? `${hw.display.width}x${hw.display.height} a ${hw.display.refreshHz} Hz` : '?'}`,
    '',
    'Configuração do launcher:',
    JSON.stringify(settings, null, 2)
  ].join('\n')
}

/** Tudo o que vai anexado, menos o resumo (que leva a mensagem do jogador). Já sem dados pessoais. */
async function collect(crash: Crash): Promise<ZipEntry[]> {
  const { run: game, reports } = crash
  const files: ZipEntry[] = []
  const add = (name: string, text: string): void => void files.push({ name, data: Buffer.from(clean(text, game), 'utf8') })
  const addFile = async (name: string, path: string, head: number, tail: number): Promise<void> => {
    const text = await readClipped(path, head, tail).catch(() => null)
    if (text) add(name, text)
  }
  for (const report of reports.slice(0, 3)) await addFile(basename(report), report, MB, MB / 2)
  for (const log of ['latest.log', 'debug.log']) {
    const path = join(game.dir, 'logs', log)
    // De outra partida, só confundiria: o jogo pode ter caído antes de abrir o registro dele.
    if (((await stat(path).catch(() => null))?.mtimeMs ?? 0) >= game.startedAt) await addFile(`logs/${log}`, path, MB, 3 * MB)
  }
  add('saida-do-jogo.txt', clip(game.output.join('\n'), 200_000, 800_000))
  add('mods.txt', await modsReport(game))
  for (const config of CONFIGS) await addFile(`configs/${basename(config)}`, join(game.dir, config), MB / 2, MB / 2)
  return files
}

async function pack(crash: Crash, message: string): Promise<Buffer> {
  crash.files ??= await collect(crash)
  const resumo: ZipEntry = { name: 'resumo.txt', data: Buffer.from(clean(await summary(crash, message), crash.run), 'utf8') }
  const zip = buildZip([resumo, ...crash.files])
  // Não deve acontecer (texto comprime muito), mas o que não cabe não chega: o debug.log é o maior e o que menos falta faz.
  return zip.length <= MAX_ZIP ? zip : buildZip([resumo, ...crash.files.filter((f) => f.name !== 'logs/debug.log')])
}

function current(): Crash {
  if (!last) throw new Error(t('err.crashGone'))
  return last
}

export async function prepareCrash(): Promise<CrashPackage> {
  const crash = current()
  const zip = await pack(crash, '')
  const has = (test: RegExp): boolean => crash.files!.some((f) => test.test(f.name))
  const kinds: CrashFileKind[] = ['summary']
  if (crash.reports.length) kinds.push('report')
  if (has(/^logs\/|^saida/)) kinds.push('log')
  if (has(/^configs\//)) kinds.push('graphics')
  return { kinds, bytes: zip.length }
}

/** Grava o .zip neste PC e devolve o caminho. Ficam os últimos. */
async function save(crash: Crash, zip: Buffer): Promise<string> {
  const dir = join(dataRoot(), 'relatos')
  await mkdir(dir, { recursive: true })
  const stamp = new Date(crash.at - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 19).replace('T', '_').replace(/:/g, '')
  const file = join(dir, `relato_${getConfig().nickname}_${stamp}.zip`)
  await writeFile(file, zip)
  const old = (await readdir(dir)).filter((n) => /^relato_.*\.zip$/.test(n)).map((n) => ({ n, at: n.slice(-21) }))
  old.sort((a, b) => (a.at < b.at ? 1 : -1))
  for (const { n } of old.slice(KEEP)) await rm(join(dir, n), { force: true })
  return file
}

/** Deixa o arquivo copiado, como um Ctrl+C no Explorador: no Discord, Ctrl+V anexa. */
async function copyFile(file: string): Promise<void> {
  if (process.platform !== 'win32') return
  await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Set-Clipboard -LiteralPath $env:MIRAI_RELATO'], {
    windowsHide: true,
    timeout: 15_000,
    env: { ...process.env, MIRAI_RELATO: file }
  })
}

export async function deliverCrash(text: string): Promise<CrashDelivery> {
  const crash = current()
  const message = text.trim().slice(0, MAX_CRASH_MESSAGE)
  const zip = await pack(crash, message)
  const file = await save(crash, zip)
  const state = await readPackState(crash.run.dir).catch(() => null)
  const hw = await detectHardware().catch(() => null)
  const sent = await sendReport(zip, {
    reason: crash.info.reason,
    detail: crash.info.detail ?? '',
    suspect: crash.info.suspect ?? '',
    message: clean(message, crash.run),
    launcher: app.getVersion(),
    pack: state?.version ?? '',
    played: duration(crash.at - crash.run.startedAt),
    pc: [hw?.gpus[0]?.name, hw?.cpu, `${Math.round(totalmem() / 1024 ** 3)} GB`].filter(Boolean).join(', ')
  })
  if (sent) return { via: 'server' }
  await copyFile(file).catch(() => undefined)
  return { via: 'manual' }
}

/** Mostra o .zip na pasta, para o jogador ver o que vai junto (ou arrastar para o Discord). */
export async function showCrashFiles(): Promise<void> {
  const crash = current()
  shell.showItemInFolder(await save(crash, await pack(crash, '')))
}

/** Abre no Discord o perfil de quem recebe os relatos: dali sai a conversa. Sem o aplicativo, abre o site. */
export async function openCrashChat(): Promise<void> {
  const user = PRESET?.reportsTo
  if (!user) return
  const hasApp = app.getApplicationNameForProtocol('discord://') !== ''
  await shell.openExternal(hasApp ? `discord://-/users/${user}` : `https://discord.com/users/${user}`)
}
