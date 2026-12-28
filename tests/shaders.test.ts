import { mkdir, mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { classifyHardware, vendorOf, type GraphicsChoice, type HardwareInfo } from '../src/shared/graphics'
import { DEFAULT_HUD, hudFile, normalizeHud } from '../src/shared/hud'
import { DEFAULT_SHADER, fitShader, nearGoal, recommendedLevel, sameSite, SHADER_LEVELS } from '../src/shared/shaders'
import type { PackShader, PackState } from '../src/shared/types'
import { validatePackManifest } from '../src/main/modpack-core'
import { makeZip } from './helpers'

vi.mock('electron', () => ({ app: { getPath: () => tmpdir() }, dialog: {}, BrowserWindow: { getAllWindows: () => [] } }))
vi.mock('../src/main/hardware', () => ({ detectHardware: async () => PC, preferDedicatedGpu: async () => 'unchanged' }))

const pc = (gpu: string, vramMb: number | null, cpu = 'AMD Ryzen 5 3600 6-Core Processor', threads = 12): HardwareInfo => ({
  gpus: [{ name: gpu, vendor: vendorOf(gpu), vramMb }],
  ramMb: 16 * 1024,
  threads,
  cpu,
  display: { width: 1920, height: 1080, refreshHz: 144 }
})
const PC = pc('NVIDIA GeForce GTX 1660', 6144)

const levels = (ms?: number[]): PackShader['levels'] =>
  Object.fromEntries(SHADER_LEVELS.map((l, i) => [l, { profile: l.toUpperCase().replace('-', '_'), ...(ms ? { gpuMs: ms[i] } : {}) }])) as PackShader['levels']
const shader = (id: string, ms?: number[]): PackShader => ({
  id,
  name: id,
  author: 'autor',
  page: 'https://exemplo.com',
  file: `${id}_v1.zip`,
  source: { type: 'pack' },
  levels: levels(ms)
})

describe('recomendação por shader', () => {
  const v = classifyHardware(PC)

  it('o recomendado geral segue a análise do PC', () => {
    expect(fitShader(shader(DEFAULT_SHADER, [11, 9, 8, 6.5, 6]), v)).toMatchObject({ level: v.preset, heavy: false, measured: true })
  })

  it('um shader pesado pede um nível menor que um leve', () => {
    const v60 = classifyHardware({ ...PC, display: { ...PC.display!, refreshHz: 60 } })
    const light = fitShader(shader('leve', [14, 12, 10, 8, 6]), v60)
    const heavy = fitShader(shader('pesado', [60, 40, 25, 14, 10]), v60)
    expect(light.level).toBe('alto') // 6 GB de vídeo param no Alto, como na recomendação geral
    expect(heavy.level).toBe('baixo')
    expect(heavy.fps.ultra!).toBeLessThan(light.fps.ultra!)
  })

  it('monitor de 120 Hz ou mais pede mais FPS, então um nível menor', () => {
    const f = fitShader(shader('leve', [14, 12, 9, 6.5, 6]), v)
    expect(f.level).toBe('baixo')
    expect(f.fps.baixo!).toBeGreaterThanOrEqual(85)
  })

  it('a meta são os quadros do monitor, no visual mais bonito que os entrega', () => {
    const at = (gpu: string, vram: number, refreshHz: number) => {
      const hw = { ...pc(gpu, vram, 'AMD Ryzen 7 7800X3D 8-Core Processor', 16), display: { width: 1920, height: 1080, refreshHz } }
      return classifyHardware(hw, recommendedLevel(shader(DEFAULT_SHADER, [11.4, 9.2, 7.8, 6.5, 6.2])))
    }
    // Em 60 Hz sobra placa: a tabela de notas daria o Médio e deixaria beleza na mesa.
    expect(at('NVIDIA GeForce GTX 1660', 6144, 60)).toMatchObject({ preset: 'alto', memoryCap: 'alto' })
    expect(at('NVIDIA GeForce RTX 4060', 8192, 60).preset).toBe('ultra')
    // Quanto mais Hz, mais leve; e nunca abaixo do que rende quadros.
    expect([60, 100, 144, 240].map((hz) => at('NVIDIA GeForce RTX 2060', 8192, hz).preset)).toEqual(['ultra', 'ultra', 'alto', 'baixo'])
    expect(at('NVIDIA GeForce RTX 4060', 8192, 144).reasons.map((r) => r.key)).toContain('hw.goal')
    expect(at('NVIDIA GeForce GTX 1050 Ti', 4096, 144).reasons.map((r) => r.key)).toContain('hw.goalClose')
  })

  it('sem alcançar a meta, só desce enquanto isso rende quadros', () => {
    const fps: Record<string, number> = { a: 80, b: 96, c: 100, d: 101 }
    expect(nearGoal(Object.keys(fps), (k) => fps[k], v)).toBe('b')
    // Processador no limite: baixar o nível não traria mais quadros, então fica o mais bonito.
    expect(nearGoal(['a', 'b', 'c'], () => 90, v)).toBe('a')
  })

  it('o shader só sai da recomendação quando nem o nível mais leve chega a 60 FPS', () => {
    const general = recommendedLevel(shader(DEFAULT_SHADER, [11.4, 9.2, 7.8, 6.5, 6.2]))
    expect(classifyHardware(pc('NVIDIA GeForce GTX 1050 Ti', 4096), general).preset).toBe('muito-baixo')
    expect(classifyHardware(pc('Intel(R) UHD Graphics 620', null), general).preset).toBe('minimo')
    // Pack sem medição: vale a tabela de notas, como antes.
    expect(classifyHardware(PC, recommendedLevel(shader(DEFAULT_SHADER))).preset).toBe(v.preset)
  })

  it('quem escolhe um shader nunca recebe o nível sem shader, mas é avisado do peso', () => {
    const weak = classifyHardware(pc('Intel(R) UHD Graphics 620', null, 'Intel(R) Core(TM) i3-8130U CPU @ 2.20GHz', 4))
    expect(weak.preset).toBe('minimo')
    expect(fitShader(shader('pesado', [60, 40, 25, 14, 10]), weak)).toMatchObject({ level: 'muito-baixo', heavy: true })
  })

  it('a estimativa acompanha a placa e para no processador', () => {
    const s = shader('x', [12, 10, 9, 8, 7])
    const strong = fitShader(s, classifyHardware(pc('NVIDIA GeForce RTX 4080', 16384)))
    expect(strong.fps.ultra!).toBeGreaterThan(fitShader(s, v).fps.ultra!)
    expect(strong.fps['muito-baixo']!).toBeLessThanOrEqual(200)
  })

  it('sem medição, sugere um nível abaixo do geral e não inventa FPS', () => {
    const f = fitShader(shader('novo'), v)
    expect(f).toMatchObject({ measured: false, fps: {} })
    expect(SHADER_LEVELS.indexOf(f.level as never)).toBeGreaterThan(SHADER_LEVELS.indexOf(v.preset as never))
  })

  it('pouca memória de vídeo limita qualquer shader', () => {
    expect(fitShader(shader('leve', [4, 4, 4, 4, 4]), classifyHardware(pc('NVIDIA GeForce GTX 1050', 2048))).level).toBe('baixo')
  })
})

describe('client.shaders no manifesto', () => {
  const presets = Object.fromEntries(['ultra', 'alto', 'medio', 'baixo', 'muito-baixo', 'minimo'].map((p) => [p, { shader: 'shaderpacks/c.zip', profile: 'LOW' }]))
  const sha1 = 'a'.repeat(40)
  const base = { name: 'S', author: 'A', page: 'https://x.com', levels: levels([1, 2, 3, 4, 5]) }
  const parse = (shaders: unknown): PackShader[] | undefined =>
    validatePackManifest({
      formatVersion: 1,
      name: 'P',
      version: '1',
      minecraft: '1.21.1',
      neoforge: '21.1.1',
      files: [{ path: 'shaderpacks/c.zip', sha1, size: 1 }],
      client: { resourcePacks: [], presets, shaders }
    }).client?.shaders

  it('aceita as três origens', () => {
    const out = parse([
      { ...base, id: 'a', file: 'shaderpacks/c.zip', source: { type: 'pack' }, about: { pt: 'Bonito.' } },
      { ...base, id: 'b', file: 'shaderpacks/Sh v1 (ed).zip', source: { type: 'download', url: 'https://x.com/b.zip', sha1, size: 10 } },
      { ...base, id: 'c', source: { type: 'page', match: 'iterationT' } }
    ])
    expect(out?.map((s) => [s.id, s.file, s.source.type])).toEqual([
      ['a', 'c.zip', 'pack'],
      ['b', 'Sh v1 (ed).zip', 'download'],
      ['c', null, 'page']
    ])
    expect(out![0].about).toEqual({ pt: 'Bonito.' })
  })

  it('descarta o que é inseguro ou incompleto, sem derrubar o pack', () => {
    const dl = { type: 'download', url: 'https://x.com/b.zip', sha1, size: 10 }
    expect(
      parse([
        { ...base, id: 'fora', file: 'shaderpacks/../mods/x.zip', source: dl },
        { ...base, id: 'http', file: 'shaderpacks/b.zip', source: { ...dl, url: 'http://x.com/b.zip' } },
        { ...base, id: 'semhash', file: 'shaderpacks/b.zip', source: { ...dl, sha1: 'x' } },
        { ...base, id: 'naoesta', file: 'shaderpacks/d.zip', source: { type: 'pack' } },
        { ...base, id: 'semnivel', file: 'shaderpacks/c.zip', source: { type: 'pack' }, levels: { ultra: { profile: 'X' } } },
        { ...base, id: 'JS', file: 'shaderpacks/c.zip', source: { type: 'pack' }, page: 'javascript:alert(1)' },
        null
      ])
    ).toBeUndefined()
  })
})

describe('troca de shader pelo launcher, abrindo o jogo de verdade', async () => {
  const { applyClientDefaults, graphicsStatus, requestShaderChange } = await import('../src/main/graphics')
  const { ensureShader, findShaderZip, shaderFile } = await import('../src/main/shaders')
  let dir: string
  let server: Server
  let hits = 0
  const nested = makeZip([{ name: 'Eclipse-abc/shaders/shaders.properties', data: Buffer.from('profile.MEDIO = SOMBRA:1 !NUVENS\n') }])
  const COMP = 'ComplementaryReimagined_r5.10.1.zip'
  let state: PackState

  const iris = (): Promise<string> => readFile(join(dir, 'config/iris.properties'), 'utf8')
  const open = (id: string, choice: GraphicsChoice = 'medio'): Promise<unknown> => applyClientDefaults({ instanceDir: dir, state, choice, shader: id, minecraft: '1.21.1', log: () => {} })
  const byId = (id: string): PackShader => state.client!.shaders!.find((s) => s.id === id)!

  beforeEach(async () => {
    hits = 0
    dir = await mkdtemp(join(tmpdir(), 'mirai-shaders-'))
    await mkdir(join(dir, 'config'))
    await mkdir(join(dir, 'shaderpacks'))
    await writeFile(join(dir, 'shaderpacks', COMP), makeZip([{ name: 'shaders/shaders.properties', data: Buffer.from('profile.MEDIO = Q=2\n') }]))
    await writeFile(join(dir, 'shaderpacks', 'photon_v1.zip'), makeZip([{ name: 'shaders/shaders.properties', data: Buffer.from('profile.MEDIO = VL !DOF\nprofile.MUITO_BAIXO = !VL\n') }]))
    server = createServer((_q, res) => (hits++, res.end(nested)))
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    const preset = { shader: `shaderpacks/${COMP}`, profile: 'MEDIO', options: { renderDistance: '10' } }
    const remote: PackShader = {
      ...shader('eclipse'),
      file: 'Eclipse.zip',
      source: { type: 'download', url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/e.zip`, sha1: createHash('sha1').update(nested).digest('hex'), size: nested.length }
    }
    state = {
      client: {
        resourcePacks: [],
        presets: { ultra: preset, alto: preset, medio: preset, baixo: preset, 'muito-baixo': preset, minimo: { ...preset, enabled: false } },
        shaders: [
          { ...shader(DEFAULT_SHADER, [11, 9, 8, 6.5, 6]), file: COMP },
          { ...shader('photon', [12, 10, 9, 8, 7]), file: 'photon_v1.zip' },
          { ...shader('bliss'), file: 'bliss.zip', levels: Object.fromEntries(SHADER_LEVELS.map((l) => [l, { shaderOptions: { NIVEL: l } }])) as unknown as PackShader['levels'] },
          remote,
          { ...shader('iterationt'), file: null, source: { type: 'page', match: 'iterationT' } }
        ]
      }
    } as unknown as PackState
  })
  afterEach(async () => {
    await new Promise((r) => server.close(r))
    await rm(dir, { recursive: true, force: true })
  })

  it('escolher outro shader no launcher troca, e voltar também', async () => {
    await open(DEFAULT_SHADER)
    await open('photon')
    expect(await iris()).toContain('shaderPack=photon_v1.zip')
    expect(await readFile(join(dir, 'shaderpacks/photon_v1.zip.txt'), 'utf8')).toMatch(/VL=true[\s\S]*DOF=false/)
    await open(DEFAULT_SHADER)
    expect(await iris()).toContain(`shaderPack=${COMP}`)
  })

  it('o que o jogador escolheu no jogo continua, até ele pedir o do launcher de volta', async () => {
    await open('photon')
    await writeFile(join(dir, 'config/iris.properties'), `enableShaders=true\nshaderPack=${COMP}\n`)
    await open('photon')
    expect(await iris()).toContain(`shaderPack=${COMP}`)
    const s = await graphicsStatus('medio', dir, state, null, 'photon')
    expect(s.applied).toMatchObject({ shaderId: DEFAULT_SHADER, customized: true, pendingShader: false })
    await requestShaderChange(dir)
    expect((await graphicsStatus('medio', dir, state, null, 'photon')).applied?.pendingShader).toBe(true)
    await open('photon')
    expect(await iris()).toContain('shaderPack=photon_v1.zip')
  })

  it('os ajustes do jogador no shader escolhido sobrevivem às próximas aberturas', async () => {
    await open('photon')
    const txt = join(dir, 'shaderpacks/photon_v1.zip.txt')
    await writeFile(txt, 'VL=true\nDOF=false\nBRILHO=1.3\n')
    await open('photon')
    expect(await readFile(txt, 'utf8')).toContain('BRILHO=1.3')
  })

  it('trocar de shader e voltar mantém os ajustes de cada um; outro nível ou a versão nova, não', async () => {
    const txt = join(dir, 'shaderpacks/photon_v1.zip.txt')
    await open('photon')
    await writeFile(txt, 'VL=true\nDOF=false\nBRILHO=1.3\n')
    await open(DEFAULT_SHADER)
    await open('photon')
    expect(await readFile(txt, 'utf8')).toMatch(/VL=true[\s\S]*BRILHO=1.3/)
    // Pelo jogo também: escolheu o Complementary lá e pediu o Photon de volta no launcher.
    await writeFile(join(dir, 'config/iris.properties'), `enableShaders=true\nshaderPack=${COMP}\n`)
    await requestShaderChange(dir)
    await open('photon')
    expect(await iris()).toContain('shaderPack=photon_v1.zip')
    expect(await readFile(txt, 'utf8')).toContain('BRILHO=1.3')
    await open(DEFAULT_SHADER, 'muito-baixo')
    await open('photon', 'medio')
    expect(await readFile(txt, 'utf8')).not.toContain('BRILHO')
  })

  it('shader sem perfis recebe só as opções do nível', async () => {
    await writeFile(join(dir, 'shaderpacks/bliss.zip'), makeZip([{ name: 'shaders/shaders.properties', data: Buffer.from('oldLighting=false\n') }]))
    await open('bliss', 'baixo')
    expect(await readFile(join(dir, 'shaderpacks/bliss.zip.txt'), 'utf8')).toContain('NIVEL=baixo')
  })

  it('o nível mínimo é sem shader, com qualquer um', async () => {
    await open('photon', 'minimo')
    expect(await iris()).toContain('enableShaders=false')
  })

  it('baixa do endereço oficial uma vez só e entende o zip com pasta dentro', async () => {
    expect(await shaderFile(dir, byId('eclipse'))).toBeNull()
    await ensureShader(dir, byId('eclipse'))
    await ensureShader(dir, byId('eclipse'))
    expect(hits).toBe(1)
    await open('eclipse')
    expect(await iris()).toContain('shaderPack=Eclipse.zip')
    expect(await readFile(join(dir, 'shaderpacks/Eclipse.zip.txt'), 'utf8')).toMatch(/SOMBRA=1[\s\S]*NUVENS=false/)
  })

  it('arquivo trocado no caminho é recusado, e o jogo abre com o recomendado', async () => {
    const eclipse = byId('eclipse')
    ;(eclipse.source as { sha1: string }).sha1 = 'b'.repeat(40)
    await expect(ensureShader(dir, eclipse)).rejects.toThrow()
    await expect(stat(join(dir, 'shaderpacks/Eclipse.zip'))).rejects.toThrow()
    await open('eclipse')
    expect(await iris()).toContain(`shaderPack=${COMP}`)
  }, 20_000)

  it('versão nova do shader baixado substitui a antiga', async () => {
    await ensureShader(dir, byId('eclipse'))
    await ensureShader(dir, { ...byId('eclipse'), file: 'Eclipse2.zip' })
    await expect(stat(join(dir, 'shaderpacks/Eclipse.zip'))).rejects.toThrow()
    expect(await shaderFile(dir, { ...byId('eclipse'), file: 'Eclipse2.zip' })).toBe('Eclipse2.zip')
  })

  it('acha o shader que o jogador baixou: o mais novo que confere por dentro', async () => {
    const zip = (profile: string): Buffer => makeZip([{ name: 'shaders/shaders.properties', data: Buffer.from(`profile.${profile} = X=1\n`) }])
    const at = async (name: string, data: Buffer, when: number): Promise<void> => {
      await writeFile(join(dir, name), data)
      await utimes(join(dir, name), when, when)
    }
    await at('iterationT 3.1.0.zip', zip('MEDIO'), 1000)
    await at('iterationT_3.2.0 (1).zip', zip('MEDIO'), 2000)
    await at('iterationT fotos.zip', zip('OUTRO'), 3000)
    await at('outro.zip', zip('MEDIO'), 4000)
    expect(await findShaderZip(dir, byId('iterationt'))).toBe(join(dir, 'iterationT_3.2.0 (1).zip'))
  })
})

describe('medidor de FPS', () => {
  it('conserta o que vier errado', () => {
    expect(normalizeHud(null)).toEqual(DEFAULT_HUD)
    const h = normalizeHud({ enabled: true, position: 'meio', show: { fps: false, temp_gpu: 'sim', outro: true } })
    expect(h).toEqual({ ...DEFAULT_HUD, enabled: true, show: { ...DEFAULT_HUD.show, fps: false } })
  })

  it('grava no formato do mod', () => {
    const file = JSON.parse(hudFile({ ...DEFAULT_HUD, enabled: true, position: 'baixo-direita' })) as Record<string, unknown>
    expect(file).toEqual({ ligado: true, posicao: 'baixo-direita', mostrar: DEFAULT_HUD.show })
  })
})

describe('página do autor', () => {
  it('só o site do autor abre dentro do launcher', () => {
    const page = 'https://www.autor.cn/shaderpacks/12'
    expect(sameSite('https://static.autor.cn/arquivo.zip?sign=1', page)).toBe(true)
    expect(sameSite('https://www.autor.cn/', page)).toBe(true)
    expect(sameSite('https://autor.cn.outro.com/', page)).toBe(false)
    expect(sameSite('https://anuncio.com/', page)).toBe(false)
    expect(sameSite('file:///C:/Windows', page)).toBe(false)
    expect(sameSite('nada', 'nada')).toBe(false)
  })
})
