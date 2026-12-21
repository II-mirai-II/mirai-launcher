import { randomUUID } from 'node:crypto'
import { connect, type Socket } from 'node:net'
import { buildActivity, phaseFromLog, type PresenceState, type PresenceTexts } from '@shared/discord-presence'
import type { GameLogLine, GameState } from '@shared/types'
import { PRESET } from '@shared/preset'
import { getConfig } from './config'
import { tapEvents } from './events'
import { t } from './i18n'

/**
 * Discord Rich Presence pela IPC local do Discord (o pipe discord-ipc-N do Windows): nada passa pela
 * internet, e sem o Discord aberto o launcher só tenta de novo a cada 15 s, sem erro na tela.
 * O launcher fica aberto (na bandeja) enquanto o jogo roda, então é ele que mostra o jogo também.
 */

/** Aplicação "Survival Plus" no Discord Developer Portal: o nome dela é o "Jogando ..." do perfil. */
export const DISCORD_CLIENT_ID = '1367958102053228574'

/** Confere a opção e, sem o Discord aberto, tenta de novo. */
const CHECK_MS = 15_000

const OP_HANDSHAKE = 0
const OP_FRAME = 1
const OP_CLOSE = 2
const OP_PING = 3
const OP_PONG = 4

let socket: Socket | null = null
let ready = false
let connecting = false
let lastSent = ''
let state: PresenceState = { phase: 'launcher', host: null, since: Date.now() }

function encode(op: number, data: unknown): Buffer {
  const json = Buffer.from(JSON.stringify(data), 'utf8')
  const header = Buffer.alloc(8)
  header.writeInt32LE(op, 0)
  header.writeInt32LE(json.length, 4)
  return Buffer.concat([header, json])
}

function texts(): PresenceTexts {
  return {
    launcher: t('discord.launcher'),
    menu: t('discord.menu'),
    groupServer: t('discord.groupServer'),
    otherServer: t('discord.otherServer'),
    local: t('discord.local'),
    pack: t('discord.pack'),
    image: t('discord.image'),
    button: t('discord.button')
  }
}

function enabled(): boolean {
  try {
    return getConfig().discordPresence !== false
  } catch {
    return false
  }
}

function send(activity: unknown): void {
  if (!socket || !ready) return
  socket.write(encode(OP_FRAME, { cmd: 'SET_ACTIVITY', args: { pid: process.pid, ...(activity ? { activity } : {}) }, nonce: randomUUID() }))
}

/** Manda a atividade atual, só quando ela mudou. */
function push(): void {
  if (!ready) return
  const activity = buildActivity(state, texts(), PRESET?.serverAddress ?? null)
  const key = JSON.stringify(activity)
  if (key === lastSent) return
  lastSent = key
  send(activity)
}

function drop(): void {
  ready = false
  lastSent = ''
  const s = socket
  socket = null
  s?.destroy()
}

function tryPipe(index: number): Promise<Socket | null> {
  return new Promise((resolve) => {
    const s = connect(`\\\\?\\pipe\\discord-ipc-${index}`)
    const fail = (): void => {
      s.destroy()
      resolve(null)
    }
    s.once('connect', () => {
      s.off('error', fail)
      resolve(s)
    })
    s.once('error', fail)
  })
}

async function open(): Promise<void> {
  if (socket || connecting || !enabled()) return
  connecting = true
  try {
    for (let i = 0; i < 10 && !socket; i++) {
      const s = await tryPipe(i)
      if (!s) continue
      socket = s
      let buffer = Buffer.alloc(0)
      s.on('data', (chunk: Buffer) => {
        buffer = Buffer.concat([buffer, chunk])
        while (buffer.length >= 8) {
          const op = buffer.readInt32LE(0)
          const len = buffer.readInt32LE(4)
          if (buffer.length < 8 + len) break
          const body = buffer.subarray(8, 8 + len)
          buffer = buffer.subarray(8 + len)
          let msg: { evt?: string; cmd?: string } | null = null
          try {
            msg = JSON.parse(body.toString('utf8')) as { evt?: string; cmd?: string }
          } catch {
            // quadro ilegível: ignora
          }
          if (op === OP_PING) s.write(encode(OP_PONG, msg ?? {}))
          else if (op === OP_CLOSE) drop()
          else if (op === OP_FRAME && msg?.cmd === 'DISPATCH' && msg.evt === 'READY') {
            ready = true
            push()
          }
        }
      })
      s.on('error', () => drop())
      s.on('close', () => {
        if (socket === s) drop()
      })
      s.write(encode(OP_HANDSHAKE, { v: 1, client_id: DISCORD_CLIENT_ID }))
    }
  } finally {
    connecting = false
  }
}

/** Liga o Rich Presence: chamado uma vez, depois que a config carregou. */
export function startDiscordPresence(): void {
  tapEvents((channel, payload) => {
    if (channel === 'game:state') {
      const game = payload as GameState
      const playing = state.phase !== 'launcher'
      if (game.running && !playing) state = { phase: 'menu', host: null, since: Date.now() }
      else if (!game.running && playing) state = { phase: 'launcher', host: null, since: Date.now() }
      push()
    } else if (channel === 'game:log') {
      const next = phaseFromLog(state, (payload as GameLogLine).line)
      if (next !== state) {
        state = next
        push()
      }
    }
  })

  const tick = (): void => {
    if (enabled()) {
      if (socket) push()
      else void open()
    } else if (socket) {
      // Desligado nas configurações: limpa a atividade antes de soltar o Discord.
      send(null)
      ready = false
      setTimeout(drop, 500)
    }
  }
  void open()
  setInterval(tick, CHECK_MS).unref()
}
