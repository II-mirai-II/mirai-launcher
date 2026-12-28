import { mkdir, mkdtemp, readdir, readFile, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { clip, duration, gameQuit, isCrash, lastError, readReport, redact, type CrashInfo } from '../src/shared/crash'

const env = vi.hoisted(() => ({ data: '', opened: [] as string[], hasDiscord: true, copied: [] as string[] }))
vi.mock('electron', () => ({
  app: { getPath: () => env.data, getVersion: () => '9.9.9', getApplicationNameForProtocol: () => (env.hasDiscord ? 'Discord' : '') },
  shell: { openExternal: async (url: string) => void env.opened.push(url), showItemInFolder: (file: string) => void env.opened.push(file) },
  dialog: {},
  BrowserWindow: { getAllWindows: () => [] }
}))
vi.mock('../src/main/hardware', () => ({
  detectHardware: async () => ({ gpus: [{ name: 'NVIDIA GeForce GTX 1660', vendor: 'nvidia', vramMb: 6144 }], ramMb: 16384, threads: 12, cpu: 'AMD Ryzen 5 3600', display: null })
}))
// O instalador do Minecraft não carrega fora do Electron, e aqui ninguém instala nada.
vi.mock('../src/main/versions', () => ({}))
// O teste não mexe na área de transferência deste PC.
vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()),
  execFile: (_file: string, _args: string[], options: { env: Record<string, string> }, done: (err: null, out: string) => void) => {
    env.copied.push(options.env.MIRAI_RELATO)
    done(null, '')
  }
}))

const GAME_REPORT = `---- Minecraft Crash Report ----
// Oops.

Time: 2026-12-28 06:55:01
Description: Ticking entity

java.lang.IllegalStateException: Entity is broken
\tat TRANSFORMER/minecraft@1.21.1/net.minecraft.world.entity.Entity.tick(Entity.java:400) ~[client-1.21.1.jar%23200!/:?] {re:classloading}
\tat TRANSFORMER/mowziesmobs@1.7.3/com.bobmowzie.mowziesmobs.server.entity.Foo.tick(Foo.java:12) ~[mowziesmobs.jar%23300!/:1.7.3] {re:classloading}
Caused by: java.lang.NullPointerException: Cannot invoke "Foo.bar()" because "this.x" is null
\tat TRANSFORMER/minecraft@1.21.1/net.minecraft.world.level.Level.x(Level.java:1)


A detailed walkthrough of the error, its code path and all known details is as follows:
---------------------------------------------------------------------------------------

-- Head --
\tat TRANSFORMER/create@6.0.8/com.simibubi.create.Create.x(Create.java:1)
`
const JAVA_REPORT = `#
# A fatal error has been detected by the Java Runtime Environment:
#
#  EXCEPTION_ACCESS_VIOLATION (0xc0000005) at pc=0x00007ffc8d2b1f3a, pid=1234, tid=5678
#
# JRE version: OpenJDK Runtime Environment Temurin-21.0.5+11
# Problematic frame:
# C  [nvoglv64.dll+0xb21f3a]
#

java_command: net.neoforged.Main --username Fulano --accessToken 0123456789abcdef0123456789abcdef --version x
USERNAME=joaquim
PATH=C:\\Users\\joaquim\\bin;C:\\Windows
`

describe('o jogo fechou com erro?', () => {
  const exit = (code: number | null, stopped = false, hasReport = false, quit = false): boolean => isCrash({ code, stopped, hasReport, quit })

  it('código diferente de zero é erro; sair pelo menu não é', () => {
    expect(exit(0)).toBe(false)
    expect(exit(1)).toBe(true)
    expect(exit(4294967295)).toBe(true) // o -1 do Minecraft, como o Windows devolve
    expect(exit(-1)).toBe(true)
    expect(exit(0xc0000005)).toBe(true)
  })

  it('saída normal com relatório novo é a tela de erro do NeoForge', () => {
    expect(exit(0, false, true)).toBe(true)
  })

  it('já tinha saído pelo menu: um tropeço ao fechar não conta, um relatório conta', () => {
    expect(gameQuit('[06:40:25] [Render thread/INFO] [net.minecraft.client.Minecraft/]: Stopping!')).toBe(true)
    expect(gameQuit('[06:40:25] [Render thread/INFO] [net.minecraft.client.gui.components.ChatComponent/]: [CHAT] <x> Stopping!')).toBe(false)
    expect(exit(0xc0000005, false, false, true)).toBe(false)
    expect(exit(0, false, true, true)).toBe(true)
  })

  it('fechado pelo launcher, derrubado por sinal ou pelo Windows saindo: não é', () => {
    expect(exit(1, true)).toBe(false)
    expect(exit(1, true, true)).toBe(false)
    expect(exit(null)).toBe(false)
    expect(exit(0x40010004)).toBe(false)
    expect(exit(0xc000013a)).toBe(false)
  })
})

describe('leitura do relatório', () => {
  it('do jogo: a causa mais funda e o primeiro mod da pilha', () => {
    expect(readReport(GAME_REPORT)).toEqual({ detail: 'java.lang.NullPointerException: Cannot invoke "Foo.bar()" because "this.x" is null', suspect: 'mowziesmobs 1.7.3', driver: false })
  })

  it('mod que não carregou: a explicação do NeoForge', () => {
    const text = `Description: Mod loading failures have occurred\n\nnet.x.ModLoadingCrashException: Mod loading has failed\n\n-- Mod loading issue for: ftbquests --\nDetails:\n\tFailure message: Mod FTB Quests requires architectury 13.0 or above\n\t\tCurrently, architectury is not installed\n\tMod version: 2101.1.41\n`
    expect(readReport(text)).toEqual({ detail: 'Mod FTB Quests requires architectury 13.0 or above', suspect: 'ftbquests 2101.1.41', driver: false })
  })

  it('sem "Caused by": a exceção; sem nada conhecido: vazio', () => {
    expect(readReport('Description: Rendering screen\r\n\r\njava.lang.Error: x\r\n\tat a.b\r\n').detail).toBe('java.lang.Error: x')
    expect(readReport('qualquer coisa')).toEqual({ detail: null, suspect: null, driver: false })
  })

  it('do Java: o sinal, a biblioteca e se é do driver de vídeo', () => {
    expect(readReport(JAVA_REPORT)).toEqual({ detail: 'EXCEPTION_ACCESS_VIOLATION (nvoglv64.dll)', suspect: null, driver: true })
    for (const dll of ['atio6axx.dll', 'amdxc64.dll', 'ig9icd64.dll', 'igxelpicd64.dll']) expect(readReport(JAVA_REPORT.replace('nvoglv64.dll', dll)).driver).toBe(true)
    expect(readReport(JAVA_REPORT.replace('C  [nvoglv64.dll', 'V  [jvm.dll')).driver).toBe(false)
  })

  it('sem relatório: a última linha de erro da saída', () => {
    expect(lastError(['[06:00:00] [main/ERROR]: primeiro', '[06:00:01] [Render thread/FATAL] [neoforge/]: Falta o mod x', '\tat a.b.C', '[06:00:02] [main/INFO]: tchau'])).toBe('[neoforge/]: Falta o mod x')
    expect(lastError(['Error: Could not find or load main class'])).toBe('Could not find or load main class')
    expect(lastError(['tudo bem'])).toBeNull()
  })
})

describe('o que não pode sair do PC', () => {
  const clean = (text: string, tokens: string[] = [], userName = 'joaquim'): string => redact(text, { tokens, userName })

  it('chave da sessão, em qualquer lugar em que o jogo a escreva', () => {
    const token = '0123456789abcdef0123456789abcdef'
    for (const line of [`--accessToken ${token} --version x`, `[--accessToken, ${token}, --version]`, `Failed to parse into SignedJWT: ${token}`, `{"accessToken":"${token}"}`]) {
      expect(clean(line)).not.toContain(token)
    }
    expect(clean(`solta: ${token}`, [token])).toBe('solta: <removido>')
  })

  it('usuário do Windows, nas pastas, nas variáveis e solto', () => {
    const out = clean(`C:\\Users\\Joaquim\\AppData C:/Users/joaquim/x\nUSERNAME=joaquim\nCOMPUTERNAME=PC-DO-JOCA\nola joaquim`)
    expect(out).not.toMatch(/joaquim|joca/i)
    expect(out).toContain('C:\\Users\\<jogador>\\AppData C:/Users/<jogador>/x')
  })

  it('nome curto não estraga o texto', () => {
    expect(clean('open the menu C:\\Users\\pen\\x', [], 'pen')).toBe('open the menu C:\\Users\\<jogador>\\x')
  })
})

it('corte do meio e duração', () => {
  expect(clip('abcdefghij', 3, 3)).toContain('4 caracteres cortados')
  expect(clip('abcdef', 3, 3)).toBe('abcdef')
  expect([20_000, 125_000, 7_500_000].map(duration)).toEqual(['20 s', '2 min', '2 h 05 min'])
})

describe('do fechamento do jogo ao envio', () => {
  let game: string
  let crash: typeof import('../src/main/crash')
  let seen: CrashInfo[]
  const TOKEN = 'feedfacefeedfacefeedfacefeedface'
  const run = (over: object = {}) => ({
    instance: { id: 'pack', name: 'Survival Plus', minecraft: '1.21.1', neoforge: '21.1.268', origin: 'modpack' as const, createdAt: 0 },
    dir: game,
    startedAt: Date.now() - 60_000,
    output: ['linha da saída', `token ${TOKEN}`],
    accessToken: TOKEN,
    memoryMb: 6144,
    java: '21',
    ...over
  })
  const FAIL = { code: 4294967295, stopped: false, quit: false, memory: null }

  beforeAll(async () => {
    env.data = await mkdtemp(join(tmpdir(), 'mirai-crash-'))
    game = join(env.data, 'jogo')
    for (const d of ['crash-reports', 'logs', 'mods', 'config']) await mkdir(join(game, d), { recursive: true })
    await writeFile(join(game, 'crash-reports', 'velho.txt'), 'de outra partida')
    await utimes(join(game, 'crash-reports', 'velho.txt'), 1000, 1000)
    await writeFile(join(game, 'mods', 'create.jar'), 'x'.repeat(10))
    await writeFile(join(game, 'mods', 'intruso.jar'), 'y')
    await writeFile(join(game, '.mirai-pack-state.json'), JSON.stringify({ name: 'Survival Plus', version: '2.4.1', files: { 'mods/create.jar': 'a', 'mods/sumiu.jar': 'b' } }))
    await writeFile(join(game, 'options.txt'), 'maxFps:140\n')
    await writeFile(join(game, 'logs', 'latest.log'), `[Chat] oi\nSignedJWT: ${TOKEN}\n`)
    const { loadConfig, updateConfig } = await import('../src/main/config')
    await loadConfig()
    await updateConfig({ nickname: 'Caiu' })
    const { tapEvents } = await import('../src/main/events')
    crash = await import('../src/main/crash')
    tapEvents((channel, payload) => channel === 'game:crash' && seen.push(payload as CrashInfo))
  })
  afterAll(() => rm(env.data, { recursive: true, force: true }))
  beforeEach(() => {
    seen = []
    env.opened = []
    env.copied = []
  })

  const contents = async (file: string): Promise<Record<string, string>> => {
    const { readZipEntry } = await import('../src/main/unzip')
    const names: string[] = []
    await readZipEntry(file, (name) => (names.push(name), false))
    return Object.fromEntries(await Promise.all(names.map(async (n) => [n, (await readZipEntry(file, (x) => x === n))!.toString('utf8')])))
  }

  it('saiu pelo menu: nada aparece', async () => {
    await crash.gameClosed(run(), { code: 0, stopped: false, quit: true, memory: null })
    expect(seen).toEqual([])
  })

  it('erro anotado: avisa com o motivo e o mod, e o relatório antigo não conta', async () => {
    await crash.gameClosed(run(), FAIL)
    expect(seen[0]).toMatchObject({ reason: 'unknown', canSend: true })
    await writeFile(join(game, 'crash-reports', 'crash-novo.txt'), GAME_REPORT)
    await crash.gameClosed(run(), FAIL)
    expect(seen[1]).toEqual({ reason: 'report', detail: expect.stringContaining('NullPointerException'), suspect: 'mowziesmobs 1.7.3', canSend: true })
    await crash.gameClosed(run(), { ...FAIL, memory: 'game' })
    expect(seen[2].reason).toBe('game')
  })

  it('instância que não é a do pack do grupo: não há para quem mandar', async () => {
    await crash.gameClosed(run({ instance: { ...run().instance, origin: 'manual' } }), FAIL)
    expect(seen[0].canSend).toBe(false)
  })

  it('servidor fora do ar: o arquivo fica copiado, completo e sem a chave da sessão', async () => {
    await crash.gameClosed(run(), FAIL)
    expect(await crash.prepareCrash()).toEqual({ kinds: ['summary', 'report', 'log', 'graphics'], bytes: expect.any(Number) })
    expect(await crash.deliverCrash('  abri o mapa  ')).toEqual({ via: 'manual' })
    const files = await contents(env.copied[0])
    expect(Object.keys(files).sort()).toEqual(['configs/options.txt', 'crash-novo.txt', 'logs/latest.log', 'mods.txt', 'resumo.txt', 'saida-do-jogo.txt'])
    expect(Object.values(files).join('\n')).not.toContain(TOKEN)
    expect(files['resumo.txt']).toContain('O que estava fazendo: abri o mapa')
    expect(files['resumo.txt']).toContain('GTX 1660')
    expect(files['resumo.txt']).not.toMatch(/clientId|joinPassword/)
    expect(files['mods.txt']).toMatch(/Faltando: \n {2}sumiu\.jar\nA mais.*: \n {2}intruso\.jar/)
  })

  it('servidor no ar: chega lá, e nada é copiado', async () => {
    const { createSessionServer, REPORTS_DIR } = await import('../src/session-server/server')
    const { applySession, registerPlayer } = await import('../src/main/session')
    const { updateConfig } = await import('../src/main/config')
    const base = await mkdtemp(join(tmpdir(), 'mirai-crash-srv-'))
    const server = createSessionServer({ dataDir: base, port: 0, minecraftDir: base })
    try {
      await updateConfig({ session: { mode: 'join', joinAddress: `127.0.0.1:${(await server.start()).port}` } })
      await applySession()
      await registerPlayer(null, null)
      await crash.gameClosed(run(), FAIL)
      expect(await crash.deliverCrash('morri')).toEqual({ via: 'server' })
      expect(env.copied).toEqual([])
      const [json, zip] = (await readdir(join(base, REPORTS_DIR))).sort()
      expect(JSON.parse(await readFile(join(base, REPORTS_DIR, json), 'utf8'))).toMatchObject({ nick: 'Caiu', message: 'morri', suspect: 'mowziesmobs 1.7.3', pack: '2.4.1', launcher: '9.9.9', played: '1 min' })
      expect(Object.keys(await contents(join(base, REPORTS_DIR, zip)))).toContain('resumo.txt')
    } finally {
      await server.stop()
      await rm(base, { recursive: true, force: true })
    }
  }, 60_000)

  it('abre a conversa no aplicativo do Discord, ou no site para quem não o tem', async () => {
    await crash.openCrashChat()
    env.hasDiscord = false
    await crash.openCrashChat()
    expect(env.opened).toEqual([expect.stringMatching(/^discord:\/\/-\/users\/\d+$/), expect.stringMatching(/^https:\/\/discord\.com\/users\/\d+$/)])
  })
})
