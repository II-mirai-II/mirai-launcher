import { spawn, type ChildProcess } from 'node:child_process'
import { mkdir, rm } from 'node:fs/promises'
import { totalmem } from 'node:os'
import { join } from 'node:path'
import type { Readable } from 'node:stream'
import { generateArguments, LaunchPrecheck, MinecraftFolder, Version, type LaunchOption } from '@xmcl/core'
import { autoMemoryMb } from '@shared/memory'
import { offlineUuid } from '@shared/uuid'
import type { GameState } from '@shared/types'
import { ensureAuthlib } from './authlib'
import { getConfig } from './config'
import { emit, runTask } from './events'
import { applyClientDefaults } from './graphics'
import { getInstance, isInstalled } from './instances'
import { ensureJava } from './java'
import { prepareJavaArgs } from './java-args'
import { joinServerOptions } from './join'
import { readPackState } from './modpack'
import { paths } from './paths'
import { applySession, registerPlayer } from './session'
import { readCapePng, readSkinPng } from './skin'

let current: ChildProcess | null = null
let currentInstanceId: string | null = null
/** Preparação em andamento (Java, sessão, argumentos): o processo do jogo ainda não existe. */
let launching = false

export function gameState(): GameState {
  return { running: current !== null, instanceId: currentInstanceId, pid: current?.pid ?? null }
}

export function isGameRunning(): boolean {
  return current !== null
}

function log(line: string, stream: 'stdout' | 'stderr' | 'launcher' = 'launcher'): void {
  emit('game:log', { stream, line })
}

function pipeLines(source: Readable | null, stream: 'stdout' | 'stderr'): void {
  if (!source) return
  let buffer = ''
  source.on('data', (chunk: Buffer) => {
    buffer += chunk.toString('utf8')
    const lines = buffer.split(/\r?\n/)
    buffer = lines.pop() ?? ''
    for (const line of lines) log(line, stream)
  })
  source.on('end', () => {
    if (buffer) log(buffer, stream)
  })
}

export async function launchGame(instanceId: string, joinServer?: string): Promise<void> {
  if (current) throw new Error('O jogo já está em execução.')
  if (launching) throw new Error('O jogo já está sendo aberto.')
  launching = true
  try {
    await prepareAndSpawn(instanceId, joinServer)
  } finally {
    launching = false
  }
}

async function prepareAndSpawn(instanceId: string, joinServer?: string): Promise<void> {
  await runTask('launch', async (progress) => {
    const cfg = getConfig()
    const inst = await getInstance(instanceId)
    if (!(await isInstalled(inst)) || !inst.versionId) {
      throw new Error('Esta instância ainda não foi instalada. Instale-a antes de jogar.')
    }

    progress('prepare', 'Lendo a versão instalada...')
    const resolved = await Version.parse(paths.minecraft(), inst.versionId)

    const java = await ensureJava(resolved.javaVersion.majorVersion, progress, inst.javaPath)
    if (java.warning) log(`⚠ ${java.warning}`)

    progress('authlib', 'Preparando o sistema de skins...')
    const authlibJar = await ensureAuthlib(progress)

    progress('session', 'Iniciando a sessão...')
    const session = await applySession()
    if (!session.apiRoot) throw new Error('Sessão indisponível.')
    const player = await registerPlayer(await readSkinPng(), await readCapePng())

    const gamePath = paths.instanceDir(inst.id)
    await mkdir(`${gamePath}/mods`, { recursive: true })

    if (inst.origin === 'modpack') {
      const packState = await readPackState(gamePath)
      if (packState?.client) {
        progress('graphics', 'Ajustando gráficos e texture packs...')
        await applyClientDefaults({ instanceDir: gamePath, state: packState, choice: cfg.graphicsTier, minecraft: inst.minecraft, javaExe: java.runtime.path, log })
      }
    }

    progress('launch', `Abrindo o Minecraft ${inst.minecraft} (NeoForge ${inst.neoforge})...`)
    const auto = inst.memoryMb === undefined && cfg.memoryAuto
    const maxMemory = inst.memoryMb ?? (cfg.memoryAuto ? autoMemoryMb(totalmem()) : cfg.memoryMb)
    log(`Memória do jogo: ${(maxMemory / 1024).toFixed(1)} GB${auto ? ' (automática)' : ''}.`)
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
      ...(joinServer ? joinServerOptions(inst.minecraft, joinServer) : {}),
      yggdrasilAgent: { jar: authlibJar, server: session.apiRoot }
    }

    // Equivale ao launch() do @xmcl/core, mas com spawn próprio: o classpath do NeoForge pode passar
    // do limite de linha de comando do Windows e então os argumentos vão por @argfile.
    const args = await generateArguments(options)
    await Promise.all(LaunchPrecheck.DEFAULT_PRECHECKS.map((check) => check(MinecraftFolder.from(paths.minecraft()), resolved, options)))
    const prepared = await prepareJavaArgs(args[0], args.slice(1), join(paths.cache(), 'launch'), inst.id)
    if (prepared.argfile) log('Linha de comando longa: usando arquivo de argumentos do Java.')
    const child = spawn(args[0], prepared.args, { cwd: gamePath, windowsHide: true })
    if (prepared.argfile) {
      const argfile = prepared.argfile
      child.once('close', () => void rm(argfile, { force: true }))
    }

    current = child
    currentInstanceId = inst.id
    pipeLines(child.stdout, 'stdout')
    pipeLines(child.stderr, 'stderr')
    log(`Processo iniciado (PID ${child.pid}). Sessão de skins: ${session.apiRoot}`)
    emit('game:state', gameState())

    child.on('error', (err) => log(`Erro no processo do jogo: ${err.message}`))
    child.on('close', (code) => {
      log(`O jogo foi encerrado (código ${code ?? 'desconhecido'}).`)
      current = null
      currentInstanceId = null
      emit('game:state', gameState())
    })
  })
}

export function stopGame(): void {
  current?.kill()
}
