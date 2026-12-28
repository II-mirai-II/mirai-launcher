import { spawn, type ChildProcess } from 'node:child_process'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { availableParallelism, release, totalmem } from 'node:os'
import { join } from 'node:path'
import type { Readable } from 'node:stream'
import { generateArguments, LaunchPrecheck, MinecraftFolder, Version, type LaunchOption } from '@xmcl/core'
import { syncGameLanguage } from '@shared/game-language'
import { jvmArgs } from '@shared/jvm'
import { autoMemoryMb, manualMemoryMb, memoryFailure, type MemoryFailure } from '@shared/memory'
import { offlineUuid } from '@shared/uuid'
import type { Language } from '@shared/i18n'
import type { GameState, ServerAccess } from '@shared/types'
import { ensureAuthlib } from './authlib'
import { getConfig } from './config'
import { gameClosed, type GameRun } from './crash'
import { gameQuit } from '@shared/crash'
import { applyDisplay } from './display'
import { emit, runTask } from './events'
import { applyClientDefaults, chosenShader } from './graphics'
import { prepareHorizon, writeHorizonConfig } from './horizon'
import { gameWindowOpened } from '@shared/fluidity'
import { applyFluidity, hideLoadingWindow } from './fluidity'
import { applyHud } from './hud'
import { applyKeybinds } from './keybinds'
import { getInstance, isInstalled } from './instances'
import { ensureJava } from './java'
import { prepareJavaArgs } from './java-args'
import { joinServerOptions } from './join'
import { readPackState } from './modpack'
import { t } from './i18n'
import { paths } from './paths'
import { applySession, checkAccess, registerPlayer } from './session'
import { ensureShader } from './shaders'
import { readCapePng, readSkinPng } from './skin'

let current: ChildProcess | null = null
let currentInstanceId: string | null = null
/** Preparação em andamento (Java, sessão, argumentos): o processo do jogo ainda não existe. */
let launching = false
/** Sem a janela de carregamento, o jogo passa até um minuto sem mostrar nada: o launcher continua na tela até ele aparecer. */
let opening = false
const OPENING_MAX_MS = 180_000
/** O fechamento foi pedido aqui ("Fechar o jogo" ou o launcher saindo): não é erro. */
let stopping = false
/** Últimas linhas da saída do jogo guardadas para o relato de erro. */
const OUTPUT_LINES = 4000

export function gameState(): GameState {
  return { running: current !== null, opening: current !== null && opening, instanceId: currentInstanceId, pid: current?.pid ?? null }
}

function windowOpened(child: ChildProcess): void {
  if (!opening || current !== child) return
  opening = false
  emit('game:state', gameState())
}

export function isGameRunning(): boolean {
  return current !== null
}

/** Aberto ou abrindo: os arquivos da instância são do jogo. */
export function isGameBusy(): boolean {
  return current !== null || launching
}

function log(line: string, stream: 'stdout' | 'stderr' | 'launcher' = 'launcher'): void {
  emit('game:log', { stream, line })
}

function pipeLines(source: Readable | null, stream: 'stdout' | 'stderr', onLine: (line: string) => void): void {
  if (!source) return
  let buffer = ''
  source.on('data', (chunk: Buffer) => {
    buffer += chunk.toString('utf8')
    const lines = buffer.split(/\r?\n/)
    buffer = lines.pop() ?? ''
    for (const line of lines) {
      log(line, stream)
      onLine(line)
    }
  })
  source.on('end', () => {
    if (!buffer) return
    log(buffer, stream)
    onLine(buffer)
  })
}

export interface LaunchRequest {
  instanceId: string
  /** Entra direto neste servidor ao abrir. */
  joinServer?: string
  /** Não abre o jogo se só faltar a liberação na whitelist do servidor da sessão. */
  checkAccess?: boolean
}

/** Abre o jogo (null) ou devolve a liberação que falta, e então o jogo não foi aberto. */
export async function launchGame(request: LaunchRequest): Promise<ServerAccess | null> {
  if (current) throw new Error(t('err.gameRunning'))
  if (launching) throw new Error(t('err.gameOpening'))
  launching = true
  try {
    return await prepareAndSpawn(request)
  } finally {
    launching = false
  }
}

/** O jogo abre no idioma escolhido no launcher (ver syncGameLanguage). Falhar aqui nunca impede o jogo de abrir. */
async function applyGameLanguage(gamePath: string, language: Language): Promise<void> {
  const file = join(gamePath, 'options.txt')
  try {
    const current = await readFile(file, 'utf8').catch(() => '')
    const next = syncGameLanguage(current, language)
    if (next === null) return
    await writeFile(file, next, 'utf8')
    log(t('log.gameLanguage', { lang: readLang(next) }))
  } catch (err) {
    log(`⚠ ${t('log.gameLanguageFailed', { error: (err as Error).message })}`)
  }
}

const readLang = (options: string): string => /^lang:(.*)$/m.exec(options)?.[1] ?? '?'

async function prepareAndSpawn({ instanceId, joinServer, checkAccess: mustBeAllowed }: LaunchRequest): Promise<ServerAccess | null> {
  return runTask('launch', async (progress) => {
    const cfg = getConfig()
    const inst = await getInstance(instanceId)
    if (!(await isInstalled(inst)) || !inst.versionId) {
      throw new Error(t('err.notInstalled'))
    }

    progress('prepare', t('progress.readVersion'))
    const resolved = await Version.parse(paths.minecraft(), inst.versionId)

    const java = await ensureJava(resolved.javaVersion.majorVersion, progress, inst.javaPath)
    if (java.warning) log(`⚠ ${java.warning}`)

    progress('authlib', t('progress.authlib'))
    const authlibJar = await ensureAuthlib(progress)

    progress('session', t('progress.session'))
    const session = await applySession()
    if (!session.apiRoot) throw new Error(t('err.sessionUnavailable'))
    const player = await registerPlayer(await readSkinPng(), await readCapePng())

    // Tudo certo neste PC. Falta só a whitelist? Diz agora, em vez de abrir o jogo inteiro para ele ser recusado.
    if (mustBeAllowed) {
      const access = await checkAccess()
      if (access.status === 'waiting') {
        log(t('log.accessWaiting', { nick: cfg.nickname }))
        return access
      }
    }

    const gamePath = paths.instanceDir(inst.id)
    let loadingWindow = true
    await mkdir(`${gamePath}/mods`, { recursive: true })

    if (inst.origin === 'modpack') {
      const packState = await readPackState(gamePath)
      if (packState?.client) {
        progress('graphics', t('progress.graphics'))
        await applyDisplay(gamePath, log)
        const shader = chosenShader(packState, cfg.shader)
        if (shader) await ensureShader(gamePath, shader).catch((err: Error) => log(`⚠ ${t('log.shaderDownloadFailed', { shader: shader.name, error: err.message })}`))
        const horizon = await prepareHorizon(gamePath, packState.client.horizon, cfg.horizon.enabled, log)
        const applied = await applyClientDefaults({
          instanceDir: gamePath,
          state: packState,
          choice: cfg.graphicsTier,
          shader: cfg.shader,
          minecraft: inst.minecraft,
          javaExe: java.runtime.path,
          benchmark: cfg.gpuBenchmark,
          horizon: horizon && cfg.horizon,
          fluidity: cfg.fluidity,
          log
        })
        if (horizon && applied.horizon) await writeHorizonConfig({ instanceDir: gamePath, mod: horizon, pair: applied.horizon, shader: applied.shader, threads: availableParallelism(), log })
        if (packState.client.fluidity) {
          await applyFluidity(gamePath, cfg.fluidity.response, applied.scale)
          loadingWindow = await hideLoadingWindow(gamePath)
        }
        await applyKeybinds(gamePath, packState, log)
        await applyHud(gamePath, cfg.hud)
      }
    }
    await applyGameLanguage(gamePath, cfg.language)

    progress('launch', t('progress.launch', { minecraft: inst.minecraft, neoforge: inst.neoforge }))
    const auto = inst.memoryMb === undefined && cfg.memoryAuto
    const maxMemory = inst.memoryMb ?? (cfg.memoryAuto ? autoMemoryMb(totalmem()) : manualMemoryMb(cfg.memoryMb, totalmem()))
    log(t(auto ? 'log.memoryAuto' : 'log.memory', { gb: (maxMemory / 1024).toFixed(1) }))
    const options: LaunchOption = {
      gamePath,
      resourcePath: paths.minecraft(),
      javaPath: java.runtime.path,
      version: resolved,
      gameProfile: { name: cfg.nickname, id: offlineUuid(cfg.nickname).replace(/-/g, '') },
      accessToken: player.accessToken,
      launcherName: 'MiraiLauncher',
      launcherBrand: 'MiraiLauncher',
      minMemory: Math.min(1024, maxMemory),
      maxMemory,
      extraJVMArgs: jvmArgs({
        ramBytes: totalmem(),
        threads: availableParallelism(),
        heapMb: maxMemory,
        javaMajor: java.runtime.major,
        osRelease: release()
      }),
      ...(joinServer ? joinServerOptions(inst.minecraft, joinServer) : {}),
      yggdrasilAgent: { jar: authlibJar, server: session.apiRoot }
    }

    // Equivale ao launch() do @xmcl/core, mas com spawn próprio: o classpath do NeoForge pode passar
    // do limite de linha de comando do Windows e então os argumentos vão por @argfile.
    const args = await generateArguments(options)
    await Promise.all(LaunchPrecheck.DEFAULT_PRECHECKS.map((check) => check(MinecraftFolder.from(paths.minecraft()), resolved, options)))
    const prepared = await prepareJavaArgs(args[0], args.slice(1), join(paths.cache(), 'launch'), inst.id)
    if (prepared.argfile) log(t('log.argfile'))
    const game: GameRun = {
      instance: inst,
      dir: gamePath,
      startedAt: Date.now(),
      output: [],
      accessToken: player.accessToken,
      memoryMb: maxMemory,
      java: `${java.runtime.major} (${java.runtime.path})`,
      joinServer
    }
    const child = spawn(args[0], prepared.args, { cwd: gamePath, windowsHide: true })
    if (prepared.argfile) {
      const argfile = prepared.argfile
      child.once('close', () => void rm(argfile, { force: true }))
    }

    current = child
    currentInstanceId = inst.id
    stopping = false
    opening = !loadingWindow
    if (opening) setTimeout(() => windowOpened(child), OPENING_MAX_MS).unref()
    let outOfMemory: MemoryFailure | null = null
    let quit = false
    const watch = (line: string): void => {
      if (game.output.push(line) > OUTPUT_LINES * 1.5) game.output.splice(0, game.output.length - OUTPUT_LINES)
      outOfMemory ??= memoryFailure(line)
      quit ||= gameQuit(line)
      if (opening && gameWindowOpened(line)) windowOpened(child)
    }
    pipeLines(child.stdout, 'stdout', watch)
    pipeLines(child.stderr, 'stderr', watch)
    log(t('log.started', { pid: child.pid ?? '?', session: session.apiRoot }))
    emit('game:state', gameState())

    child.on('error', (err) => log(t('log.processError', { error: err.message })))
    child.on('close', (code) => {
      log(t('log.exited', { code: code ?? '?' }))
      current = null
      currentInstanceId = null
      opening = false
      emit('game:state', gameState())
      void gameClosed(game, { code, stopped: stopping, quit, memory: outOfMemory }).catch((err: Error) => log(`⚠ ${err.message}`))
    })
    return null
  })
}

export function stopGame(): void {
  stopping = true
  current?.kill()
}
