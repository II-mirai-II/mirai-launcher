import { createPublicKey, createVerify, randomUUID } from 'node:crypto'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer, request as httpRequest, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildZip } from '../src/main/zip-write'
import { createSessionServer, MOJANG_FILE, RELEASE_FILE, REPORTS_DIR, REQUESTS_FILE, type SessionServer } from '../src/session-server/server'
import { offlineUuid, undashedUuid } from '../src/shared/uuid'
import { makePng } from './helpers'

let dir: string
let server: SessionServer
let root: string

async function post(path: string, body: unknown): Promise<Response> {
  return fetch(`${root}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
}

async function register(nickname: string, clientId: string, extra: Record<string, unknown> = {}) {
  return post('/mirai/register', { nickname, clientId, ...extra })
}

function verifySignature(publicKeyPem: string, value: string, signature: string): boolean {
  const verifier = createVerify('RSA-SHA1')
  verifier.update(value, 'utf8')
  return verifier.verify(createPublicKey(publicKeyPem), signature, 'base64')
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'mirai-session-'))
  server = createSessionServer({ dataDir: dir, host: '127.0.0.1', port: 0, publicHost: '192.168.1.50', publicPort: 25585 })
  const { port } = await server.start()
  root = `http://127.0.0.1:${port}`
}, 60_000)

afterAll(async () => {
  await server.stop()
  await rm(dir, { recursive: true, force: true })
})

describe('metadados', () => {
  it('expõe chave pública e skinDomains do publicHost', async () => {
    const meta = (await (await fetch(`${root}/`)).json()) as {
      meta: { implementationName: string }
      skinDomains: string[]
      signaturePublickey: string
    }
    expect(meta.meta.implementationName).toBe('mirai-session-server')
    expect(meta.skinDomains).toEqual(['192.168.1.50'])
    expect(meta.signaturePublickey).toContain('BEGIN PUBLIC KEY')
  })
})

describe('fluxo register -> join -> hasJoined', () => {
  const skin = makePng(64, 64)

  it('entrega perfil com textures assinada e URL pública alcançável pelos outros jogadores', async () => {
    const res = await register('Alice', 'client-alice-0001', { skinPngBase64: skin.toString('base64'), model: 'slim' })
    expect(res.status).toBe(200)
    const { accessToken, uuid } = (await res.json()) as { accessToken: string; uuid: string }
    expect(uuid).toBe(offlineUuid('Alice'))

    const joinRes = await post('/sessionserver/session/minecraft/join', {
      accessToken,
      selectedProfile: undashedUuid(uuid),
      serverId: 'abc123'
    })
    expect(joinRes.status).toBe(204)

    const has = await fetch(`${root}/sessionserver/session/minecraft/hasJoined?username=Alice&serverId=abc123`)
    expect(has.status).toBe(200)
    const profile = (await has.json()) as { id: string; name: string; properties: { name: string; value: string; signature: string }[] }
    expect(profile.id).toBe(undashedUuid(uuid))
    expect(profile.name).toBe('Alice')

    const prop = profile.properties[0]
    expect(prop.name).toBe('textures')
    expect(verifySignature(server.publicKeyPem, prop.value, prop.signature)).toBe(true)

    const textures = JSON.parse(Buffer.from(prop.value, 'base64').toString('utf8')) as {
      profileName: string
      textures: { SKIN: { url: string; metadata?: { model: string } } }
    }
    expect(textures.profileName).toBe('Alice')
    expect(textures.textures.SKIN.metadata).toEqual({ model: 'slim' })
    expect(textures.textures.SKIN.url).toMatch(/^http:\/\/192\.168\.1\.50:25585\/textures\/[a-f0-9]{64}$/)

    // A textura é servida pelo servidor (trocando o host público pelo endereço local do teste).
    const hash = textures.textures.SKIN.url.split('/').pop()
    const png = await fetch(`${root}/textures/${hash}`)
    expect(png.status).toBe(200)
    expect(png.headers.get('content-type')).toBe('image/png')
    expect(Buffer.from(await png.arrayBuffer()).equals(skin)).toBe(true)
  })

  it('hasJoined só vale uma vez e exige o mesmo username', async () => {
    const reg = (await (await register('Bob', 'client-bob-00001')).json()) as { accessToken: string; uuid: string }
    await post('/sessionserver/session/minecraft/join', { accessToken: reg.accessToken, selectedProfile: undashedUuid(reg.uuid), serverId: 'srv-1' })

    const wrong = await fetch(`${root}/sessionserver/session/minecraft/hasJoined?username=Eve&serverId=srv-1`)
    expect(wrong.status).toBe(204)
    const ok = await fetch(`${root}/sessionserver/session/minecraft/hasJoined?username=bob&serverId=srv-1`)
    expect(ok.status).toBe(200)
    const again = await fetch(`${root}/sessionserver/session/minecraft/hasJoined?username=Bob&serverId=srv-1`)
    expect(again.status).toBe(204)
  })

  it('join com token inválido é recusado', async () => {
    const res = await post('/sessionserver/session/minecraft/join', { accessToken: 'nope', selectedProfile: 'x', serverId: 'y' })
    expect(res.status).toBe(403)
  })

  it('perfil por UUID: assina só com unsigned=false', async () => {
    const id = undashedUuid(offlineUuid('Alice'))
    const unsigned = (await (await fetch(`${root}/sessionserver/session/minecraft/profile/${id}`)).json()) as {
      properties: { signature?: string }[]
    }
    expect(unsigned.properties[0].signature).toBeUndefined()
    const signed = (await (await fetch(`${root}/sessionserver/session/minecraft/profile/${id}?unsigned=false`)).json()) as {
      properties: { signature?: string }[]
    }
    expect(signed.properties[0].signature).toBeTruthy()
    expect((await fetch(`${root}/sessionserver/session/minecraft/profile/${'0'.repeat(32)}`)).status).toBe(204)
  })

  it('busca de perfis por nome', async () => {
    const res = await post('/api/profiles/minecraft', ['alice', 'ninguem'])
    expect(await res.json()).toEqual([{ id: undashedUuid(offlineUuid('Alice')), name: 'Alice' }])
  })
})

describe('regras de registro', () => {
  it('recusa nick em uso por outro cliente, mas permite o mesmo cliente', async () => {
    expect((await register('Carol', 'client-carol-001')).status).toBe(200)
    expect((await register('Carol', 'client-carol-001')).status).toBe(200)
    const intruso = await register('Carol', 'client-intruso-1')
    expect(intruso.status).toBe(409)
    // A trava não depende de maiúsculas ("carol" geraria outro UUID com o mesmo nome na tela).
    expect((await register('carol', 'client-intruso-1')).status).toBe(409)
  })

  it('a trava do nick não expira: só o dono do servidor libera, pelo arquivo de liberação', async () => {
    const dono = (await (await register('Frank', 'client-frank-001')).json()) as { accessToken: string }
    expect((await register('Frank', 'client-frank-pc2')).status).toBe(409)

    await writeFile(join(dir, RELEASE_FILE), 'outro\nfrank\n')
    const novo = await register('Frank', 'client-frank-pc2')
    expect(novo.status).toBe(200)
    // O token do launcher antigo deixa de valer, a linha sai do arquivo e o nick fica com o launcher novo.
    expect((await post('/authserver/validate', { accessToken: dono.accessToken })).status).toBe(403)
    expect(await readFile(join(dir, RELEASE_FILE), 'utf8')).toBe('outro\n')
    expect((await register('Frank', 'client-frank-001')).status).toBe(409)
  })

  it('não há /authserver/authenticate: o nick sozinho não dá token', async () => {
    await register('Grace', 'client-grace-001')
    const res = await post('/authserver/authenticate', { username: 'Grace', password: '' })
    expect(res.status).toBe(404)
  })

  it('recusa caminho com "..", "%2e%2e" ou "\\" (um proxy de /mirai/head não alcança o resto da API)', async () => {
    const { port } = new URL(root)
    const rawGet = (path: string): Promise<number> =>
      new Promise((resolveStatus, reject) => {
        const req = httpRequest({ host: '127.0.0.1', port, path, method: 'GET' }, (res) => {
          res.resume()
          resolveStatus(res.statusCode ?? 0)
        })
        req.on('error', reject)
        req.end()
      })
    for (const path of ['/mirai/head/../info', '/mirai/head/%2e%2e/info', '/mirai/head/%2E%2e/info', '/mirai/head/..\\info', '/mirai/./info']) {
      expect(await rawGet(path)).toBe(400)
    }
    expect(await rawGet('/mirai/info')).toBe(200)
    expect(await rawGet('//mirai//info?x=1')).toBe(200)
  })

  it('valida nick, clientId e skin', async () => {
    expect((await register('x', 'client-valid-001')).status).toBe(400)
    expect((await register('Dave', 'curto')).status).toBe(400)
    const wrongSize = await register('Dave', 'client-dave-0001', { skinPngBase64: makePng(32, 32).toString('base64') })
    expect(wrongSize.status).toBe(400)
    const notPng = await register('Dave', 'client-dave-0001', { skinPngBase64: Buffer.from('texto qualquer').toString('base64') })
    expect(notPng.status).toBe(400)
  })

  it('aceita skin 64x32 (formato antigo)', async () => {
    expect((await register('Erin', randomUUID(), { skinPngBase64: makePng(64, 32).toString('base64') })).status).toBe(200)
  })

  it('cabeça do jogador por UUID ou nick; sem skin, redireciona para a padrão', async () => {
    await register('Cabeca', 'client-cabeca-001', { skinPngBase64: makePng(64, 64).toString('base64') })
    for (const id of [undashedUuid(offlineUuid('Cabeca')), offlineUuid('Cabeca'), 'cabeca.png']) {
      const res = await fetch(`${root}/mirai/head/${id}`)
      expect(res.status).toBe(200)
      expect(res.headers.get('content-type')).toBe('image/png')
      const png = Buffer.from(await res.arrayBuffer())
      expect(png.readUInt32BE(16)).toBe(128) // largura no IHDR
    }
    await register('SemSkin', 'client-semskin-01')
    const fallback = await fetch(`${root}/mirai/head/SemSkin`, { redirect: 'manual' })
    expect(fallback.status).toBe(302)
    expect(fallback.headers.get('location')).toContain('MHF_Steve')
  })

  it('rota desconhecida devolve 404 no formato Yggdrasil', async () => {
    const res = await fetch(`${root}/nao-existe`)
    expect(res.status).toBe(404)
    expect(await res.json()).toMatchObject({ error: 'NotFoundException' })
  })
})

describe('contas originais (contas-mojang.txt): a Mojang confirma quem entra por outro launcher', () => {
  const SKIN = 'http://textures.minecraft.net/texture/3b60a1f6d562f52aaebbf1434f1de147933a3affe0e764fa49ea057536623cd3'
  const responses = new Map<string, { status: number; body: unknown }>()
  const asked: string[] = []
  let fake: Server
  let mdir: string
  let msrv: SessionServer
  let mroot: string

  const texturesValue = (skin: string, slim: boolean) =>
    Buffer.from(JSON.stringify({ textures: { SKIN: { url: skin, ...(slim ? { metadata: { model: 'slim' } } : {}) } } })).toString('base64')
  const mojang = (name: string, skin = SKIN, slim = false) => ({
    status: 200,
    body: { id: 'f'.repeat(32), name, properties: [{ name: 'textures', value: texturesValue(skin, slim), signature: 'assinatura-da-mojang' }] }
  })
  const hasJoined = (username: string, serverId: string) =>
    fetch(`${mroot}/sessionserver/session/minecraft/hasJoined?username=${username}&serverId=${serverId}`)
  type Profile = { id: string; name: string; properties: { name: string; value: string; signature: string }[] }
  const texturesOf = (p: Profile) =>
    JSON.parse(Buffer.from(p.properties[0].value, 'base64').toString('utf8')) as {
      profileId: string
      textures: { SKIN?: { url: string; metadata?: { model: string } }; CAPE?: unknown }
    }

  beforeAll(async () => {
    fake = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://mojang')
      asked.push(url.searchParams.get('username') ?? '')
      const answer = url.pathname === '/session/minecraft/hasJoined' ? responses.get(url.searchParams.get('serverId') ?? '') : undefined
      if (!answer) {
        res.writeHead(204)
        res.end()
        return
      }
      res.writeHead(answer.status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(answer.body))
    })
    await new Promise<void>((resolve) => fake.listen(0, '127.0.0.1', resolve))
    mdir = await mkdtemp(join(tmpdir(), 'mirai-session-mojang-'))
    await writeFile(join(mdir, MOJANG_FILE), '# contas originais\nOriginalMC\n')
    msrv = createSessionServer({
      dataDir: mdir,
      port: 0,
      publicHost: '192.168.1.50',
      publicPort: 25585,
      mojangSessionUrl: `http://127.0.0.1:${(fake.address() as AddressInfo).port}`
    })
    mroot = `http://127.0.0.1:${(await msrv.start()).port}`
  }, 60_000)

  afterAll(async () => {
    await msrv.stop()
    await new Promise<void>((resolve) => fake.close(() => resolve()))
    await rm(mdir, { recursive: true, force: true })
  })

  it('confirmado pela Mojang: entra com o UUID offline do nick (o da whitelist) e a skin original, assinada por nós', async () => {
    responses.set('srv-m1', mojang('originalmc', SKIN, true))
    const res = await hasJoined('OriginalMC', 'srv-m1')
    expect(res.status).toBe(200)
    const profile = (await res.json()) as Profile
    expect(profile.id).toBe(undashedUuid(offlineUuid('OriginalMC')))
    expect(profile.name).toBe('OriginalMC')
    const prop = profile.properties[0]
    expect(verifySignature(msrv.publicKeyPem, prop.value, prop.signature)).toBe(true)
    const tex = texturesOf(profile)
    expect(tex.profileId).toBe(profile.id)
    expect(tex.textures.SKIN).toEqual({ url: SKIN, metadata: { model: 'slim' } })
    expect(tex.textures.CAPE).toBeUndefined()
  })

  it('sem a confirmação da Mojang, não entra', async () => {
    expect((await hasJoined('OriginalMC', 'srv-nada')).status).toBe(204)
  })

  it('nick fora da lista nem consulta a Mojang', async () => {
    asked.length = 0
    responses.set('srv-m2', mojang('Outro'))
    expect((await hasJoined('Outro', 'srv-m2')).status).toBe(204)
    expect(asked).toEqual([])
  })

  it('recusa resposta da Mojang com outro nome, e ignora skin fora de textures.minecraft.net', async () => {
    responses.set('srv-m3', mojang('Fulano'))
    expect((await hasJoined('OriginalMC', 'srv-m3')).status).toBe(204)
    responses.set('srv-m4', mojang('OriginalMC', 'http://exemplo.com/texture/abc'))
    const res = await hasJoined('OriginalMC', 'srv-m4')
    expect(res.status).toBe(200)
    expect(texturesOf((await res.json()) as Profile).textures.SKIN).toBeUndefined()
  })

  it('a conta original não aparece no /csl/ (o CustomSkinLoader dela busca a skin na Mojang)', async () => {
    expect((await fetch(`${mroot}/csl/OriginalMC.json`)).status).toBe(404)
  })

  it('o Mirai Launcher não registra o nick de uma conta original', async () => {
    const res = await fetch(`${mroot}/mirai/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nickname: 'originalmc', clientId: 'client-intruso-9' })
    })
    expect(res.status).toBe(409)
  })
})

describe('capa', () => {
  const cape = makePng(64, 32, [20, 120, 200, 255])

  async function textures(nick: string): Promise<Record<string, { url: string }>> {
    const id = undashedUuid(offlineUuid(nick))
    const profile = (await (await fetch(`${root}/sessionserver/session/minecraft/profile/${id}`)).json()) as {
      properties: { value: string }[]
    }
    return (JSON.parse(Buffer.from(profile.properties[0].value, 'base64').toString('utf8')) as { textures: Record<string, { url: string }> }).textures
  }

  it('publica CAPE no perfil e serve o PNG enviado', async () => {
    expect((await register('Hugo', 'client-hugo-0001', { capePngBase64: cape.toString('base64') })).status).toBe(200)
    const found = await textures('Hugo')
    expect(found.CAPE.url).toMatch(/^http:\/\/192\.168\.1\.50:25585\/textures\/[a-f0-9]{64}$/)
    expect(found.SKIN).toBeUndefined()
    const png = await fetch(`${root}/textures/${found.CAPE.url.split('/').pop()}`)
    expect(png.status).toBe(200)
    expect(Buffer.from(await png.arrayBuffer()).equals(cape)).toBe(true)
  })

  it('sem capa no registro, o perfil não tem CAPE (e registrar de novo remove a capa)', async () => {
    expect((await register('Iris', 'client-iris-0001', { capePngBase64: cape.toString('base64') })).status).toBe(200)
    expect((await textures('Iris')).CAPE).toBeDefined()
    expect((await register('Iris', 'client-iris-0001')).status).toBe(200)
    expect((await textures('Iris')).CAPE).toBeUndefined()
  })

  it('perfil e texturas no formato CustomSkinAPI (/csl/), para o mod CustomSkinLoader', async () => {
    const skin = makePng(64, 64)
    const cape = makePng(64, 32)
    await register('Lia', 'client-lia-00001', { skinPngBase64: skin.toString('base64'), capePngBase64: cape.toString('base64'), model: 'slim' })
    const res = await fetch(`${root}/csl/lia.json`)
    expect(res.status).toBe(200)
    const body = (await res.json()) as { username: string; skins: Record<string, string>; cape: string }
    expect(body.username).toBe('Lia')
    expect(Object.keys(body.skins)).toEqual(['slim'])
    const png = await fetch(`${root}/csl/textures/${body.skins.slim}`)
    expect(Buffer.from(await png.arrayBuffer()).equals(skin)).toBe(true)
    expect(Buffer.from(await (await fetch(`${root}/csl/textures/${body.cape}`)).arrayBuffer()).equals(cape)).toBe(true)

    await register('Theo', 'client-theo-0001', { skinPngBase64: skin.toString('base64') })
    expect(((await (await fetch(`${root}/csl/Theo.json`)).json()) as { skins: Record<string, string> }).skins.default).toBeTruthy()
    // Sem perfil (ou sem skin nem capa): 404, e o mod passa para a próxima fonte.
    expect((await fetch(`${root}/csl/Ninguem.json`)).status).toBe(404)
  })

  it('recusa capa com tamanho errado ou que não é PNG', async () => {
    expect((await register('Hugo', 'client-hugo-0001', { capePngBase64: makePng(64, 64).toString('base64') })).status).toBe(400)
    expect((await register('Hugo', 'client-hugo-0001', { capePngBase64: Buffer.from('texto qualquer').toString('base64') })).status).toBe(400)
  })
})

describe('senha da sessão', () => {
  it('exige a senha em /mirai/register', async () => {
    const protectedDir = await mkdtemp(join(tmpdir(), 'mirai-session-pw-'))
    const secured = createSessionServer({ dataDir: protectedDir, port: 0, password: 'segredo', publicHost: '127.0.0.1' })
    const { port } = await secured.start()
    try {
      const body = { nickname: 'Frank', clientId: 'client-frank-001' }
      const send = (extra: object) =>
        fetch(`http://127.0.0.1:${port}/mirai/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...body, ...extra })
        })
      expect((await send({})).status).toBe(403)
      expect((await send({ password: 'errada' })).status).toBe(403)
      expect((await send({ password: 'segredo' })).status).toBe(200)
      const info = (await (await fetch(`http://127.0.0.1:${port}/mirai/info`)).json()) as { passwordRequired: boolean }
      expect(info.passwordRequired).toBe(true)
    } finally {
      await secured.stop()
      await rm(protectedDir, { recursive: true, force: true })
    }
  }, 60_000)
})

describe('whitelist (/mirai/access): o launcher sabe antes de abrir o jogo', () => {
  let base: string
  let mc: string
  let srv: SessionServer
  let url: string
  const uuid = (name: string) => ({ uuid: offlineUuid(name), name })
  const write = (file: string, data: unknown) => writeFile(join(mc, file), typeof data === 'string' ? data : JSON.stringify(data))
  const send = (path: string, body: unknown) =>
    fetch(`${url}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const tokenOf = async (nickname: string): Promise<string> =>
    ((await (await send('/mirai/register', { nickname, clientId: `client-${nickname}-0001` })).json()) as { accessToken: string }).accessToken
  const access = async (accessToken: string) => (await send('/mirai/access', { accessToken })).json()
  const requested = () => readFile(join(base, REQUESTS_FILE), 'utf8').catch(() => '')

  beforeAll(async () => {
    base = await mkdtemp(join(tmpdir(), 'mirai-session-wl-'))
    mc = await mkdtemp(join(tmpdir(), 'mirai-mc-'))
    await write('server.properties', 'motd=oi\r\nwhite-list=true\r\n')
    await write('whitelist.json', [uuid('Liberada'), uuid('destru')])
    await write('ops.json', [uuid('Chefe')])
    srv = createSessionServer({ dataDir: base, port: 0, minecraftDir: mc })
    url = `http://127.0.0.1:${(await srv.start()).port}`
  }, 60_000)
  afterAll(async () => {
    await srv.stop()
    await rm(base, { recursive: true, force: true })
    await rm(mc, { recursive: true, force: true })
  })

  it('na lista ou op: liberado, sem pedido', async () => {
    expect(await access(await tokenOf('Liberada'))).toEqual({ status: 'allowed' })
    expect(await access(await tokenOf('Chefe'))).toEqual({ status: 'allowed' })
    expect(await requested()).toBe('')
  })

  it('fora da lista: espera, com um pedido só por mais que pergunte, e libera assim que entra na lista', async () => {
    const token = await tokenOf('Novato')
    for (let i = 0; i < 3; i++) expect(await access(token)).toEqual({ status: 'waiting' })
    expect(await requested()).toBe('Novato\n')
    await write('whitelist.json', [uuid('Liberada'), uuid('destru'), uuid('Novato')])
    expect(await access(token)).toEqual({ status: 'allowed' })
  })

  it('liberado com outras maiúsculas: diz qual é o nick e não gera pedido', async () => {
    const before = await requested()
    expect(await access(await tokenOf('Destru'))).toEqual({ status: 'waiting', allowedAs: 'destru' })
    expect(await requested()).toBe(before)
  })

  it('token inválido é recusado', async () => {
    expect((await send('/mirai/access', { accessToken: 'nao-existe' })).status).toBe(403)
  })

  it('lista ilegível: não sabe; whitelist desligada: todos entram', async () => {
    const token = await tokenOf('Outro')
    await write('whitelist.json', '[{"uuid":')
    expect(await access(token)).toEqual({ status: 'unknown' })
    await write('server.properties', 'white-list=false\n')
    expect(await access(token)).toEqual({ status: 'allowed' })
  })

  it('sem a pasta do Minecraft (solo, LAN): não sabe', async () => {
    const res = await register('SemPasta', 'client-sempasta-01')
    const { accessToken } = (await res.json()) as { accessToken: string }
    expect(await (await post('/mirai/access', { accessToken })).json()).toEqual({ status: 'unknown' })
  })
})

describe('relatos de erro do jogo (/mirai/report)', () => {
  let base: string
  let srv: SessionServer
  let url: string
  const zip = buildZip([{ name: 'resumo.txt', data: Buffer.from('oi') }])
  const tokenOf = async (nickname: string): Promise<string> => {
    const res = await fetch(`${url}/mirai/register`, { method: 'POST', body: JSON.stringify({ nickname, clientId: `client-${nickname}-0001` }) })
    return ((await res.json()) as { accessToken: string }).accessToken
  }
  const report = (token: string, body: Buffer = zip, meta: unknown = {}) =>
    fetch(`${url}/mirai/report`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'X-Mirai-Report': Buffer.from(JSON.stringify(meta)).toString('base64') },
      body: new Uint8Array(body)
    })
  const saved = async (): Promise<string[]> => (await readdir(join(base, REPORTS_DIR)).catch(() => [] as string[])).sort()

  beforeAll(async () => {
    base = await mkdtemp(join(tmpdir(), 'mirai-session-rel-'))
    srv = createSessionServer({ dataDir: base, port: 0, minecraftDir: base })
    url = `http://127.0.0.1:${(await srv.start()).port}`
  }, 60_000)
  afterAll(async () => {
    await srv.stop()
    await rm(base, { recursive: true, force: true })
  })

  it('guarda o .zip e quem mandou, só com os campos conhecidos e sem passar do tamanho', async () => {
    const res = await report(await tokenOf('Caiu'), zip, { reason: 'report', message: 'ç'.repeat(900), nick: 'Outro', bytes: 'x', lixo: 'y' })
    expect(res.status).toBe(200)
    const [json, file] = await saved()
    expect(file).toMatch(/^\d{4}-\d\d-\d\d_\d{9}_Caiu\.zip$/)
    expect(await readFile(join(base, REPORTS_DIR, file))).toEqual(zip)
    expect(JSON.parse(await readFile(join(base, REPORTS_DIR, json), 'utf8'))).toEqual({ nick: 'Caiu', at: expect.any(Number), bytes: zip.length, reason: 'report', message: 'ç'.repeat(500) })
  })

  it('recusa quem não tem token, o que não é zip e o que passa do tamanho', async () => {
    const before = await saved()
    expect((await report('nao-existe')).status).toBe(403)
    const token = await tokenOf('Curioso')
    expect((await report(token, Buffer.alloc(100, 65))).status).toBe(400)
    expect((await report(token, Buffer.concat([zip, Buffer.alloc(9 * 1024 * 1024)]))).status).toBe(413)
    expect(await saved()).toEqual(before)
  })

  it('cinco por hora de cada jogador, e o que foi recusado não conta', async () => {
    const token = await tokenOf('Insistente')
    await report(token, Buffer.alloc(100, 65))
    for (let i = 0; i < 5; i++) expect((await report(token)).status).toBe(200)
    expect((await report(token)).status).toBe(429)
    expect((await report(await tokenOf('Vizinho'))).status).toBe(200)
  })

  it('no launcher de cada um (solo, LAN) não existe', async () => {
    expect((await fetch(`${root}/mirai/report`, { method: 'POST', body: new Uint8Array(zip) })).status).toBe(404)
  })
})

describe('persistência', () => {
  it('mantém perfis e a mesma chave após reiniciar', async () => {
    const persistDir = await mkdtemp(join(tmpdir(), 'mirai-session-persist-'))
    const first = createSessionServer({ dataDir: persistDir, port: 0 })
    const a = await first.start()
    await fetch(`http://127.0.0.1:${a.port}/mirai/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nickname: 'Gina', clientId: 'client-gina-0001' })
    })
    const key = first.publicKeyPem
    await first.stop()

    const second = createSessionServer({ dataDir: persistDir, port: 0 })
    const b = await second.start()
    try {
      expect(second.publicKeyPem).toBe(key)
      const found = await fetch(`http://127.0.0.1:${b.port}/api/profiles/minecraft`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(['Gina'])
      })
      expect(await found.json()).toHaveLength(1)
    } finally {
      await second.stop()
      await rm(persistDir, { recursive: true, force: true })
    }
  }, 60_000)
})
