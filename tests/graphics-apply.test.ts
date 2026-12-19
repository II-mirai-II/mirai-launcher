import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GraphicsChoice } from '../src/shared/graphics'
import type { PackState } from '../src/shared/types'
import { makeZip } from './helpers'

/** O PC de teste é sempre o mesmo: a análise dá um nível com shaders ligados. */
vi.mock('../src/main/hardware', () => ({
  detectHardware: async () => ({
    gpus: [{ name: 'NVIDIA GeForce RTX 3060', vendor: 'nvidia', vramMb: 12288 }],
    ramMb: 32 * 1024,
    threads: 12,
    cpu: 'AMD Ryzen 5 5600 6-Core Processor'
  }),
  preferDedicatedGpu: async () => 'unchanged'
}))

const { applyClientDefaults, listShaderPacks, requestGraphicsRestore } = await import('../src/main/graphics')

const PACK = 'ComplementaryReimagined_r5.10.1.zip'
const preset = (enabled: boolean) => ({ shader: `shaderpacks/${PACK}`, profile: 'LOW', enabled, options: {}, sodium: {} })
const state = {
  client: {
    resourcePacks: [],
    presets: { ultra: preset(true), alto: preset(true), medio: preset(true), baixo: preset(true), 'muito-baixo': preset(false), minimo: preset(false) }
  }
} as unknown as PackState

describe('shader escolhido pelo jogador, abrindo o jogo de verdade', () => {
  let dir: string
  const iris = async (): Promise<string> => readFile(join(dir, 'config/iris.properties'), 'utf8')
  const open = (choice: GraphicsChoice = 'auto') => applyClientDefaults({ instanceDir: dir, state, choice, minecraft: '1.21.1', log: () => {} })
  /** O Iris grava isto quando o jogador aplica um shader na tela dele. */
  const pick = (shader: string, enabled = true) => writeFile(join(dir, 'config/iris.properties'), `enableShaders=${enabled}\nshaderPack=${shader}\n`)
  const addZip = (name: string) =>
    writeFile(join(dir, 'shaderpacks', name), makeZip([{ name: 'shaders/shaders.properties', data: Buffer.from('profile.LOW = SHADOW_QUALITY=0\n') }]))

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'mirai-shader-'))
    await mkdir(join(dir, 'config'))
    await mkdir(join(dir, 'shaderpacks'))
    await addZip(PACK)
  })
  afterEach(() => rm(dir, { recursive: true, force: true }))

  it('instalação nova recebe o Complementary', async () => {
    await open()
    expect(await iris()).toContain(`shaderPack=${PACK}`)
  })

  it('outro shader em .zip continua depois de abrir várias vezes', async () => {
    await open()
    await addZip('BSL_v10.zip')
    await pick('BSL_v10.zip')
    for (let i = 0; i < 3; i++) await open()
    expect(await iris()).toContain('shaderPack=BSL_v10.zip')
  })

  it('shader em pasta (zip extraído) continua', async () => {
    await open()
    await mkdir(join(dir, 'shaderpacks', 'Solas Shader', 'shaders'), { recursive: true })
    await pick('Solas Shader')
    for (let i = 0; i < 3; i++) await open()
    expect(await iris()).toContain('shaderPack=Solas Shader')
  })

  it('quem já usava outro shader antes do primeiro registro não é trocado na segunda abertura', async () => {
    await addZip('BSL_v10.zip')
    await pick('BSL_v10.zip')
    for (let i = 0; i < 3; i++) await open()
    expect(await iris()).toContain('shaderPack=BSL_v10.zip')
  })

  it('shader do jogador atualizado segue a versão nova e continua dele', async () => {
    await open()
    await addZip('BSL_v10.1.zip')
    await pick('BSL_v10.zip')
    for (let i = 0; i < 3; i++) await open()
    expect(await iris()).toContain('shaderPack=BSL_v10.1.zip')
  })

  it.each([true, false])('trocar o nível no launcher não troca, liga nem desliga o shader do jogador (ligado: %s)', async (enabled) => {
    await open()
    await addZip('BSL_v10.zip')
    await pick('BSL_v10.zip', enabled)
    for (const choice of ['alto', 'minimo', 'minimo', 'baixo', 'auto'] as const) {
      await open(choice)
      expect(await iris()).toBe(`enableShaders=${enabled}\nshaderPack=BSL_v10.zip\n`)
    }
  })

  it('trocar o nível quando o shader do jogador ganhou versão nova: segue a versão e continua ligado', async () => {
    await open()
    await addZip('BSL_v10.1.zip')
    await pick('BSL_v10.zip')
    await open('minimo')
    expect(await iris()).toMatch(/enableShaders=true[\s\S]*shaderPack=BSL_v10\.1\.zip/)
  })

  it('com o Complementary, trocar o nível aplica o ligado ou desligado do nível', async () => {
    await open()
    await open('minimo')
    expect(await iris()).toContain('enableShaders=false')
    // O jogador liga no jogo: o nível não mudou, então fica ligado.
    await pick(PACK)
    for (let i = 0; i < 2; i++) await open('minimo')
    expect(await iris()).toContain('enableShaders=true')
    await open('baixo')
    expect(await iris()).toContain('enableShaders=true')
  })

  it.each([
    ['minimo', true],
    ['alto', false]
  ] as const)('já usava o Complementary antes do launcher cuidar do shader (nível %s, ligado: %s): fica como o jogador deixou', async (level, enabled) => {
    await pick(PACK, enabled)
    const shaders = { choice: level, tier: level, shaderPack: '', enabled, profile: '', options: {}, policyKey: '', customized: true, appliedAt: 1 }
    await writeFile(join(dir, '.mirai-graphics.json'), JSON.stringify({ offeredPacks: [], shaders }))
    for (let i = 0; i < 3; i++) await open(level)
    expect(await iris()).toContain(`enableShaders=${enabled}`)
    expect(await iris()).toContain(`shaderPack=${PACK}`)
  })

  it('"Restaurar recomendado" volta ao shader do pack', async () => {
    await open()
    await addZip('BSL_v10.zip')
    await pick('BSL_v10.zip')
    await open()
    await requestGraphicsRestore(dir)
    await open()
    expect(await iris()).toContain(`shaderPack=${PACK}`)
  })

  it.each(['', `${PACK}|LOW|true|{}`])('registro gravado errado por um launcher antigo (chave "%s") não troca o shader', async (policyKey) => {
    await addZip('BSL_v10.zip')
    await pick('BSL_v10.zip')
    const shaders = { choice: 'auto', tier: 'medio', shaderPack: 'BSL_v10.zip', enabled: true, profile: '', options: {}, policyKey, customized: true, appliedAt: 1 }
    await writeFile(join(dir, '.mirai-graphics.json'), JSON.stringify({ offeredPacks: [], shaders }))
    for (let i = 0; i < 2; i++) await open()
    expect(await iris()).toContain('shaderPack=BSL_v10.zip')
  })

  it('lista zips e pastas com shaders/, como o Iris', async () => {
    await mkdir(join(dir, 'shaderpacks', 'Pasta', 'shaders'), { recursive: true })
    await mkdir(join(dir, 'shaderpacks', 'sem-shader'))
    await writeFile(join(dir, 'shaderpacks', `${PACK}.txt`), '')
    expect((await listShaderPacks(join(dir, 'shaderpacks'))).sort()).toEqual([PACK, 'Pasta'])
  })
})
