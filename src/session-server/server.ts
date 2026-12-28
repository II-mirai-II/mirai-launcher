import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { appendFile, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { InvalidSkinError } from '../shared/png'
import { isValidNickname } from '../shared/nickname'
import type { ServerAccess } from '../shared/types'
import { dashUuid, offlineUuid, undashedUuid } from '../shared/uuid'
import { renderHead } from './head'
import { loadOrCreateKeys, signBase64, type KeyPair } from './keys'
import { TextureStore } from './textures'

/** Cabeça usada quando o jogador ainda não tem skin no servidor (Steve). */
const DEFAULT_HEAD_URL = 'https://mc-heads.net/avatar/MHF_Steve/128'

/**
 * Servidor de sessão compatível com Yggdrasil/authlib-injector.
 * Não depende do Electron: roda embutido no launcher e também como processo standalone (cli.ts).
 */

export interface SessionServerOptions {
  /** Pasta de dados: chaves RSA, state.json e textures/. */
  dataDir: string
  /** Interface de escuta. Padrão: 127.0.0.1. */
  host?: string
  /** Porta de escuta. 0 = livre aleatória. */
  port?: number
  /**
   * Host usado nas URLs de textura e em skinDomains. Essas URLs vão dentro da propriedade assinada
   * e são seguidas pelos OUTROS jogadores, então precisam ser alcançáveis por eles (IP da LAN ou domínio).
   * Se ausente, usa o cabeçalho Host de cada requisição.
   */
  publicHost?: string
  /** Porta pública (quando há redirecionamento de porta). Padrão: a porta de escuta. */
  publicPort?: number
  /** Senha exigida em /mirai/register. */
  password?: string
  /** Base do sessionserver da Mojang, para as contas de contas-mojang.txt. Os testes trocam por um falso. */
  mojangSessionUrl?: string
  /** Pasta do servidor Minecraft nesta máquina: com ela, /mirai/access diz ao launcher se o nick está na whitelist. */
  minecraftDir?: string
  serverName?: string
  version?: string
  /** Chamado ao fim de cada requisição ("GET /textures/... -> 200"). */
  log?: (line: string) => void
}

export type SkinModelName = 'classic' | 'slim'

interface StoredProfile {
  uuid: string
  name: string
  skinHash?: string
  capeHash?: string
  model: SkinModelName
  /** Launcher dono do nick. Vazio nas contas confirmadas pela Mojang. */
  clientId: string
  /** Conta original (contas-mojang.txt): skin e capa vêm da Mojang, em textures.minecraft.net. */
  mojang?: boolean
  skinUrl?: string
  capeUrl?: string
  lastSeen: number
}

interface PersistedState {
  profiles: Record<string, StoredProfile>
  tokens: Record<string, string>
}

interface JoinRecord {
  uuid: string
  at: number
}

export interface SessionServer {
  start(): Promise<{ port: number }>
  stop(): Promise<void>
  readonly publicKeyPem: string
  /** URL base para apontar o authlib-injector (só válida depois de start()). */
  apiRoot(hostOverride?: string): string
  readonly port: number
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly error: string,
    message: string
  ) {
    super(message)
  }
}

/** Cabe skin + capa de 1 MB cada, em base64. */
const MAX_BODY_BYTES = 4 * 1024 * 1024
const JOIN_TTL_MS = 5 * 60 * 1000
/**
 * O nick pertence ao primeiro launcher (clientId) que o registrou, para sempre: o clientId funciona como a
 * senha daquele nick. Para passar um nick a outro launcher (PC novo, launcher reinstalado), o dono do servidor
 * escreve o nick numa linha deste arquivo, na pasta de dados; o próximo registro desse nick o assume e a linha sai.
 */
export const RELEASE_FILE = 'liberar-nicks.txt'

/**
 * Exceção para quem joga com a conta original (Microsoft) em outro launcher, como o Prism: o dono do servidor escreve
 * o nick numa linha deste arquivo, na pasta de dados. Quando esse nick chega ao servidor sem ter passado pelo Mirai
 * Launcher, o hasJoined pergunta à Mojang se a conta original com esse nome acabou de entrar. Só a Mojang confirma
 * isso, então ninguém se passa por ele. O jogador recebe o UUID offline de sempre (o da whitelist, e como ele é
 * diferente do UUID da conta original, o jogo dele não manda a chave de chat da Mojang). O Mirai Launcher não registra
 * esses nicks. Linhas com # são comentário; o nick vale com as maiúsculas escritas aqui.
 */
export const MOJANG_FILE = 'contas-mojang.txt'

/**
 * Nicks que clicaram em Jogar sem estar na whitelist, um por linha, na pasta de dados. Quem avisa o dono do servidor
 * lê e apaga o arquivo (no Survival Plus, o discord-liberar.py do repositório do modpack).
 */
export const REQUESTS_FILE = 'pedidos-liberacao.txt'

/**
 * Relatos de erro do jogo mandados pelo launcher (POST /mirai/report), na pasta de dados: <data>_<nick>.zip com os
 * registros e, ao lado, um .json de mesmo nome com quem mandou e o motivo. O .json é gravado por último: quem o vê sabe
 * que o .zip está inteiro. Quem entrega ao dono é o discord-liberar.py, do repositório do modpack.
 */
export const REPORTS_DIR = 'relatos'
const MAX_REPORT_BYTES = 9 * 1024 * 1024
const REPORTS_KEPT = 40
const REPORTS_PER_HOUR = 5
const REPORTS_PER_DAY = 60
/** Campos do relato que o servidor guarda, com o tamanho máximo de cada um. O resto é ignorado. */
const REPORT_FIELDS = { reason: 20, detail: 300, suspect: 80, message: 500, launcher: 20, pack: 20, played: 20, pc: 160 }
/** O launcher pergunta de novo a cada poucos segundos enquanto espera: o pedido do mesmo nick não se repete antes disso. */
const REQUEST_REPEAT_MS = 10 * 60 * 1000
const MOJANG_SESSION_URL = 'https://sessionserver.mojang.com'
const MOJANG_TEXTURE_URL = /^https?:\/\/textures\.minecraft\.net\/texture\/[0-9a-f]{16,128}$/
const MOJANG_TIMEOUT_MS = 5000

function sha256(value: string): Buffer {
  return createHash('sha256').update(value).digest()
}

function safeEqual(a: string, b: string): boolean {
  return timingSafeEqual(sha256(a), sha256(b))
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body)
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(payload) })
  res.end(payload)
}

function sendEmpty(res: ServerResponse, status = 204): void {
  res.writeHead(status)
  res.end()
}

async function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buf = chunk as Buffer
    size += buf.length
    if (size > limit) throw new HttpError(413, 'IllegalArgumentException', 'Request body too large.')
    chunks.push(buf)
  }
  return Buffer.concat(chunks)
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const body = await readBody(req, MAX_BODY_BYTES)
  if (body.length === 0) return undefined
  try {
    return JSON.parse(body.toString('utf8'))
  } catch {
    throw new HttpError(400, 'IllegalArgumentException', 'Invalid JSON.')
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new HttpError(400, 'IllegalArgumentException', 'Invalid request body.')
  }
  return value as Record<string, unknown>
}

/** Como asRecord, mas para dados de fora (Mojang): o que não é objeto vira {}. */
function looseRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

function hostnameOf(hostHeader: string): string {
  if (hostHeader.startsWith('[')) return hostHeader.slice(0, hostHeader.indexOf(']') + 1)
  return hostHeader.split(':')[0]
}

export function createSessionServer(options: SessionServerOptions): SessionServer {
  const textures = new TextureStore(join(options.dataDir, 'textures'))
  const statePath = join(options.dataDir, 'state.json')
  const serverName = options.serverName ?? 'Mirai Session'
  const version = options.version ?? '0.1.0'

  let keys: KeyPair | null = null
  let state: PersistedState = { profiles: {}, tokens: {} }
  const joins = new Map<string, JoinRecord>()
  /** UUID -> hora do último pedido gravado em REQUESTS_FILE. */
  const requests = new Map<string, number>()
  /** Hora e dono de cada relato de erro aceito nas últimas 24 horas. */
  let reports: Array<{ uuid: string; at: number }> = []
  const seenHosts = new Set<string>(['127.0.0.1', 'localhost'])
  let server: Server | null = null
  let boundPort = 0
  let persistTimer: NodeJS.Timeout | null = null

  async function loadState(): Promise<void> {
    try {
      const parsed = JSON.parse(await readFile(statePath, 'utf8')) as Partial<PersistedState>
      state = { profiles: parsed.profiles ?? {}, tokens: parsed.tokens ?? {} }
    } catch {
      state = { profiles: {}, tokens: {} }
    }
  }

  async function persistNow(): Promise<void> {
    if (persistTimer) {
      clearTimeout(persistTimer)
      persistTimer = null
    }
    await mkdir(options.dataDir, { recursive: true })
    const tmp = `${statePath}.tmp`
    await writeFile(tmp, JSON.stringify(state))
    await rename(tmp, statePath)
  }

  function schedulePersist(): void {
    if (persistTimer) return
    persistTimer = setTimeout(() => {
      persistTimer = null
      persistNow().catch(() => undefined)
    }, 500)
  }

  function baseUrlFor(req: IncomingMessage): string {
    if (options.publicHost) return `http://${options.publicHost}:${options.publicPort ?? boundPort}`
    const host = req.headers.host ?? `127.0.0.1:${boundPort}`
    seenHosts.add(hostnameOf(host))
    return `http://${host}`
  }

  function skinDomains(): string[] {
    return options.publicHost ? [options.publicHost] : [...seenHosts]
  }

  function requireKeys(): KeyPair {
    if (!keys) throw new HttpError(503, 'IllegalStateException', 'Server not ready.')
    return keys
  }

  function profileResponse(profile: StoredProfile, baseUrl: string, signed: boolean) {
    const entries: Record<string, unknown> = {}
    const skinUrl = profile.skinHash ? `${baseUrl}/textures/${profile.skinHash}` : profile.skinUrl
    if (skinUrl) entries.SKIN = { url: skinUrl, ...(profile.model === 'slim' ? { metadata: { model: 'slim' } } : {}) }
    const capeUrl = profile.capeHash ? `${baseUrl}/textures/${profile.capeHash}` : profile.capeUrl
    if (capeUrl) entries.CAPE = { url: capeUrl }
    const value = Buffer.from(
      JSON.stringify({
        timestamp: Date.now(),
        profileId: undashedUuid(profile.uuid),
        profileName: profile.name,
        textures: entries
      })
    ).toString('base64')
    const property: Record<string, string> = { name: 'textures', value }
    if (signed) property.signature = signBase64(requireKeys().privateKeyPem, value)
    return { id: undashedUuid(profile.uuid), name: profile.name, properties: [property] }
  }

  function profileByUndashed(id: string): StoredProfile | undefined {
    if (!/^[0-9a-fA-F]{32}$/.test(id)) return undefined
    return state.profiles[dashUuid(id)]
  }

  /** Tira `lowerNick` do arquivo de liberação; true se ele estava lá. */
  async function consumeRelease(lowerNick: string): Promise<boolean> {
    const file = join(options.dataDir, RELEASE_FILE)
    let text: string
    try {
      text = await readFile(file, 'utf8')
    } catch {
      return false
    }
    const lines = text.split(/\r?\n/)
    const rest = lines.filter((line) => line.trim().toLowerCase() !== lowerNick)
    if (rest.length === lines.length) return false
    await writeFile(file, rest.join('\n'))
    return true
  }

  /** O nick como está escrito em contas-mojang.txt, ou undefined se ele não está lá. */
  async function mojangName(lowerNick: string): Promise<string | undefined> {
    let text: string
    try {
      text = await readFile(join(options.dataDir, MOJANG_FILE), 'utf8')
    } catch {
      return undefined
    }
    return text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line && !line.startsWith('#') && isValidNickname(line) && line.toLowerCase() === lowerNick)
  }

  /** Skin, modelo e capa da propriedade textures que a Mojang devolveu (só URLs de textures.minecraft.net). */
  function mojangTextures(properties: unknown): { skinUrl?: string; capeUrl?: string; model: SkinModelName } {
    const out: { skinUrl?: string; capeUrl?: string; model: SkinModelName } = { model: 'classic' }
    const prop = Array.isArray(properties) ? properties.map(looseRecord).find((p) => p.name === 'textures') : undefined
    if (typeof prop?.value !== 'string') return out
    try {
      const tex = looseRecord(looseRecord(JSON.parse(Buffer.from(prop.value, 'base64').toString('utf8'))).textures)
      const skin = looseRecord(tex.SKIN)
      const cape = looseRecord(tex.CAPE)
      if (typeof skin.url === 'string' && MOJANG_TEXTURE_URL.test(skin.url)) {
        out.skinUrl = skin.url
        if (looseRecord(skin.metadata).model === 'slim') out.model = 'slim'
      }
      if (typeof cape.url === 'string' && MOJANG_TEXTURE_URL.test(cape.url)) out.capeUrl = cape.url
    } catch {
      // Sem skin: o jogo mostra a padrão.
    }
    return out
  }

  /**
   * Nick de contas-mojang.txt que entrou sem o Mirai Launcher: a Mojang confirma que a conta original com esse nome
   * fez o join deste serverId. Devolve o perfil local (UUID offline do nick), criado ou atualizado com a skin dela.
   */
  async function joinedViaMojang(username: string, serverId: string): Promise<StoredProfile | undefined> {
    const name = await mojangName(username.toLowerCase())
    if (!name || !serverId) return undefined
    let body: Record<string, unknown>
    try {
      const base = options.mojangSessionUrl ?? MOJANG_SESSION_URL
      const query = `username=${encodeURIComponent(username)}&serverId=${encodeURIComponent(serverId)}`
      const res = await fetch(`${base}/session/minecraft/hasJoined?${query}`, { signal: AbortSignal.timeout(MOJANG_TIMEOUT_MS) })
      if (res.status !== 200) return undefined
      body = looseRecord(await res.json())
    } catch {
      return undefined
    }
    const lower = name.toLowerCase()
    if (typeof body.name !== 'string' || body.name.toLowerCase() !== lower) return undefined

    // O nick é da conta original: perfis de outro launcher com o mesmo nome (e os tokens deles) deixam de valer.
    for (const p of Object.values(state.profiles)) {
      if (p.name.toLowerCase() !== lower || p.mojang) continue
      delete state.profiles[p.uuid]
      for (const [token, owner] of Object.entries(state.tokens)) if (owner === p.uuid) delete state.tokens[token]
    }
    const uuid = offlineUuid(name)
    const profile: StoredProfile = { uuid, name, clientId: '', mojang: true, ...mojangTextures(body.properties), lastSeen: Date.now() }
    state.profiles[uuid] = profile
    schedulePersist()
    return profile
  }

  function pruneJoins(): void {
    const limit = Date.now() - JOIN_TTL_MS
    for (const [key, rec] of joins) if (rec.at < limit) joins.delete(key)
  }

  // ---------- Handlers ----------

  function handleMeta(req: IncomingMessage, res: ServerResponse): void {
    baseUrlFor(req) // registra o host para skinDomains
    sendJson(res, 200, {
      meta: {
        serverName,
        implementationName: 'mirai-session-server',
        implementationVersion: version,
        'feature.non_email_login': true,
        'mirai.passwordRequired': Boolean(options.password)
      },
      skinDomains: skinDomains(),
      signaturePublickey: requireKeys().publicKeyPem
    })
  }

  async function handleRegister(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = asRecord(await readJsonBody(req))
    const nickname = typeof body.nickname === 'string' ? body.nickname : ''
    const clientId = typeof body.clientId === 'string' ? body.clientId : ''
    const model: SkinModelName = body.model === 'slim' ? 'slim' : 'classic'
    const password = typeof body.password === 'string' ? body.password : ''

    if (options.password && !safeEqual(password, options.password)) {
      throw new HttpError(403, 'ForbiddenOperationException', 'Senha da sessão incorreta.')
    }
    if (!isValidNickname(nickname)) {
      throw new HttpError(400, 'IllegalArgumentException', 'Nickname inválido (3-16 letras, números ou _).')
    }
    if (await mojangName(nickname.toLowerCase())) {
      throw new HttpError(409, 'ForbiddenOperationException', `O nickname "${nickname}" já pertence a outro jogador.`)
    }
    if (clientId.length < 8 || clientId.length > 64) {
      throw new HttpError(400, 'IllegalArgumentException', 'clientId inválido.')
    }

    const uuid = offlineUuid(nickname)
    // "Fulano" e "fulano" geram UUIDs diferentes, mas para os jogadores são o mesmo nome: a trava vale para os dois.
    const lower = nickname.toLowerCase()
    const owned = Object.values(state.profiles).filter((p) => p.name.toLowerCase() === lower)
    if (owned.some((p) => p.clientId !== clientId)) {
      if (!(await consumeRelease(lower))) {
        throw new HttpError(409, 'ForbiddenOperationException', `O nickname "${nickname}" já pertence a outro jogador.`)
      }
      // Liberado pelo dono do servidor: o perfil antigo e os tokens dele deixam de valer.
      for (const p of owned) {
        delete state.profiles[p.uuid]
        for (const [token, owner] of Object.entries(state.tokens)) if (owner === p.uuid) delete state.tokens[token]
      }
    }

    const saveTexture = async (base64: unknown, kind: 'skin' | 'cape'): Promise<string | undefined> => {
      if (typeof base64 !== 'string' || base64.length === 0) return undefined
      try {
        return await textures.save(Buffer.from(base64, 'base64'), kind)
      } catch (err) {
        if (err instanceof InvalidSkinError) throw new HttpError(400, 'IllegalArgumentException', err.message)
        throw err
      }
    }
    const skinHash = await saveTexture(body.skinPngBase64, 'skin')
    const capeHash = await saveTexture(body.capePngBase64, 'cape')

    // Um token ativo por perfil.
    for (const [token, owner] of Object.entries(state.tokens)) if (owner === uuid) delete state.tokens[token]
    const accessToken = randomBytes(16).toString('hex')
    state.tokens[accessToken] = uuid
    state.profiles[uuid] = { uuid, name: nickname, skinHash, capeHash, model, clientId, lastSeen: Date.now() }
    schedulePersist()

    sendJson(res, 200, { accessToken, uuid, name: nickname })
  }

  /** Este perfil entra no servidor Minecraft desta máquina? Segue a regra do jogo: whitelist desligada, op ou na lista. */
  async function whitelistAccess(minecraftDir: string, profile: StoredProfile): Promise<ServerAccess> {
    const read = (file: string): Promise<string> => readFile(join(minecraftDir, file), 'utf8')
    const entries = async (file: string): Promise<Record<string, unknown>[]> => (JSON.parse(await read(file)) as unknown[]).map(looseRecord)
    try {
      if (!/^\s*white-list\s*=\s*true\s*$/im.test(await read('server.properties'))) return { status: 'allowed' }
      const whitelist = await entries('whitelist.json')
      const listed = (list: Record<string, unknown>[]): boolean => list.some((e) => e.uuid === profile.uuid)
      if (listed(whitelist) || listed(await entries('ops.json').catch(() => []))) return { status: 'allowed' }
      const lower = profile.name.toLowerCase()
      const other = whitelist.map((e) => e.name).find((name) => typeof name === 'string' && name.toLowerCase() === lower)
      return { status: 'waiting', ...(typeof other === 'string' ? { allowedAs: other } : {}) }
    } catch {
      return { status: 'unknown' } // servidor ainda não montado ou arquivo sendo gravado: o launcher abre o jogo como sempre
    }
  }

  /** O launcher pergunta antes de abrir o jogo. Quem só depende da liberação já fica com o pedido registrado. */
  async function handleAccess(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = asRecord(await readJsonBody(req))
    const uuid = typeof body.accessToken === 'string' ? state.tokens[body.accessToken] : undefined
    const profile = uuid ? state.profiles[uuid] : undefined
    if (!profile) throw new HttpError(403, 'ForbiddenOperationException', 'Invalid token.')

    const access: ServerAccess = options.minecraftDir ? await whitelistAccess(options.minecraftDir, profile) : { status: 'unknown' }
    if (access.status !== 'waiting') requests.delete(profile.uuid)
    else if (!access.allowedAs && Date.now() - (requests.get(profile.uuid) ?? 0) > REQUEST_REPEAT_MS) {
      await appendFile(join(options.dataDir, REQUESTS_FILE), `${profile.name}\n`)
      requests.set(profile.uuid, Date.now())
    }
    sendJson(res, 200, access)
  }

  /** Um jogo fechou com erro. Guarda os registros para o dono do servidor; só no servidor do grupo (com --minecraft). */
  async function handleReport(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!options.minecraftDir) throw new HttpError(404, 'NotFoundException', 'Not found.')
    // Token e limites antes de receber o arquivo.
    const uuid = state.tokens[/^Bearer (\w+)$/.exec(req.headers.authorization ?? '')?.[1] ?? '']
    const profile = uuid ? state.profiles[uuid] : undefined
    if (!profile) throw new HttpError(403, 'ForbiddenOperationException', 'Invalid token.')
    const now = Date.now()
    reports = reports.filter((r) => r.at > now - 24 * 3600_000)
    if (reports.length >= REPORTS_PER_DAY || reports.filter((r) => r.uuid === uuid && r.at > now - 3600_000).length >= REPORTS_PER_HOUR) {
      throw new HttpError(429, 'TooManyRequestsException', 'Too many reports.')
    }
    const slot = { uuid, at: now }
    reports.push(slot)
    try {
      let meta: Record<string, unknown> = {}
      try {
        meta = looseRecord(JSON.parse(Buffer.from(String(req.headers['x-mirai-report'] ?? ''), 'base64').toString('utf8')))
      } catch {
        // Sem os dados, os registros ainda servem.
      }
      const zip = await readBody(req, MAX_REPORT_BYTES)
      if (zip.length < 22 || zip.readUInt32LE(0) !== 0x04034b50) throw new HttpError(400, 'IllegalArgumentException', 'Not a zip file.')

      const dir = join(options.dataDir, REPORTS_DIR)
      await mkdir(dir, { recursive: true })
      const local = new Date(now - new Date(now).getTimezoneOffset() * 60_000).toISOString()
      const name = `${local.slice(0, 10)}_${local.slice(11, 23).replace(/[:.]/g, '')}_${profile.name}`
      const info: Record<string, unknown> = { nick: profile.name, at: now, bytes: zip.length }
      for (const [field, max] of Object.entries(REPORT_FIELDS)) if (typeof meta[field] === 'string') info[field] = meta[field].slice(0, max)
      await writeFile(join(dir, `${name}.zip`), zip)
      await writeFile(join(dir, `${name}.json.tmp`), JSON.stringify(info))
      await rename(join(dir, `${name}.json.tmp`), join(dir, `${name}.json`))
      const saved = (await readdir(dir)).filter((n) => n.endsWith('.zip')).sort()
      for (const old of saved.slice(0, -REPORTS_KEPT)) {
        await rm(join(dir, old), { force: true })
        await rm(join(dir, old.replace(/\.zip$/, '.json')), { force: true })
      }
    } catch (err) {
      reports = reports.filter((r) => r !== slot) // não chegou inteiro: não conta no limite
      throw err
    }
    sendJson(res, 200, { ok: true })
  }

  async function handleJoin(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = asRecord(await readJsonBody(req))
    const accessToken = typeof body.accessToken === 'string' ? body.accessToken : ''
    const selectedProfile = typeof body.selectedProfile === 'string' ? body.selectedProfile : ''
    const serverId = typeof body.serverId === 'string' ? body.serverId : ''

    const uuid = state.tokens[accessToken]
    const profile = uuid ? state.profiles[uuid] : undefined
    if (!profile || !serverId || undashedUuid(profile.uuid) !== undashedUuid(selectedProfile)) {
      throw new HttpError(403, 'ForbiddenOperationException', 'Invalid token.')
    }
    pruneJoins()
    joins.set(serverId, { uuid: profile.uuid, at: Date.now() })
    profile.lastSeen = Date.now()
    schedulePersist()
    sendEmpty(res, 204)
  }

  async function handleHasJoined(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const username = url.searchParams.get('username') ?? ''
    const serverId = url.searchParams.get('serverId') ?? ''
    const record = joins.get(serverId)
    const profile = record ? state.profiles[record.uuid] : undefined
    if (!record) {
      const viaMojang = await joinedViaMojang(username, serverId)
      if (viaMojang) sendJson(res, 200, profileResponse(viaMojang, baseUrlFor(req), true))
      else sendEmpty(res, 204)
      return
    }
    if (!profile || profile.name.toLowerCase() !== username.toLowerCase()) {
      sendEmpty(res, 204)
      return
    }
    joins.delete(serverId)
    profile.lastSeen = Date.now()
    sendJson(res, 200, profileResponse(profile, baseUrlFor(req), true))
  }

  function handleProfile(req: IncomingMessage, res: ServerResponse, url: URL, id: string): void {
    const profile = profileByUndashed(id)
    if (!profile) {
      sendEmpty(res, 204)
      return
    }
    // Por padrão `unsigned` é true; o cliente do Minecraft pede unsigned=false para validar a assinatura.
    const signed = url.searchParams.get('unsigned') === 'false'
    sendJson(res, 200, profileResponse(profile, baseUrlFor(req), signed))
  }

  async function handleProfileSearch(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await readJsonBody(req)
    if (!Array.isArray(body)) throw new HttpError(400, 'IllegalArgumentException', 'Expected an array of names.')
    const wanted = new Set(body.filter((n): n is string => typeof n === 'string').map((n) => n.toLowerCase()))
    const found = Object.values(state.profiles)
      .filter((p) => wanted.has(p.name.toLowerCase()))
      .map((p) => ({ id: undashedUuid(p.uuid), name: p.name }))
    sendJson(res, 200, found)
  }

  async function handleTexture(res: ServerResponse, hash: string): Promise<void> {
    const png = await textures.read(hash)
    if (!png) throw new HttpError(404, 'NotFoundException', 'Texture not found.')
    res.writeHead(200, {
      'Content-Type': 'image/png',
      'Content-Length': png.length,
      'Cache-Control': 'public, max-age=31536000, immutable'
    })
    res.end(png)
  }

  /**
   * Perfil no formato CustomSkinAPI do mod CustomSkinLoader (raiz /csl/): quem joga sem o authlib-injector, como numa
   * conta original no Prism, enxerga as skins dos jogadores do Mirai Launcher com esse mod. As texturas ficam em
   * /csl/textures/<hash>. Sem skin nem capa aqui, responde 404 e o mod passa para a próxima fonte (a Mojang).
   */
  function handleCslProfile(res: ServerResponse, nick: string): void {
    const lower = nick.toLowerCase()
    const profile = Object.values(state.profiles).find((p) => p.name.toLowerCase() === lower)
    if (!profile || (!profile.skinHash && !profile.capeHash)) throw new HttpError(404, 'NotFoundException', 'Profile not found.')
    sendJson(res, 200, {
      username: profile.name,
      ...(profile.skinHash ? { skins: { [profile.model === 'slim' ? 'slim' : 'default']: profile.skinHash } } : {}),
      ...(profile.capeHash ? { cape: profile.capeHash } : {})
    })
  }

  /** Cabeça do jogador (rosto + chapéu) em PNG 128x128, por UUID (com ou sem traços) ou nick. Usada como avatar no Discord. */
  async function handleHead(res: ServerResponse, id: string): Promise<void> {
    const key = id.replace(/\.png$/i, '')
    const profile =
      profileByUndashed(key) ??
      state.profiles[key.toLowerCase()] ??
      Object.values(state.profiles).find((p) => p.name.toLowerCase() === key.toLowerCase())
    let skin = profile?.skinHash ? await textures.read(profile.skinHash) : null
    if (!skin && profile?.skinUrl && MOJANG_TEXTURE_URL.test(profile.skinUrl)) {
      try {
        const remote = await fetch(profile.skinUrl, { signal: AbortSignal.timeout(MOJANG_TIMEOUT_MS) })
        if (remote.ok) skin = Buffer.from(await remote.arrayBuffer())
      } catch {
        skin = null
      }
    }
    if (!skin) {
      res.writeHead(302, { Location: DEFAULT_HEAD_URL, 'Cache-Control': 'public, max-age=300' })
      res.end()
      return
    }
    const png = renderHead(skin)
    res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': png.length, 'Cache-Control': 'public, max-age=600' })
    res.end(png)
  }

  async function handleTokenCheck(req: IncomingMessage, res: ServerResponse, mode: 'validate' | 'refresh' | 'invalidate'): Promise<void> {
    const body = asRecord(await readJsonBody(req))
    const token = typeof body.accessToken === 'string' ? body.accessToken : ''
    const uuid = state.tokens[token]
    const profile = uuid ? state.profiles[uuid] : undefined
    if (mode === 'invalidate') {
      delete state.tokens[token]
      schedulePersist()
      sendEmpty(res, 204)
      return
    }
    if (!profile) throw new HttpError(403, 'ForbiddenOperationException', 'Invalid token.')
    if (mode === 'validate') {
      sendEmpty(res, 204)
      return
    }
    const selected = { id: undashedUuid(profile.uuid), name: profile.name }
    sendJson(res, 200, {
      accessToken: token,
      clientToken: typeof body.clientToken === 'string' ? body.clientToken : '',
      selectedProfile: selected
    })
  }

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const raw = req.url ?? '/'
    const queryAt = raw.indexOf('?')
    // Barras repetidas são juntadas antes de interpretar ("//x" viraria um host).
    const rawPath = (queryAt < 0 ? raw : raw.slice(0, queryAt)).replace(/\/{2,}/g, '/')
    const url = new URL(rawPath + (queryAt < 0 ? '' : raw.slice(queryAt)), 'http://placeholder')
    // O URL resolve "..", "%2e%2e" e "\" no caminho. Um proxy que só repassa um prefixo (o Tailscale Funnel em
    // /cabecas -> /mirai/head) viraria porta para a API inteira: caminho que muda ao ser resolvido é recusado.
    if (url.pathname !== rawPath) throw new HttpError(400, 'IllegalArgumentException', 'Invalid path.')
    const path = url.pathname
    const method = req.method ?? 'GET'
    const key = `${method} ${path}`

    switch (key) {
      case 'GET /':
        return handleMeta(req, res)
      case 'GET /mirai/info':
        return sendJson(res, 200, { name: serverName, version, passwordRequired: Boolean(options.password) })
      case 'POST /mirai/register':
        return handleRegister(req, res)
      case 'POST /mirai/access':
        return handleAccess(req, res)
      case 'POST /mirai/report':
        return handleReport(req, res)
      case 'POST /sessionserver/session/minecraft/join':
        return handleJoin(req, res)
      case 'GET /sessionserver/session/minecraft/hasJoined':
        return handleHasJoined(req, res, url)
      case 'POST /api/profiles/minecraft':
        return handleProfileSearch(req, res)
      // Sem /authserver/authenticate: ele dava token só pelo nick (qualquer um entrava como qualquer jogador).
      // O token sai apenas de /mirai/register, que confere o clientId dono do nick.
      case 'POST /authserver/validate':
        return handleTokenCheck(req, res, 'validate')
      case 'POST /authserver/refresh':
        return handleTokenCheck(req, res, 'refresh')
      case 'POST /authserver/invalidate':
      case 'POST /authserver/signout':
        return handleTokenCheck(req, res, 'invalidate')
    }

    const profileMatch = /^\/sessionserver\/session\/minecraft\/profile\/([^/]+)$/.exec(path)
    if (method === 'GET' && profileMatch) return handleProfile(req, res, url, profileMatch[1])

    const textureMatch = /^\/textures\/([^/]+)$/.exec(path)
    if (method === 'GET' && textureMatch) return handleTexture(res, textureMatch[1])

    const headMatch = /^\/mirai\/head\/([^/]+)$/.exec(path)
    if (method === 'GET' && headMatch) return handleHead(res, headMatch[1])

    const cslTextureMatch = /^\/csl\/textures\/([^/]+)$/.exec(path)
    if (method === 'GET' && cslTextureMatch) return handleTexture(res, cslTextureMatch[1])

    const cslProfileMatch = /^\/csl\/([A-Za-z0-9_]{1,16})\.json$/.exec(path)
    if (method === 'GET' && cslProfileMatch) return handleCslProfile(res, cslProfileMatch[1])

    throw new HttpError(404, 'NotFoundException', 'Not found.')
  }

  function onRequest(req: IncomingMessage, res: ServerResponse): void {
    if (options.log) {
      const path = (req.url ?? '/').split('?')[0]
      res.once('finish', () => options.log?.(`${req.method} ${path} -> ${res.statusCode}`))
    }
    route(req, res).catch((err: unknown) => {
      if (res.headersSent) {
        res.destroy()
        return
      }
      if (err instanceof HttpError) {
        sendJson(res, err.status, { error: err.error, errorMessage: err.message })
        return
      }
      sendJson(res, 500, { error: 'InternalServerError', errorMessage: 'Internal error.' })
    })
  }

  return {
    get publicKeyPem() {
      return keys?.publicKeyPem ?? ''
    },
    get port() {
      return boundPort
    },
    apiRoot(hostOverride?: string): string {
      const host = hostOverride ?? options.publicHost ?? '127.0.0.1'
      return `http://${host}:${options.publicPort ?? boundPort}`
    },
    async start() {
      if (server) return { port: boundPort }
      await mkdir(options.dataDir, { recursive: true })
      keys = await loadOrCreateKeys(join(options.dataDir, 'keys'))
      await loadState()

      const created = createServer(onRequest)
      await new Promise<void>((resolve, reject) => {
        created.once('error', reject)
        created.listen(options.port ?? 0, options.host ?? '127.0.0.1', () => {
          created.off('error', reject)
          resolve()
        })
      })
      server = created
      boundPort = (created.address() as AddressInfo).port
      return { port: boundPort }
    },
    async stop() {
      const current = server
      server = null
      if (current) {
        current.closeAllConnections()
        await new Promise<void>((resolve) => current.close(() => resolve()))
      }
      await persistNow().catch(() => undefined)
    }
  }
}
