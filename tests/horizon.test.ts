import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FULL_IMAGE } from '../src/shared/fluidity'
import { classifyHardware, GRAPHICS_PRESETS, parseProperties, readOption, setOption, vendorOf, type GraphicsChoice, type GraphicsPreset, type HardwareInfo } from '../src/shared/graphics'
import { DEFAULT_HORIZON, fitHorizon, frameMs, horizonFps, horizonSettings, interpolate, normalizeHorizon, type HorizonConfig, type HorizonContext } from '../src/shared/horizon'
import { DEFAULT_SHADER, SHADER_LEVELS } from '../src/shared/shaders'
import { readToml, setToml } from '../src/shared/toml'
import type { MeasuredTable, PackHorizon, PackShader, PackState } from '../src/shared/types'
import { validatePackManifest } from '../src/main/modpack-core'
import { makeZip } from './helpers'

vi.mock('electron', () => ({ app: { getPath: () => tmpdir() }, dialog: {}, BrowserWindow: { getAllWindows: () => [] } }))
vi.mock('../src/main/hardware', () => ({ detectHardware: async () => PC, preferDedicatedGpu: async () => 'unchanged' }))

const pc = (gpu: string, vramMb: number | null, extra: Partial<HardwareInfo> = {}): HardwareInfo => ({
  gpus: [{ name: gpu, vendor: vendorOf(gpu), vramMb }],
  ramMb: 16 * 1024,
  threads: 12,
  cpu: 'AMD Ryzen 5 3600 6-Core Processor',
  display: { width: 1920, height: 1080, refreshHz: 144 },
  ...extra
})
const at60 = { display: { width: 1920, height: 1080, refreshHz: 60 } }
const PC = pc('NVIDIA GeForce GTX 1660', 6144)

const Q = 'client.advanced.graphics.quality'
const jar = Buffer.from('jar do horizonte 3.5.0')
const sha1 = (data: Buffer): string => createHash('sha1').update(data).digest('hex')
const perQuality = <T>(minima: T, baixa: T, media: T, alta: T): Record<'minima' | 'baixa' | 'media' | 'alta', T> => ({ minima, baixa, media, alta })
/** O horizonte pesa um pouco menos com 12 chunks do que com 8: o jogo já desenha uma parte. */
const near = (scale: number, ...[one, two, four]: number[]): Record<string, MeasuredTable> =>
  Object.fromEntries([['8', 1], ['12', 0.8]].map(([rd, k]) => [rd, { '64': one * scale * Number(k), '128': two * scale * Number(k), '256': four * scale * Number(k) }]))
const cost = (scale: number): PackHorizon['cost']['shader'] => ({
  renderDistance: { '6': -1.6, '8': -1.3, '10': -1.1, '12': -0.6 },
  horizon: perQuality(near(scale, 1, 1.4, 2), near(scale, 1.4, 2, 3), near(scale, 2, 3, 5), near(scale, 3, 5, 9))
})
const MOD: PackHorizon = {
  name: 'Distant Horizons',
  version: '3.5.0',
  author: 'James Seibel',
  page: 'https://exemplo.com/dh',
  file: 'DistantHorizons-3.5.0.jar',
  url: 'https://exemplo.com/dh.jar',
  sha1: sha1(jar),
  size: jar.length,
  mapKm: 6,
  minRamMb: 7000,
  config: {
    file: 'config/DistantHorizons.toml',
    version: 6,
    keys: { distance: `${Q}.lodChunkRenderDistanceRadius`, overdraw: 'client.advanced.graphics.culling.overdrawPrevention', threads: 'common.multiThreading.numberOfThreads' },
    always: { 'client.advanced.graphics.overrideVanillaGraphicsSettings': false },
    qualities: perQuality({ [`${Q}.verticalQuality`]: 'HEIGHT_MAP' }, { [`${Q}.verticalQuality`]: 'LOW' }, { [`${Q}.verticalQuality`]: 'MEDIUM' }, { [`${Q}.verticalQuality`]: 'HIGH' })
  },
  overdraw: { nenhum: '0.6', complementary: '0.4', outro: '0.2' },
  fog: { complementary: { NEBLINA: '200' } },
  steps: [
    { distance: 256, quality: 'alta', renderDistance: 12 },
    { distance: 256, quality: 'media', renderDistance: 10 },
    { distance: 128, quality: 'media', renderDistance: 8 },
    { distance: 128, quality: 'baixa', renderDistance: 8 }
  ],
  cost: { plainMs: 3, plain: cost(0.6), shader: cost(1), factor: { complementary: 1, pesado: 2 }, cpuMs: perQuality<MeasuredTable>({ '128': 0 }, { '128': 0 }, { '128': 0.2, '256': 0.4 }, { '128': 1, '256': 2 }), vramMb: perQuality<MeasuredTable>({ '128': 2000 }, { '128': 3000 }, { '128': 3500, '256': 4000 }, { '128': 4000, '256': 7000 }) }
}
const levels = (ms: number[]): PackShader['levels'] => Object.fromEntries(SHADER_LEVELS.map((l, i) => [l, { profile: 'P', gpuMs: ms[i] }])) as PackShader['levels']
const shader = (id: string, ms: number[]): PackShader => ({ id, name: id, author: 'a', page: 'https://x.com', file: `${id}_v1.zip`, source: { type: 'pack' }, levels: levels(ms) })
const COMP = shader(DEFAULT_SHADER, [11.4, 9.2, 7.8, 6.5, 6.2])
const DISTANCE: Record<GraphicsPreset, number> = { ultra: 12, alto: 12, medio: 10, baixo: 10, 'muito-baixo': 8, minimo: 7 }

const ctx = (hw: HardwareInfo, extra: Partial<HorizonContext> = {}): [ReturnType<typeof classifyHardware>, HorizonContext] => {
  const v = classifyHardware(hw)
  return [v, { shader: COMP, level: v.preset, fixedLevel: false, renderDistance: (l) => DISTANCE[l], ramMb: hw.ramMb, fluidity: null, steps: [FULL_IMAGE], ...extra }]
}
const fit = (hw: HardwareInfo, extra?: Partial<HorizonContext>, own?: HorizonConfig) => fitHorizon(MOD, ...ctx(hw, extra), own)

describe('conta do custo', () => {
  it('entre dois pontos medidos vale a reta; fora da tabela, a ponta', () => {
    const t = { '64': 1, '128': 3 }
    expect([64, 96, 128, 32, 384].map((d) => interpolate(t, d))).toEqual([1, 2, 3, 1, 3])
    expect(interpolate({}, 64)).toBe(0)
  })

  it('soma o shader, a distância de renderização e o horizonte, com o peso de cada shader', () => {
    const view = { distance: 128, quality: 'media' } as const
    expect(frameMs(MOD, { shader: COMP, level: 'medio' }, 12, null)).toBeCloseTo(7.8 - 0.6)
    expect(frameMs(MOD, { shader: COMP, level: 'medio' }, 8, view)).toBeCloseTo(7.8 - 1.3 + 3)
    expect(frameMs(MOD, { shader: shader('pesado', [9, 9, 9, 9, 9]), level: 'medio' }, 8, view)).toBeCloseTo(9 - 1.3 + 6)
    // Sem shader, a base é outra, seja pelo nível, seja porque o jogador o desligou.
    expect(frameMs(MOD, { shader: COMP, level: 'minimo' }, 8, view)).toBeCloseTo(3 - 1.3 + 1.8)
    expect(frameMs(MOD, { shader: null, level: 'medio' }, 12, null)).toBeCloseTo(3 - 0.6)
  })

  it('o horizonte custa conforme a distância de renderização, com a reta entre as medidas', () => {
    const at = (rd: number, distance: number) => frameMs(MOD, { shader: COMP, level: 'medio' }, rd, { distance, quality: 'media' })! - frameMs(MOD, { shader: COMP, level: 'medio' }, rd, null)!
    expect([at(8, 128), at(10, 128), at(12, 128)].map((n) => Math.round(n * 100) / 100)).toEqual([3, 2.7, 2.4])
    expect(at(10, 192)).toBeCloseTo(3.6)
    expect(at(6, 128)).toBeCloseTo(3)
  })
})

describe('sugestão para o PC', () => {
  it('placa com folga: o mais bonito que entrega os quadros do monitor', () => {
    expect(fit(pc('NVIDIA GeForce RTX 4080', 16384, at60))).toEqual({ distance: 256, quality: 'alta', renderDistance: 12, level: 'ultra', scale: 100, limits: [] })
    // Em 240 Hz, o mais bonito tiraria quadros que o monitor mostra: desce um par.
    expect(fit(pc('NVIDIA GeForce RTX 4080', 16384, { display: { width: 1920, height: 1080, refreshHz: 240 } }))).toEqual({ distance: 256, quality: 'media', renderDistance: 10, level: 'ultra', scale: 100, limits: [] })
  })

  it('segue a ordem dos pares do pack, sem descer do piso de FPS', () => {
    const v = classifyHardware(PC)
    const best = fit(PC)
    expect(best).toMatchObject({ renderDistance: 8, distance: 128, quality: 'media', level: 'medio', limits: [] })
    expect(horizonFps(MOD, v, { shader: COMP, level: best.level }, best.renderDistance, best)!).toBeGreaterThanOrEqual(85)
    // O mesmo PC em 60 Hz pede menos FPS: cabe mais horizonte.
    expect(fit(pc('NVIDIA GeForce GTX 1660', 6144, at60)).distance).toBe(256)
  })

  it('não coube: baixa um nível de gráficos, só se ele estiver no automático', () => {
    const heavier = { shader: shader('x', [15, 13, 11.5, 8, 7]), level: 'medio' } as const
    expect(fit(PC, heavier)).toMatchObject({ level: 'baixo', renderDistance: 8, limits: [] })
    expect(fit(PC, { ...heavier, fixedLevel: true })).toMatchObject({ level: 'medio', distance: 128, quality: 'baixa', limits: ['gpu'] })
  })

  it('PC fraco: devolve o par mais leve e diz o que falta, sem tirar o shader de ninguém', () => {
    const weak = pc('NVIDIA GeForce GTX 1050', 2048, { ramMb: 6 * 1024, ...at60 })
    const best = fit(weak, { level: 'muito-baixo' })
    expect(best).toMatchObject({ distance: 128, quality: 'baixa', renderDistance: 8, level: 'muito-baixo' })
    expect(best.limits).toEqual(expect.arrayContaining(['vram', 'ram']))
  })

  it('processador no limite: o horizonte também custa a ele, e a sugestão diz isso', () => {
    const heavyCpu: PackHorizon = { ...MOD, cost: { ...MOD.cost, cpuMs: perQuality<MeasuredTable>({ '128': 6 }, { '128': 6 }, { '128': 6 }, { '128': 8 }) } }
    // Placa com folga e processador antigo: sem o horizonte já não passa da meta.
    const [v, context] = ctx(pc('NVIDIA GeForce RTX 4080', 16384, { cpu: 'Intel(R) Core(TM) i5-3470 CPU @ 3.20GHz', threads: 4, ...at60 }))
    const best = fitHorizon(heavyCpu, v, context)
    expect(best.limits).toEqual(['cpu'])
    const fps = (view: HorizonConfig | null) => horizonFps(heavyCpu, v, { shader: COMP, level: 'baixo' }, 8, view)!
    expect(fps({ ...DEFAULT_HORIZON, quality: 'media' })).toBeLessThan(fps(null))
    // O mesmo processador, com um horizonte que quase não pesa nele: não é ele que impede.
    expect(fitHorizon(MOD, v, context).limits).toEqual([])
  })

  it('no nível mínimo, a distância de renderização dele continua', () => {
    expect(fit(pc('NVIDIA GeForce GTX 1660', 6144, at60), { level: 'minimo', fixedLevel: true })).toMatchObject({ renderDistance: 7, level: 'minimo', limits: [] })
  })

  it('números do jogador: valem como estão, e só o nível automático acompanha', () => {
    const own: HorizonConfig = { ...DEFAULT_HORIZON, distance: 256, quality: 'media', renderDistance: 10 }
    const gtx1060 = pc('NVIDIA GeForce GTX 1060 6GB', 6144)
    expect(fit(gtx1060, { level: 'medio' }, own)).toMatchObject({ distance: 256, quality: 'media', renderDistance: 10, level: 'baixo', limits: [] })
    expect(fit(gtx1060, { level: 'medio', fixedLevel: true }, own)).toMatchObject({ level: 'medio', limits: ['gpu'] })
  })
})

describe('configuração', () => {
  it('lixo vira o padrão, e um pedaço completa o que já estava', () => {
    expect(normalizeHorizon('x')).toEqual(DEFAULT_HORIZON)
    expect(normalizeHorizon({ enabled: 'sim', distance: 100, quality: 'ultra', renderDistance: 32 })).toEqual(DEFAULT_HORIZON)
    const base: HorizonConfig = { enabled: true, auto: false, distance: 192, quality: 'baixa', renderDistance: 9 }
    expect(normalizeHorizon({ quality: 'alta' }, base)).toEqual({ ...base, quality: 'alta' })
  })

  it('cada shader tem o seu começo de horizonte, e o mod nunca toma o processador inteiro', () => {
    const view = { distance: 192, quality: 'baixa' } as const
    const of = (id: string | null, threads: number) => horizonSettings(MOD, view, id, threads)
    expect(of(DEFAULT_SHADER, 12)).toEqual({ [`${Q}.lodChunkRenderDistanceRadius`]: 192, [`${Q}.verticalQuality`]: 'LOW', ...MOD.config.always, [MOD.config.keys.overdraw]: '0.4', [MOD.config.keys.threads]: 3 })
    expect([of(null, 8), of('bsl', 2), of(null, 32)].map((s) => [s[MOD.config.keys.overdraw], s[MOD.config.keys.threads]])).toEqual([['0.6', 2], ['0.2', 1], ['0.6', 4]])
  })
})

describe('client.horizon no manifesto', () => {
  const presets = Object.fromEntries(GRAPHICS_PRESETS.map((p) => [p, { shader: 'shaderpacks/c.zip', profile: 'LOW' }]))
  const parse = (horizon: unknown): PackHorizon | undefined =>
    validatePackManifest({
      formatVersion: 1,
      name: 'P',
      version: '1',
      minecraft: '1.21.1',
      neoforge: '21.1.1',
      files: [{ path: 'shaderpacks/c.zip', sha1: 'a'.repeat(40), size: 1 }],
      client: { resourcePacks: [], presets, horizon }
    }).client?.horizon

  it('passa inteiro, com o tipo de cada valor', () => {
    expect(parse(JSON.parse(JSON.stringify(MOD)))).toEqual(MOD)
  })

  it.each([
    ['jar fora de mods/', { file: '../x.jar' }],
    ['endereço sem https', { url: 'http://exemplo.com/dh.jar' }],
    ['sem hash', { sha1: 'x' }],
    ['configuração fora de config/', { config: { ...MOD.config, file: 'options.txt' } }],
    ['qualidade faltando', { config: { ...MOD.config, qualities: { baixa: {} } } }],
    ['sem custos', { cost: undefined }],
    ['sem o custo do processador', { cost: { ...MOD.cost, cpuMs: undefined } }],
    ['sem passos', { steps: [{ distance: 100, quality: 'media', renderDistance: 8 }, { distance: 128, quality: 'media' }] }],
    ['custo sem a distância de renderização', { cost: { ...MOD.cost, shader: { ...MOD.cost.shader, horizon: perQuality({ '64': 1 }, { '64': 1 }, { '64': 1 }, { '64': 1 }) } } }]
  ])('%s: fica de fora, sem derrubar o pack', (_n, patch) => {
    expect(parse({ ...MOD, ...patch })).toBeUndefined()
  })
})

describe('na pasta do jogo', async () => {
  const { applyClientDefaults, graphicsStatus, horizonStatus, requestRenderDistance } = await import('../src/main/graphics')
  const { clearHorizonMap, ensureHorizon, prepareHorizon, removeHorizon, requestHorizonRewrite, writeHorizonConfig } = await import('../src/main/horizon')
  const zip = 'ComplementaryReimagined_r5.10.1.zip'
  let dir: string
  let server: Server
  let mod: PackHorizon
  let state: PackState
  let served: Buffer
  let hits: number

  const jars = async (): Promise<string[]> => (await readdir(join(dir, 'mods'))).sort()
  const config = (): Promise<string> => readFile(join(dir, MOD.config.file), 'utf8')
  const distance = async (): Promise<string | null> => readOption(await readFile(join(dir, 'options.txt'), 'utf8'), 'renderDistance')
  const setInGame = async (value: string): Promise<void> => writeFile(join(dir, 'options.txt'), setOption(await readFile(join(dir, 'options.txt'), 'utf8'), 'renderDistance', value))
  /** O que o launcher faz ao clicar em Jogar. */
  const open = async (horizon: HorizonConfig, choice: GraphicsChoice = 'auto'): Promise<void> => {
    const ready = await prepareHorizon(dir, state.client!.horizon, horizon.enabled, () => {})
    const applied = await applyClientDefaults({ instanceDir: dir, state, choice, horizon: ready && horizon, minecraft: '1.21.1', log: () => {} })
    if (ready && applied.horizon) await writeHorizonConfig({ instanceDir: dir, mod: ready, pair: applied.horizon, shader: applied.shader, threads: 12, log: () => {} })
  }
  /** O que a página faz ao ligar, desligar ou mudar. */
  const page = async (horizon: HorizonConfig): Promise<HorizonConfig> => {
    await requestRenderDistance(dir, horizon.enabled)
    await requestHorizonRewrite(dir)
    return horizon
  }
  const ON: HorizonConfig = { ...DEFAULT_HORIZON, enabled: true }

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'mirai-horizon-'))
    for (const d of ['config', 'mods', 'shaderpacks']) await mkdir(join(dir, d))
    await writeFile(join(dir, 'shaderpacks', zip), makeZip([{ name: 'shaders/shaders.properties', data: Buffer.from('profile.P = Q=2\n') }]))
    await writeFile(join(dir, 'options.txt'), 'renderDistance:12\n')
    await writeFile(join(dir, 'mods', 'outro.jar'), 'x')
    served = jar
    hits = 0
    server = createServer((_q, res) => (hits++, res.end(served)))
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    mod = { ...MOD, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/dh.jar` }
    state = {
      client: {
        resourcePacks: [],
        presets: Object.fromEntries(GRAPHICS_PRESETS.map((p) => [p, { shader: `shaderpacks/${zip}`, profile: 'P', enabled: p !== 'minimo', options: { renderDistance: String(DISTANCE[p]) } }])),
        shaders: [{ ...COMP, file: zip }],
        videoBaseline: { 'options:renderDistance': '12' },
        horizon: mod
      }
    } as unknown as PackState
  })
  afterEach(async () => {
    await new Promise((r) => server.close(r))
    await rm(dir, { recursive: true, force: true })
  })

  it('desligado: nada é baixado e a distância é a do nível', async () => {
    await open(DEFAULT_HORIZON)
    expect([await jars(), hits, await distance()]).toEqual([['outro.jar'], 0, '10'])
  })

  it('ligar baixa uma vez, configura e baixa a distância; desligar desfaz tudo', async () => {
    await open(DEFAULT_HORIZON)
    for (let i = 0; i < 2; i++) await open(ON)
    expect([await jars(), hits, await distance()]).toEqual([[MOD.file, 'outro.jar'], 1, '8'])
    const toml = await config()
    expect([readToml(toml, '_version'), readToml(toml, MOD.config.keys.distance), readToml(toml, `${Q}.verticalQuality`), readToml(toml, MOD.config.keys.overdraw)]).toEqual(['6', '128', '"MEDIUM"', '"0.4"'])
    await open(DEFAULT_HORIZON)
    expect([await jars(), await distance()]).toEqual([['outro.jar'], '10'])
  })

  it('com o horizonte, a neblina do shader acompanha a distância; desligado, volta à de fábrica', async () => {
    const txt = async (): Promise<Record<string, string>> => Object.fromEntries(parseProperties(await readFile(join(dir, 'shaderpacks', `${zip}.txt`), 'utf8')))
    await open(DEFAULT_HORIZON)
    expect(await txt()).toEqual({ Q: '2' })
    await open(ON)
    expect(await txt()).toEqual({ Q: '2', NEBLINA: '200' })
    await open(DEFAULT_HORIZON)
    expect(await txt()).toEqual({ Q: '2' })
    await open(ON)
    // Mudou a neblina dentro do jogo: fica a dele, com e sem o horizonte.
    await writeFile(join(dir, 'shaderpacks', `${zip}.txt`), 'Q=2\nNEBLINA=50\n')
    await open(ON)
    expect(await txt()).toEqual({ Q: '2', NEBLINA: '50' })
    await open(DEFAULT_HORIZON)
    expect(await txt()).toEqual({ Q: '2', NEBLINA: '50' })
  })

  it('a distância que o jogador pôs no jogo: a página passa por cima ao ligar e a devolve ao desligar', async () => {
    await open(DEFAULT_HORIZON)
    await setInGame('14')
    await open(DEFAULT_HORIZON)
    expect(await distance()).toBe('14')
    await open(await page(ON))
    expect(await distance()).toBe('8')
    await open(await page(DEFAULT_HORIZON))
    expect(await distance()).toBe('14')
    // E continua dele, mesmo quando o nível muda sozinho.
    await open(DEFAULT_HORIZON)
    expect(await distance()).toBe('14')
  })

  it('mudada no jogo com o horizonte ligado: fica como o jogador deixou, e a página avisa', async () => {
    await open(await page(ON))
    await setInGame('12')
    await open(ON)
    expect(await distance()).toBe('12')
    const s = await horizonStatus('auto', dir, state, ON, DEFAULT_SHADER)
    expect(s).toMatchObject({ inGame: 12, installed: true, fog: true, now: { renderDistance: 8 } })
    await open(await page(ON))
    expect(await distance()).toBe('8')
    expect((await horizonStatus('auto', dir, state, ON, DEFAULT_SHADER)).inGame).toBeNull()
  })

  it('o que o jogador mudou no próprio mod continua, até ele mexer na página', async () => {
    await open(ON)
    await writeFile(join(dir, MOD.config.file), setToml(await config(), `${Q}.verticalQuality`, '"HIGH"'))
    await open(ON)
    expect(readToml(await config(), `${Q}.verticalQuality`)).toBe('"HIGH"')
    await open(await page({ ...ON, auto: false, distance: 192, quality: 'baixa' }))
    expect([readToml(await config(), `${Q}.verticalQuality`), readToml(await config(), MOD.config.keys.distance)]).toEqual(['"LOW"', '192'])
  })

  it('só mexe nas próprias chaves do arquivo que o mod completou; arquivo de outro formato é refeito', async () => {
    const real = await readFile(join(__dirname, 'fixtures', 'DistantHorizons-3.5.0.toml'), 'utf8')
    await writeFile(join(dir, MOD.config.file), real)
    await open(ON)
    const [before, now] = [real.split('\r\n'), (await config()).split('\r\n')]
    expect(now).toHaveLength(before.length)
    expect(now.filter((l, i) => l !== before[i]).map((l) => l.trim())).toEqual(['overrideVanillaGraphicsSettings = false', 'lodChunkRenderDistanceRadius = 128', 'overdrawPrevention = "0.4"', 'numberOfThreads = 3'])
    await writeFile(join(dir, MOD.config.file), '_version = 5\n[velho]\n\tx = 1\n')
    await open(ON)
    expect(await config()).not.toContain('velho')
    expect(readToml(await config(), '_version')).toBe('6')
  })

  it('jar posto à mão: a mesma versão é adotada; outra versão sai do caminho sem ser apagada', async () => {
    await writeFile(join(dir, 'mods', MOD.file), jar)
    await writeFile(join(dir, 'mods', 'DistantHorizons-3.4.0-1.21.1.jar'), 'velho')
    await ensureHorizon(dir, mod)
    expect([await jars(), hits]).toEqual([[MOD.file, 'DistantHorizons-3.4.0-1.21.1.jar.desativado', 'outro.jar'].sort(), 0])
    expect(await removeHorizon(dir)).toBe(true)
    expect(await jars()).toEqual(['DistantHorizons-3.4.0-1.21.1.jar.desativado', 'outro.jar'])
  })

  it('o pack trouxe outra versão: baixa a nova e apaga a antiga', async () => {
    await open(ON)
    served = Buffer.from('jar do horizonte 3.6.0')
    state.client!.horizon = { ...mod, file: 'DistantHorizons-3.6.0.jar', sha1: sha1(served), size: served.length }
    await open(ON)
    expect([await jars(), hits]).toEqual([['DistantHorizons-3.6.0.jar', 'outro.jar'], 2])
  })

  it('download que não confere: o jogo abre sem o horizonte e com a distância de antes', async () => {
    served = Buffer.from('página de erro do site')
    await open(ON)
    expect([(await jars()).filter((j) => /horizon/i.test(j)), await distance()]).toEqual([[], '10'])
  }, 60_000)

  it('sem conseguir baixar a versão nova, a que já estava segue valendo', async () => {
    await open(ON)
    state.client!.horizon = { ...mod, file: 'DistantHorizons-3.6.0.jar', sha1: 'b'.repeat(40) }
    await open(ON)
    expect([await jars(), await distance()]).toEqual([[MOD.file, 'outro.jar'], '8'])
  }, 60_000)

  it('shader desligado no jogo: a conta passa a ser a do jogo sem shader', async () => {
    await open(ON)
    const before = await horizonStatus('auto', dir, state, ON, DEFAULT_SHADER)
    await writeFile(join(dir, 'config/iris.properties'), `enableShaders=false\nshaderPack=${zip}\n`)
    const after = await horizonStatus('auto', dir, state, ON, DEFAULT_SHADER)
    expect([before.shader, after.shader]).toEqual([DEFAULT_SHADER, null])
    expect(after.best!.distance).toBeGreaterThan(before.best!.distance)
    await open(ON)
    expect(readToml(await config(), MOD.config.keys.overdraw)).toBe('"0.6"')
  })

  it('as páginas Shaders e Horizontes mostram os mesmos números', async () => {
    const plain = await graphicsStatus('auto', dir, state, null, DEFAULT_SHADER, DEFAULT_HORIZON)
    const off = await horizonStatus('auto', dir, state, DEFAULT_HORIZON, DEFAULT_SHADER)
    expect(plain.shaders[0].fit.fps.medio).toBe(off.fps.off)
    const on = await graphicsStatus('auto', dir, state, null, DEFAULT_SHADER, ON)
    expect(on.shaders[0].fit.fps.medio).toBe(off.fps.best)
    expect([plain.presets.medio?.renderDistance, on.presets.medio?.renderDistance]).toEqual(['10', '8'])
  })

  it('opções da página: o FPS de cada uma, e o mapa apagado', async () => {
    const s = await horizonStatus('auto', dir, state, ON, DEFAULT_SHADER)
    expect(s.options.quality.map((o) => o.value)).toEqual(['minima', 'baixa', 'media', 'alta'])
    const fps = s.options.quality.map((o) => o.fps!)
    expect(fps).toEqual([...fps].sort((a, b) => b - a))
    await mkdir(join(dir, 'Distant_Horizons_server_data', 'Survival Plus'), { recursive: true })
    await writeFile(join(dir, 'Distant_Horizons_server_data', 'Survival Plus', 'DistantHorizons.sqlite'), 'x'.repeat(5000))
    expect((await horizonStatus('auto', dir, state, ON, DEFAULT_SHADER)).mapBytes).toBe(5000)
    await clearHorizonMap(dir)
    expect((await horizonStatus('auto', dir, state, ON, DEFAULT_SHADER)).mapBytes).toBe(0)
  })

  it('pack sem o horizonte: a página não oferece nada e a sincronização antiga continua igual', async () => {
    delete state.client!.horizon
    expect((await horizonStatus('auto', dir, state, ON, DEFAULT_SHADER)).mod).toBeNull()
    await open(ON)
    expect([await jars(), await distance()]).toEqual([['outro.jar'], '10'])
  })
})
