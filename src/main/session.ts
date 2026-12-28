import { createHash } from 'node:crypto'
import { AddressError, normalizeAddress } from '@shared/address'
import { isValidNickname } from '@shared/nickname'
import type { AppConfig, ServerAccess, SessionStatus, SessionTestResult } from '@shared/types'
import { createSessionServer, type SessionServer } from '../session-server/server'
import { getLanAddresses, startAnnouncer, startListener } from '../session-server/discovery'
import { getConfig } from './config'
import { emit } from './events'
import { paths } from './paths'
import { t } from './i18n'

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
    log: (line) => emit('game:log', { stream: 'launcher', line: `[${t('session.logTag')}] ${line}` })
  })
  try {
    const { port } = await server.start()
    embedded = server
    activePort = port
    apiRoot = `http://${publicHost}:${port}`
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EADDRINUSE') {
      throw new Error(t('err.portInUse', { port: cfg.session.hostPort }))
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
    if (embedded && busyCheck()) throw new Error(t('err.closeGameSession'))
    await stopEmbedded()
    apiRoot = `http://${normalizeAddress(cfg.session.joinAddress)}`
    activePort = Number(apiRoot.split(':').pop())
    currentMode = mode
    return sessionStatus()
  }

  const signature = mode === 'solo' ? 'solo' : `host|${cfg.session.hostPort}|${cfg.session.hostPassword}|${cfg.session.hostName}|${lanAddresses[0] ?? ''}`
  if (!embedded || embeddedSignature !== signature) {
    if (embedded && busyCheck()) throw new Error(t('err.closeGameSession'))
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

/**
 * Erro do /mirai/register no idioma do launcher. O servidor de sessão (que pode ser de outra versão) responde em
 * português; os casos conhecidos são reconhecidos pelo status, o resto passa como veio.
 */
async function registerError(res: Response, nickname: string): Promise<string> {
  if (res.status === 409) return t('err.nickTaken', { nick: nickname })
  if (res.status === 403) return t('err.wrongPassword')
  const message = await readError(res)
  if (res.status === 400 && /^nickname/i.test(message)) return t('err.nickname')
  return message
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

/** Token do último registro. Registrar de novo invalida o anterior, que pode ser o do jogo aberto. */
let playerToken: string | null = null

/** Registra o jogador (nick + skin) no servidor de sessão atual e devolve o token para o launch. */
export async function registerPlayer(skinPng: Buffer | null, capePng: Buffer | null): Promise<PlayerSession> {
  if (!apiRoot) throw new Error(t('err.sessionInactive'))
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
    throw new Error(t('err.sessionConnect', { address: apiRoot }))
  }
  if (!res.ok) throw new Error(await registerError(res, cfg.nickname))
  const player = (await res.json()) as PlayerSession
  playerToken = player.accessToken
  return player
}

/**
 * O jogador registrado está liberado no servidor (whitelist)? Quem só depende disso já fica com o pedido feito ao dono.
 * Sem resposta, ou num servidor de sessão que não sabe responder, vem `unknown`: isto nunca impede o jogo de abrir.
 */
export async function checkAccess(): Promise<ServerAccess> {
  if (!apiRoot || !playerToken || currentMode !== 'join') return { status: 'unknown' }
  try {
    const res = await fetch(`${apiRoot}/mirai/access`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accessToken: playerToken }),
      signal: AbortSignal.timeout(5000)
    })
    const access = res.ok ? ((await res.json()) as Partial<ServerAccess>) : {}
    if (access.status === 'allowed') return { status: 'allowed' }
    if (access.status !== 'waiting') return { status: 'unknown' }
    const { allowedAs } = access
    return { status: 'waiting', ...(typeof allowedAs === 'string' && isValidNickname(allowedAs) ? { allowedAs } : {}) }
  } catch {
    return { status: 'unknown' }
  }
}

/**
 * Manda o relato de um erro do jogo para o servidor do grupo, que o entrega ao dono. false = ele não respondeu ou não
 * recebe relatos (servidor dormindo, Tailscale desligado, sessão de outra pessoa).
 */
export async function sendReport(zip: Buffer, meta: Record<string, string>): Promise<boolean> {
  if (!apiRoot || !playerToken || currentMode !== 'join') return false
  // Pergunta rápida antes: sem o servidor, o envio inteiro esperaria à toa.
  if (!(await testRemote(new URL(apiRoot).host)).ok) return false
  let res: Response
  try {
    res = await fetch(`${apiRoot}/mirai/report`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/zip',
        Authorization: `Bearer ${playerToken}`,
        'X-Mirai-Report': Buffer.from(JSON.stringify(meta), 'utf8').toString('base64')
      },
      body: new Uint8Array(zip),
      signal: AbortSignal.timeout(180_000)
    })
  } catch {
    return false
  }
  if (res.status === 429) throw new Error(t('err.reportTooMany'))
  return res.ok
}

/** Testa se um servidor de sessão remoto responde (botão "Testar conexão"). */
export async function testRemote(address: string): Promise<SessionTestResult> {
  try {
    const root = `http://${normalizeAddress(address)}`
    const res = await fetch(`${root}/mirai/info`, { signal: AbortSignal.timeout(4000) })
    if (!res.ok) return { ok: false, error: t('err.serverHttp', { status: res.status }) }
    const info = (await res.json()) as { name?: string; passwordRequired?: boolean }
    return { ok: true, serverName: info.name, passwordRequired: Boolean(info.passwordRequired) }
  } catch (err) {
    const message = err instanceof AddressError ? err.message : t('err.noResponse')
    return { ok: false, error: message }
  }
}
