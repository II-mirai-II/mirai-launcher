import { createHash } from 'node:crypto'
import { normalizeAddress } from '@shared/address'
import type { AppConfig, SessionStatus, SessionTestResult } from '@shared/types'
import { createSessionServer, type SessionServer } from '../session-server/server'
import { getLanAddresses, startAnnouncer, startListener } from '../session-server/discovery'
import { getConfig } from './config'
import { emit } from './events'
import { paths } from './paths'

/**
 * Gerencia o servidor de sessão (skins) usado pelo jogo:
 *  - solo: servidor embutido em 127.0.0.1
 *  - host: servidor embutido na LAN + anúncio UDP
 *  - join: usa o servidor de outro launcher / servidor dedicado
 */

let embedded: SessionServer | null = null
let embeddedSignature = ''
let stopAnnouncer: (() => void) | null = null
let stopListener: (() => void) | null = null
let apiRoot: string | null = null

/**
 * Id do anúncio na LAN. O clientId é a "senha" do nick no servidor de sessão (quem o tem entra com aquele nick),
 * então o anúncio, que qualquer um na rede lê, leva só um derivado dele.
 */
function announceId(clientId: string): string {
  return createHash('sha256').update(`mirai-anuncio:${clientId}`).digest('hex').slice(0, 32)
}
let lanAddresses: string[] = []
let activePort = 0
let currentMode: SessionStatus['mode'] = 'solo'
let busyCheck: () => boolean = () => false

/** O index registra aqui um verificador "jogo em execução" para não derrubar o servidor no meio da partida. */
export function registerBusyCheck(fn: () => boolean): void {
  busyCheck = fn
}

export function sessionStatus(): SessionStatus {
  return { mode: currentMode, running: apiRoot !== null, apiRoot, lanAddresses, port: activePort }
}

async function stopEmbedded(): Promise<void> {
  stopAnnouncer?.()
  stopAnnouncer = null
  if (embedded) {
    await embedded.stop()
    embedded = null
  }
  embeddedSignature = ''
}

async function startEmbedded(cfg: AppConfig): Promise<void> {
  const host = cfg.session.mode === 'host'
  const publicHost = host ? (lanAddresses[0] ?? '127.0.0.1') : '127.0.0.1'
  const server = createSessionServer({
    dataDir: paths.session(),
    host: host ? '0.0.0.0' : '127.0.0.1',
    port: host ? cfg.session.hostPort : 0,
    publicHost,
    password: host ? cfg.session.hostPassword || undefined : undefined,
    serverName: host ? cfg.session.hostName : 'Mirai (solo)',
    log: (line) => emit('game:log', { stream: 'launcher', line: `[sessão] ${line}` })
  })
  try {
    const { port } = await server.start()
    embedded = server
    activePort = port
    apiRoot = `http://${publicHost}:${port}`
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EADDRINUSE') {
      throw new Error(`A porta ${cfg.session.hostPort} já está em uso. Escolha outra porta nas configurações da sessão.`)
    }
    throw err
  }
}

/** Coloca o servidor de sessão no estado pedido pela configuração. Idempotente. */
export async function applySession(): Promise<SessionStatus> {
  const cfg = getConfig()
  const mode = cfg.session.mode
  lanAddresses = getLanAddresses()

  if (mode === 'join') {
    if (embedded && busyCheck()) throw new Error('Feche o jogo antes de mudar a sessão.')
    await stopEmbedded()
    apiRoot = `http://${normalizeAddress(cfg.session.joinAddress)}`
    activePort = Number(apiRoot.split(':').pop())
    currentMode = mode
    return sessionStatus()
  }

  const signature = mode === 'solo' ? 'solo' : `host|${cfg.session.hostPort}|${cfg.session.hostPassword}|${cfg.session.hostName}|${lanAddresses[0] ?? ''}`
  if (!embedded || embeddedSignature !== signature) {
    if (embedded && busyCheck()) throw new Error('Feche o jogo antes de mudar a sessão.')
    await stopEmbedded()
    apiRoot = null
    currentMode = mode
    await startEmbedded(cfg)
    embeddedSignature = signature
  }
  currentMode = mode

  stopAnnouncer?.()
  stopAnnouncer = null
  if (mode === 'host') {
    stopAnnouncer = startAnnouncer({
      id: announceId(cfg.clientId),
      name: cfg.session.hostName,
      hostNick: cfg.nickname,
      port: activePort,
      passwordRequired: Boolean(cfg.session.hostPassword)
    })
  }
  return sessionStatus()
}

export async function shutdownSession(): Promise<void> {
  stopListener?.()
  stopListener = null
  await stopEmbedded()
  apiRoot = null
}

export function setDiscovery(enabled: boolean): void {
  stopListener?.()
  stopListener = null
  if (!enabled) {
    emit('session:peers', [])
    return
  }
  stopListener = startListener((hosts) => emit('session:peers', hosts), announceId(getConfig().clientId))
}

async function readError(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { errorMessage?: string }
    if (body.errorMessage) return body.errorMessage
  } catch {
    // corpo não é JSON
  }
  return `HTTP ${res.status}`
}

export interface PlayerSession {
  accessToken: string
  uuid: string
}

/** Registra o jogador (nick + skin) no servidor de sessão atual e devolve o token para o launch. */
export async function registerPlayer(skinPng: Buffer | null, capePng: Buffer | null): Promise<PlayerSession> {
  if (!apiRoot) throw new Error('O servidor de sessão não está ativo.')
  const cfg = getConfig()
  const password = cfg.session.mode === 'join' ? cfg.session.joinPassword : cfg.session.mode === 'host' ? cfg.session.hostPassword : ''

  let res: Response
  try {
    res = await fetch(`${apiRoot}/mirai/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nickname: cfg.nickname,
        clientId: cfg.clientId,
        model: cfg.skinModel === 'slim' ? 'slim' : 'classic',
        skinPngBase64: skinPng?.toString('base64'),
        capePngBase64: capePng?.toString('base64'),
        password
      }),
      signal: AbortSignal.timeout(10_000)
    })
  } catch {
    throw new Error(`Não foi possível conectar ao servidor de sessão em ${apiRoot}. Verifique o endereço, a rede (Tailscale, se for o caso) e o firewall. Para jogar sem ele, escolha o modo Solo na aba Sessão.`)
  }
  if (!res.ok) throw new Error(await readError(res))
  return (await res.json()) as PlayerSession
}

/** Testa se um servidor de sessão remoto responde (botão "Testar conexão"). */
export async function testRemote(address: string): Promise<SessionTestResult> {
  try {
    const root = `http://${normalizeAddress(address)}`
    const res = await fetch(`${root}/mirai/info`, { signal: AbortSignal.timeout(4000) })
    if (!res.ok) return { ok: false, error: `O servidor respondeu HTTP ${res.status}.` }
    const info = (await res.json()) as { name?: string; passwordRequired?: boolean }
    return { ok: true, serverName: info.name, passwordRequired: Boolean(info.passwordRequired) }
  } catch (err) {
    const message = err instanceof Error && err.message.startsWith('Endereço inválido') ? err.message : 'Sem resposta. Verifique o endereço, a porta e o firewall.'
    return { ok: false, error: message }
  }
}
