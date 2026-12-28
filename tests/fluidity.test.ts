import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_FLUIDITY, FLUIDITY_FILE, fluidityFile, FULL_IMAGE, gameWindowOpened, LOADER_FILE, lossHere, normalizeFluidity, scaledMs, upscaleSteps, withLoadingWindow, type FluidityConfig } from '../src/shared/fluidity'
import { classifyHardware, GRAPHICS_PRESETS, vendorOf, type GraphicsPreset, type HardwareInfo } from '../src/shared/graphics'
import { DEFAULT_HORIZON, exactHorizonFps, fitHorizon, type HorizonConfig, type HorizonContext } from '../src/shared/horizon'
import { DEFAULT_SHADER, exactFps, fitShader, recommendedLevel, scaleFor, SHADER_LEVELS, type ShaderFps } from '../src/shared/shaders'
import type { MeasuredTable, PackFluidity, PackHorizon, PackShader, PackState } from '../src/shared/types'
import { validatePackManifest } from '../src/main/modpack-core'
import { makeZip } from './helpers'

let PC: HardwareInfo
vi.mock('electron', () => ({ app: { getPath: () => tmpdir() }, dialog: {}, BrowserWindow: { getAllWindows: () => [] } }))
vi.mock('../src/main/hardware', () => ({ detectHardware: async () => PC, preferDedicatedGpu: async () => 'unchanged' }))

const pc = (gpu: string, refreshHz = 144, extra: Partial<HardwareInfo> = {}): HardwareInfo => ({
  gpus: [{ name: gpu, vendor: vendorOf(gpu), vramMb: 8192 }],
  ramMb: 16 * 1024,
  threads: 16,
  cpu: 'AMD Ryzen 7 5800X3D 8-Core Processor',
  display: { width: 1920, height: 1080, refreshHz },
  ...extra
})
const OLD_CPU = { cpu: 'Intel(R) Core(TM) i5-3470 CPU @ 3.20GHz', threads: 4 }

const PACK: PackFluidity = { steps: [{ scale: 77, loss: 0.5 }, { scale: 67, loss: 1.2 }], passMs: 0.4, pixels: { nenhum: 0.5, [DEFAULT_SHADER]: 0.6, outro: 0.5 } }
const STEPS = upscaleSteps(PACK)
const COMP: PackShader = {
  id: DEFAULT_SHADER,
  name: 'Complementary',
  author: 'a',
  page: 'https://x.com',
  file: 'Complementary_r5.zip',
  source: { type: 'pack' },
  levels: Object.fromEntries(SHADER_LEVELS.map((l, i) => [l, { profile: 'P', gpuMs: [11.4, 9.2, 7.8, 6.5, 6.2][i] }])) as PackShader['levels']
}
const fps: ShaderFps = (shader, level, p, scale) => exactFps(scaledMs(shader.levels[level].gpuMs!, scale, shader.id, PACK), p)

describe('configuração', () => {
  it('lixo vira o padrão, e um pedaço completa o que já estava', () => {
    expect(normalizeFluidity('x')).toEqual(DEFAULT_FLUIDITY)
    expect(normalizeFluidity({ response: 'sim', upscale: 30 })).toEqual(DEFAULT_FLUIDITY)
    expect(normalizeFluidity({ upscale: 77 }, { response: false, upscale: 'auto' })).toEqual({ response: false, upscale: 77 })
    expect(normalizeFluidity({ upscale: 'auto' }, { response: true, upscale: 67 }).upscale).toBe('auto')
  })

  it('o arquivo sai no formato do mod', () => {
    expect(JSON.parse(fluidityFile(true, 77))).toEqual({ resposta: true, escala: 77 })
  })

  it('tamanhos que a sugestão pode usar', () => {
    expect(STEPS.map((s) => s.scale)).toEqual([100, 77, 67])
    expect(upscaleSteps(PACK, { response: true, upscale: 67 }).map((s) => s.scale)).toEqual([67])
    // Tamanho que o pack não tem mais, e pack sem a parte Fluidez: a imagem inteira.
    expect(upscaleSteps(PACK, { response: true, upscale: 90 })).toEqual([FULL_IMAGE])
    expect(upscaleSteps(null)).toEqual([FULL_IMAGE])
  })

  it('só a parte que depende dos pixels diminui, e a ampliação tem o seu custo', () => {
    expect(scaledMs(10, 100, DEFAULT_SHADER, PACK)).toBe(10)
    expect(scaledMs(10, 50, DEFAULT_SHADER, PACK)).toBeCloseTo(10 * (0.4 + 0.6 / 4) + 0.4)
    expect(scaledMs(10, 50, 'novo', PACK)).toBeCloseTo(10 * (0.5 + 0.5 / 4) + 0.4)
    expect(scaledMs(10, 50, null, null)).toBe(10)
  })
})

describe('na sugestão', () => {
  const level = (hw: HardwareInfo, steps = STEPS): GraphicsPreset => classifyHardware(hw, recommendedLevel(COMP, fps, steps)).preset
  const scale = (hw: HardwareInfo, at: GraphicsPreset): number => {
    const v = classifyHardware(hw, recommendedLevel(COMP, fps, STEPS))
    return scaleFor(STEPS, (s) => fps(COMP, at as 'medio', v, s), v)
  }

  it('placa no limite: o nível sobe, com a imagem um pouco menor', () => {
    const hw = pc('NVIDIA GeForce GTX 1660')
    const [without, withIt] = [level(hw, [FULL_IMAGE]), level(hw)]
    expect(GRAPHICS_PRESETS.indexOf(withIt)).toBeLessThan(GRAPHICS_PRESETS.indexOf(without))
    expect(scale(hw, withIt)).toBeLessThan(100)
  })

  it('placa com folga: a imagem fica inteira', () => {
    const hw = pc('NVIDIA GeForce RTX 4080', 60)
    expect([level(hw), scale(hw, 'ultra')]).toEqual(['ultra', 100])
  })

  it('em 4K a imagem menor perde menos: ela vem antes de descer um nível', () => {
    expect(lossHere(PACK.steps[1], { displayFactor: 1 })).toBe(1.2)
    expect(lossHere(PACK.steps[1], { displayFactor: 2.8 })).toBeLessThan(0.5)
    // Tela menor que 1080p não aumenta a perda.
    expect(lossHere(PACK.steps[1], { displayFactor: 0.6 })).toBe(1.2)
  })

  it('processador no limite: a imagem menor não ajudaria, e fica inteira', () => {
    expect(scale(pc('NVIDIA GeForce RTX 4080', 144, OLD_CPU), 'alto')).toBe(100)
  })

  it('o FPS de cada nível já conta o upscaler, e o tamanho vai junto', () => {
    const v = classifyHardware(pc('NVIDIA GeForce GTX 1050 Ti', 60), recommendedLevel(COMP, fps, STEPS))
    const [plain, up] = [fitShader(COMP, v, fps), fitShader(COMP, v, fps, STEPS)]
    expect(plain.scale.ultra).toBe(100)
    expect(up.scale.ultra).toBe(67)
    expect(up.fps.ultra!).toBeGreaterThan(plain.fps.ultra!)
  })

  it('escolhido à mão, vale o tamanho do jogador', () => {
    const steps = upscaleSteps(PACK, { response: true, upscale: 67 })
    expect(scaleFor(steps, () => 500, classifyHardware(pc('NVIDIA GeForce RTX 4080', 60)))).toBe(67)
  })
})

const perQuality = <T>(v: T): Record<'minima' | 'baixa' | 'media' | 'alta', T> => ({ minima: v, baixa: v, media: v, alta: v })
const flat = (ms: number): PackHorizon['cost']['shader'] => ({ renderDistance: { '12': 0 }, horizon: perQuality<Record<string, MeasuredTable>>({ '12': { '256': ms } }) })
const MOD = {
  steps: [
    { distance: 256, quality: 'media', renderDistance: 12 },
    { distance: 128, quality: 'baixa', renderDistance: 8 }
  ],
  minRamMb: 7000,
  cost: { plainMs: 3, plain: flat(2), shader: flat(4), factor: {}, cpuMs: perQuality<MeasuredTable>({ '256': 0 }), vramMb: perQuality<MeasuredTable>({ '256': 3000 }) }
} as unknown as PackHorizon

describe('com o horizonte', () => {
  const v = classifyHardware(pc('NVIDIA GeForce GTX 1660'))
  const ctx = (steps = STEPS): HorizonContext => ({ shader: COMP, level: 'alto', fixedLevel: true, renderDistance: () => 12, ramMb: 16384, fluidity: PACK, steps })

  it('o que cada par perde vem do pack: um que quase não se nota desce antes de a imagem diminuir', () => {
    const strong = classifyHardware(pc('NVIDIA GeForce RTX 4080'))
    const pick = (loss?: number) => fitHorizon({ ...MOD, steps: [{ ...MOD.steps[0], quality: 'alta' }, { ...MOD.steps[0], loss }], cost: { ...MOD.cost, shader: { ...MOD.cost.shader, horizon: { ...flat(4).horizon, alta: { '12': { '256': 28 } } } } } }, strong, ctx())
    expect(pick(0.4)).toMatchObject({ quality: 'media', scale: 100 })
    expect(pick()).toMatchObject({ quality: 'alta', scale: 77 })
  })

  it('a imagem menor paga o horizonte que não caberia', () => {
    expect(fitHorizon(MOD, v, ctx([FULL_IMAGE])).limits).toEqual(['gpu'])
    const best = fitHorizon(MOD, v, ctx())
    expect(best).toMatchObject({ distance: 256, limits: [] })
    expect(best.scale).toBeLessThan(100)
    expect(exactHorizonFps(MOD, v, { shader: COMP, level: 'alto', scale: best.scale, fluidity: PACK }, 12, best)!).toBeGreaterThanOrEqual(85)
  })
})

describe('no pack e na pasta do jogo', async () => {
  const { applyClientDefaults, graphicsStatus } = await import('../src/main/graphics')
  const { applyFluidity } = await import('../src/main/fluidity')
  const presets = Object.fromEntries(GRAPHICS_PRESETS.map((p) => [p, { shader: 'shaderpacks/Complementary_r5.zip', profile: 'P', enabled: p !== 'minimo', options: { renderDistance: '12' } }]))
  const parse = (fluidity: unknown): PackFluidity | undefined =>
    validatePackManifest({
      formatVersion: 1,
      name: 'P',
      version: '1',
      minecraft: '1.21.1',
      neoforge: '21.1.1',
      files: [{ path: 'shaderpacks/Complementary_r5.zip', sha1: 'a'.repeat(40), size: 1 }],
      client: { resourcePacks: [], presets, fluidity }
    }).client?.fluidity
  let dir: string
  let state: PackState
  const open = (fluidity?: FluidityConfig, horizon: HorizonConfig | null = null) =>
    applyClientDefaults({ instanceDir: dir, state, choice: 'ultra', fluidity, horizon, minecraft: '1.21.1', log: () => {} })

  beforeEach(async () => {
    PC = pc('NVIDIA GeForce GTX 1050 Ti', 60)
    dir = await mkdtemp(join(tmpdir(), 'mirai-fluidity-'))
    for (const d of ['config', 'shaderpacks']) await mkdir(join(dir, d))
    for (const f of ['Complementary_r5.zip', 'Outro_v1.zip']) await writeFile(join(dir, 'shaderpacks', f), makeZip([{ name: 'shaders/shaders.properties', data: Buffer.from('profile.P = Q=2\n') }]))
    await writeFile(join(dir, 'options.txt'), 'renderDistance:12\n')
    state = { client: { resourcePacks: [], presets, shaders: [COMP], horizon: MOD, fluidity: PACK } } as unknown as PackState
  })
  afterEach(() => rm(dir, { recursive: true, force: true }))

  it('o bloco do manifesto é conferido, e o incompleto fica de fora sem derrubar o pack', () => {
    expect(parse(PACK)).toEqual(PACK)
    expect(parse({ ...PACK, steps: [{ scale: 20, loss: 1 }] })).toBeUndefined()
    expect(parse({ ...PACK, pixels: { complementary: 0.5 } })).toBeUndefined()
    expect(parse({ ...PACK, passMs: 'x' })).toBeUndefined()
  })

  it('o tamanho da imagem sai da mesma conta ao abrir o jogo', async () => {
    expect((await open()).scale).toBe(67)
    expect((await open({ response: true, upscale: 100 })).scale).toBe(100)
    delete state.client!.fluidity
    expect((await open()).scale).toBe(100)
  })

  it('shader escolhido dentro do jogo: a imagem dele fica inteira, a não ser que o jogador peça', async () => {
    await open()
    await writeFile(join(dir, 'config', 'iris.properties'), 'shaderPack=Outro_v1.zip\nenableShaders=true\n')
    expect((await open()).scale).toBe(100)
    expect((await open({ response: true, upscale: 77 })).scale).toBe(77)
  })

  it('a página mostra o que vale, a sugestão e o FPS de cada tamanho', async () => {
    const s = (await graphicsStatus('ultra', dir, state, null, DEFAULT_SHADER, DEFAULT_HORIZON, { response: false, upscale: 77 })).fluidity!
    expect(s).toMatchObject({ config: { response: false, upscale: 77 }, scale: 77, suggested: 67 })
    expect(s.options.map((o) => o.scale)).toEqual([100, 77, 67])
    const values = s.options.map((o) => o.fps!)
    expect([...values].sort((a, b) => a - b)).toEqual(values)
    delete state.client!.fluidity
    expect((await graphicsStatus('ultra', dir, state)).fluidity).toBeNull()
  })

  it('grava o arquivo que o mod relê', async () => {
    await rm(join(dir, 'config'), { recursive: true })
    await applyFluidity(dir, false, 77)
    expect(JSON.parse(await readFile(join(dir, FLUIDITY_FILE), 'utf8'))).toEqual({ resposta: false, escala: 77 })
  })
})

describe('janela de carregamento do NeoForge', () => {
  const FML = '#Early window control\n# Should we control the window\nearlyWindowControl = true\nmaxThreads = -1\nearlyWindowMaximized = true\n'

  it('sai em placa NVIDIA e fica nas outras, sem mexer no resto do arquivo', () => {
    expect(withLoadingWindow(FML, true)).toBe(FML.replace('earlyWindowControl = true', 'earlyWindowControl = false'))
    expect(withLoadingWindow(FML, false)).toBeNull()
  })

  it('volta quando o PC troca de placa, e não regrava o que já está certo', () => {
    const off = withLoadingWindow(FML, true)!
    expect(withLoadingWindow(off, true)).toBeNull()
    expect(withLoadingWindow(off, false)).toBe(FML)
  })

  it('reconhece no log que a janela do jogo apareceu', () => {
    expect(gameWindowOpened('[03:45:56] [Render thread/INFO] [com.mojang.blaze3d.platform.Window/]: OpenGL Vendor: NVIDIA Corporation')).toBe(true)
    expect(gameWindowOpened('[03:45:30] [main/INFO]: Loading Minecraft 1.21.1')).toBe(false)
  })

  it('no disco: sem o arquivo, vale o padrão do NeoForge', async () => {
    const { applyLoadingWindow } = await import('../src/main/fluidity')
    const dir = await mkdtemp(join(tmpdir(), 'mirai-fml-'))
    try {
      expect(await applyLoadingWindow(dir, true)).toBe(true)
      await mkdir(join(dir, 'config'), { recursive: true })
      await writeFile(join(dir, LOADER_FILE), FML, 'utf8')
      expect(await applyLoadingWindow(dir, true)).toBe(false)
      expect(await readFile(join(dir, LOADER_FILE), 'utf8')).toContain('earlyWindowControl = false')
      expect(await applyLoadingWindow(dir, false)).toBe(true)
      expect(await readFile(join(dir, LOADER_FILE), 'utf8')).toBe(FML)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
