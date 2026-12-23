import { describe, expect, it } from 'vitest'
import {
  applyResourcePacks,
  isPackCompatible,
  resourcePackFormat,
  classifyHardware,
  displayFactor,
  normalizeGraphicsChoice,
  packBaseName,
  parseProperties,
  planShaders,
  planVideo,
  policyKey,
  presetForCpu,
  readJsonPath,
  readOption,
  setProperties,
  shaderProfileOptions,
  targetVideo,
  vendorOf,
  writeJsonPath,
  type GpuInfo,
  type GraphicsRecord,
  type HardwareInfo,
  type PresetPolicy,
  type ShaderPlanInput
} from '../src/shared/graphics'
import { cpuScore, gpuScore } from '../src/shared/hardware-score'
import { parseWindowsBattery, parseWindowsGpus } from '../src/main/hardware'

const gpu = (name: string, vramGb: number | null = null): GpuInfo => ({ name, vendor: vendorOf(name), vramMb: vramGb === null ? null : vramGb * 1024 })
const hw = (gpus: GpuInfo[], over: Partial<HardwareInfo> = {}): HardwareInfo => ({
  gpus,
  ramMb: 16 * 1024 - 300,
  threads: 12,
  cpu: 'AMD Ryzen 5 5600 6-Core Processor',
  ...over
})
const presetOf = (gpus: GpuInfo[], over?: Partial<HardwareInfo>) => classifyHardware(hw(gpus, over)).preset
const ram = (gib: number) => ({ ramMb: gib * 1024 - 300 })

describe('nota da placa de vídeo', () => {
  it.each([
    ['NVIDIA GeForce GTX 1060 6GB', 100],
    ['NVIDIA GeForce GTX 1060 3GB', 92],
    ['NVIDIA GeForce GTX 1660', 112],
    ['NVIDIA GeForce GTX 1660 SUPER', 125],
    ['NVIDIA GeForce RTX 3060', 180],
    ['NVIDIA GeForce RTX 3060 Ti', 230],
    ['NVIDIA GeForce RTX 4070 SUPER', 370],
    ['NVIDIA GeForce RTX 3060 Laptop GPU', 148],
    ['NVIDIA GeForce RTX 4090 Laptop GPU', 403],
    ['NVIDIA GeForce GTX 1650 with Max-Q Design', 51],
    ['NVIDIA GeForce GT 1030', 22],
    ['AMD Radeon RX 6600', 144],
    ['AMD Radeon RX 6600M', 115],
    ['AMD Radeon RX 7900 XTX', 468],
    ['Radeon RX 580 Series', 80],
    ['AMD Radeon 780M Graphics', 50],
    ['AMD Radeon(TM) Vega 8 Graphics', 19],
    ['Intel(R) Arc(TM) A750 Graphics', 105],
    ['Intel(R) Arc(TM) 140V GPU (16GB)', 49],
    ['Intel(R) Iris(R) Xe Graphics', 26],
    ['Intel(R) UHD Graphics 620', 9],
    ['Apple M2 Pro', 70]
  ])('%s -> %d', (name, score) => {
    expect(gpuScore(gpu(name)).score).toBe(score)
  })

  it('notebook e vídeo integrado', () => {
    expect(gpuScore(gpu('NVIDIA GeForce RTX 4060 Laptop GPU'))).toMatchObject({ laptop: true, integrated: false })
    expect(gpuScore(gpu('AMD Radeon 780M Graphics'))).toMatchObject({ integrated: true })
    expect(gpuScore(gpu('Intel(R) Arc(TM) A770M Graphics'))).toMatchObject({ laptop: true, integrated: false })
    expect(gpuScore(gpu('Moore Threads MTT S80')).score).toBeNull()
  })
})

describe('nota do processador', () => {
  it.each([
    ['AMD Ryzen 5 5600 6-Core Processor', 120],
    ['AMD Ryzen 5 3600 6-Core Processor', 95],
    ['AMD Ryzen 7 7800X3D 8-Core Processor', 145],
    ['AMD Ryzen 5 3500U with Radeon Vega Mobile Gfx', 66],
    ['Intel(R) Core(TM) i5-8400 CPU @ 2.80GHz', 92],
    ['Intel(R) Core(TM) i5-12400F', 130],
    ['Intel(R) Core(TM) i3-10100 CPU @ 3.60GHz', 90],
    ['Intel(R) Core(TM) i5-10210U CPU @ 1.60GHz', 80],
    ['11th Gen Intel(R) Core(TM) i7-1165G7 @ 2.80GHz', 90],
    ['Intel(R) Core(TM) i7-4790K CPU @ 4.00GHz', 65],
    ['Intel(R) Core(TM) Ultra 7 155H', 120],
    ['Intel(R) Celeron(R) N4020 CPU @ 1.10GHz', 45],
    ['Apple M2', 135]
  ])('%s -> %d', (name, score) => {
    expect(cpuScore(name).score).toBe(score)
  })

  it('modelo desconhecido fica sem nota', () => {
    expect(cpuScore('Snapdragon X Elite - X1E78100 - Qualcomm Oryon CPU').score).toBeNull()
  })

  it('processador -> preset de distância, com limite pelas threads', () => {
    expect(presetForCpu(120, 12)).toBe('ultra')
    expect(presetForCpu(120, 6)).toBe('alto') // ultra pede 8 threads
    expect(presetForCpu(92, 6)).toBe('alto')
    expect(presetForCpu(80, 8)).toBe('medio')
    expect(presetForCpu(130, 4)).toBe('baixo')
    expect(presetForCpu(130, 2)).toBe('minimo')
    expect(presetForCpu(40, 8)).toBe('minimo')
  })
})

describe('preset do PC', () => {
  it.each([
    ['NVIDIA GeForce RTX 4070', 12, 'ultra'],
    ['NVIDIA GeForce RTX 4060', 8, 'alto'],
    ['NVIDIA GeForce RTX 3060', 12, 'alto'],
    ['NVIDIA GeForce RTX 2060', 6, 'medio'],
    ['NVIDIA GeForce RTX 3060 Laptop GPU', 6, 'medio'],
    ['NVIDIA GeForce GTX 1660', 6, 'medio'],
    ['NVIDIA GeForce GTX 1650', 4, 'baixo'],
    ['NVIDIA GeForce GTX 1060 3GB', 3, 'baixo'],
    ['NVIDIA GeForce GTX 1050 Ti', 4, 'muito-baixo'],
    ['NVIDIA GeForce MX450', 2, 'muito-baixo'],
    ['NVIDIA GeForce GT 730', 2, 'minimo'],
    ['AMD Radeon RX 7600', 8, 'alto'],
    ['AMD Radeon RX 9070 XT', 16, 'ultra'],
    ['AMD Radeon RX 6600', 8, 'medio'],
    ['AMD Radeon RX 6500 XT', 4, 'baixo'],
    ['Radeon RX 580 Series', 8, 'baixo'],
    ['AMD Radeon RX 560', 4, 'minimo'],
    ['Intel(R) Arc(TM) A750 Graphics', 8, 'medio'],
    ['Intel(R) Arc(TM) A380 Graphics', 6, 'minimo']
  ])('%s (%d GB) -> %s', (name, vram, expected) => {
    expect(presetOf([gpu(name, vram)])).toBe(expected)
  })

  it('vídeo integrado', () => {
    expect(presetOf([gpu('AMD Radeon 780M Graphics', 0.5)], ram(32))).toBe('muito-baixo')
    expect(presetOf([gpu('Intel(R) Iris(R) Xe Graphics', 0.125)])).toBe('minimo')
    expect(presetOf([gpu('Intel(R) UHD Graphics 620', 0.125)])).toBe('minimo')
    expect(presetOf([gpu('AMD Radeon(TM) Graphics', 0.5)])).toBe('minimo')
  })

  it('notebook híbrido usa a dedicada, avisa que precisa mandar o jogo para ela e não pede medição', () => {
    const v = classifyHardware(hw([gpu('Intel(R) UHD Graphics', 0.125), gpu('NVIDIA GeForce RTX 3060 Laptop GPU', 6)]))
    expect(v).toMatchObject({ preset: 'medio', hybrid: true, laptop: true, needsBenchmark: false })
    expect(v.gpu?.gpu.name).toContain('RTX 3060')
  })

  it('adaptadores virtuais não contam', () => {
    const v = classifyHardware(hw([gpu('Parsec Virtual Display Adapter'), gpu('Microsoft Basic Display Adapter'), gpu('NVIDIA GeForce GTX 1660', 6)]))
    expect(v).toMatchObject({ preset: 'medio', hybrid: false })
  })

  it('monitor: mais pixels pesam no shader, tela pequena alivia', () => {
    expect(displayFactor({ width: 1920, height: 1080, refreshHz: 60 })).toBe(1)
    expect(displayFactor({ width: 2560, height: 1440, refreshHz: 60 })).toBeCloseTo(1.54, 2)
    expect(displayFactor({ width: 3840, height: 2160, refreshHz: 60 })).toBeCloseTo(2.83, 2)
    expect(displayFactor({ width: 1366, height: 768, refreshHz: 60 })).toBeCloseTo(0.68, 2) // limite de 0,6
    expect(displayFactor(null)).toBe(1)
    const at = (width: number, height: number, refreshHz = 60) => ({ display: { width, height, refreshHz } })
    expect(presetOf([gpu('NVIDIA GeForce RTX 3060', 12)], at(2560, 1440))).toBe('medio')
    expect(presetOf([gpu('NVIDIA GeForce RTX 4070', 12)], at(3840, 2160))).toBe('medio')
    expect(presetOf([gpu('AMD Radeon 780M Graphics', 0.5)], at(1366, 768))).toBe('baixo')
  })

  it('monitor rápido e bateria tiram uma folga', () => {
    const at144 = { display: { width: 1920, height: 1080, refreshHz: 144 } }
    // Medido: a GTX 1660 segura o LOW (médio) a 140 FPS. Quem tem placa mais fraca desce um nível.
    expect(presetOf([gpu('NVIDIA GeForce GTX 1660', 6)], at144)).toBe('medio')
    expect(presetOf([gpu('NVIDIA GeForce RTX 3060', 12)], at144)).toBe('medio')
    expect(presetOf([gpu('NVIDIA GeForce GTX 1060 6GB', 6)], at144)).toBe('baixo')
    expect(presetOf([gpu('NVIDIA GeForce GTX 1650', 4)], at144)).toBe('muito-baixo')
    // O Windows chama de 119 Hz muitos monitores de 120.
    const reasons = classifyHardware(hw([gpu('NVIDIA GeForce GTX 1660', 6)], { display: { width: 1920, height: 1080, refreshHz: 119 } })).reasons
    expect(reasons.map((r) => r.key)).toContain('hw.highRefresh')
    const v = classifyHardware(hw([gpu('NVIDIA GeForce RTX 3060', 12)], { battery: true }))
    expect(v).toMatchObject({ preset: 'medio', laptop: true })
    expect(v.reasons.map((r) => r.key)).toContain('hw.battery')
  })

  it('RAM limita', () => {
    const rtx = [gpu('NVIDIA GeForce RTX 4070', 12)]
    expect(presetOf(rtx, ram(8))).toBe('medio')
    expect(presetOf(rtx, ram(6))).toBe('muito-baixo')
    expect(presetOf(rtx, ram(4))).toBe('minimo')
    // Vídeo integrado usa a RAM como memória de vídeo.
    expect(presetOf([gpu('AMD Radeon 8060S Graphics', 0.5)], ram(32))).toBe('medio')
    expect(presetOf([gpu('AMD Radeon 8060S Graphics', 0.5)], ram(8))).toBe('muito-baixo')
  })

  it('pouca VRAM limita', () => {
    expect(presetOf([gpu('NVIDIA GeForce RTX 3060', 4)])).toBe('medio')
    expect(presetOf([gpu('NVIDIA GeForce RTX 4070', 6)])).toBe('alto') // ultra pede 7,5 GB
    expect(presetOf([gpu('NVIDIA GeForce GTX 1060', 1.5)])).toBe('muito-baixo')
  })

  it('processador fraco limita distância e entidades, e o shader fica no máximo um degrau acima', () => {
    const v = classifyHardware(hw([gpu('NVIDIA GeForce RTX 4070', 12)], { cpu: 'Intel(R) Core(TM) i3-6100 CPU @ 3.70GHz', threads: 4 }))
    expect(v).toMatchObject({ preset: 'medio', detailPreset: 'baixo' })
    const mid = classifyHardware(hw([gpu('NVIDIA GeForce RTX 3060', 12)], { cpu: 'Intel(R) Core(TM) i5-8400 CPU @ 2.80GHz', threads: 6 }))
    expect(mid).toMatchObject({ preset: 'alto', detailPreset: 'alto' })
    expect(classifyHardware(hw([gpu('NVIDIA GeForce RTX 4070', 12)], { threads: 2, cpu: 'CPU' }))).toMatchObject({ preset: 'muito-baixo', detailPreset: 'minimo' })
    // Modelo desconhecido: estima pelas threads.
    expect(classifyHardware(hw([gpu('NVIDIA GeForce GTX 1660', 6)], { cpu: 'Processador X' })).scores.cpu).toBe(100)
  })

  it('placa desconhecida: estima pela VRAM com cautela, pede medição e usa a medição quando houver', () => {
    const mtt = [gpu('Moore Threads MTT S80', 16)]
    expect(classifyHardware(hw(mtt))).toMatchObject({ preset: 'medio', needsBenchmark: true, scores: { source: 'vram' } })
    expect(classifyHardware(hw(mtt, { benchmark: { gpu: 'Moore Threads MTT S80', score: 60 } }))).toMatchObject({
      preset: 'muito-baixo',
      needsBenchmark: false,
      scores: { source: 'benchmark', gpu: 60 }
    })
    // Medição de outra placa não vale.
    expect(classifyHardware(hw(mtt, { benchmark: { gpu: 'Outra', score: 400 } })).scores.source).toBe('vram')
    expect(classifyHardware(hw([gpu('Placa Misteriosa')]))).toMatchObject({ preset: 'muito-baixo', needsBenchmark: true, scores: { source: 'none' } })
    expect(classifyHardware(hw([]))).toMatchObject({ preset: 'muito-baixo', needsBenchmark: false })
  })

  it('escolha salva por launcher antigo vira preset', () => {
    expect(normalizeGraphicsChoice('forte')).toBe('alto')
    expect(normalizeGraphicsChoice('fraco')).toBe('muito-baixo')
    expect(normalizeGraphicsChoice('muito-fraco')).toBe('minimo')
    expect(normalizeGraphicsChoice('ultra')).toBe('ultra')
    expect(normalizeGraphicsChoice('lixo')).toBe('auto')
  })
})

describe('leitura do Windows', () => {
  it('pega a VRAM real do registro (o WMI corta em 4 GB) e ignora adaptadores virtuais', () => {
    // Saída real do script num PC com GTX 1660 de 6 GB, Parsec e um monitor virtual.
    const json =
      '{"r":[{"d":"NVIDIA GeForce GTX 1660","q":6442450944,"m":4293918720,"dev":"pci\\\\ven_10de&dev_2184"},{"d":"JZFSDisplayDriver Device","q":null,"m":null,"dev":"JZFSDisplayDriver"},{"d":"Parsec Virtual Display Adapter","q":null,"m":null,"dev":"Root\\\\Parsec\\\\VDA"}],' +
      '"a":[{"n":"Parsec Virtual Display Adapter","ram":null,"pnp":"ROOT\\\\DISPLAY\\\\0000","err":0},{"n":"NVIDIA GeForce GTX 1660","ram":4293918720,"pnp":"PCI\\\\VEN_10DE&DEV_2184&SUBSYS_155119DA&REV_A1\\\\4&1FC990D7&0&0019","err":0},{"n":"JZFSDisplayDriver Device","ram":null,"pnp":"SWD\\\\JZFSDISPLAYDRIVER\\\\JZFS-DISPLAY","err":0}],"b":0}'
    expect(parseWindowsGpus(json)).toEqual([{ name: 'NVIDIA GeForce GTX 1660', vendor: 'nvidia', vramMb: 6144 }])
    expect(parseWindowsBattery(json)).toBe(false)
  })

  it('aceita objeto único no lugar de lista, VRAM binária e placa desativada', () => {
    const json =
      '{"r":{"d":"AMD Radeon RX 580","q":null,"m":[0,0,0,0,2,0,0,0],"dev":"pci\\\\ven_1002&dev_67df"},' +
      '"a":[{"n":"AMD Radeon RX 580","ram":null,"pnp":"PCI\\\\VEN_1002&DEV_67DF&SUBSYS","err":0},{"n":"Intel(R) UHD Graphics 630","ram":1073741824,"pnp":"PCI\\\\VEN_8086&DEV_3E92","err":22}]}'
    expect(parseWindowsGpus(json)).toEqual([{ name: 'AMD Radeon RX 580', vendor: 'amd', vramMb: 8192 }])
  })

  it('bateria: conta do script, ausente em launcher antigo', () => {
    expect(parseWindowsBattery('{"b":1}')).toBe(true)
    expect(parseWindowsBattery('{"r":[]}')).toBe(false)
    expect(parseWindowsBattery('{"b":null}')).toBe(false)
  })
})

// Linhas reais do shaders.properties (Complementary Reimagined r5.10.1; o MakeUp Ultra Fast 9.6b testa a sintaxe "!OPCAO").
const COMPLEMENTARY = `# Profiles
    profile.LOW           = SHADOW_QUALITY=0 shadowDistance=96.0 WATER_REFLECT_QUALITY=2 BLOCK_REFLECT_QUALITY=1 LIGHTSHAFT_QUALI_DEFINE=0 SSAO_QUALI_DEFINE=2 FXAA_DEFINE=-1 DETAIL_QUALITY=2 CLOUD_QUALITY=2 ANISOTROPIC_FILTER=0 COLORED_LIGHTING=0 WORLD_SPACE_REFLECTIONS=-1 ENTITY_SHADOW=-1 RAIN_PUDDLES=0
    profile.MEDIUM        = SHADOW_QUALITY=2 shadowDistance=128.0 WATER_REFLECT_QUALITY=2 BLOCK_REFLECT_QUALITY=1 LIGHTSHAFT_QUALI_DEFINE=1 SSAO_QUALI_DEFINE=2 FXAA_DEFINE=1 DETAIL_QUALITY=2 CLOUD_QUALITY=2 ANISOTROPIC_FILTER=0 COLORED_LIGHTING=0 WORLD_SPACE_REFLECTIONS=-1 ENTITY_SHADOW=-1 RAIN_PUDDLES=0
# Screen Setup
    screen=<empty> <empty> [INFORMATION] SHADER_STYLE <profile> RP_MODE
`
const MAKEUP = `profile.shadowless_low= !SHADOW_CASTING SHADOW_QTY_SLIDER=1 SHADOW_DISTANCE_SLIDER=0 REFLECTION_SLIDER=1 !DOF DOF_STRENGTH=0.09 AO=0 AOSTEPS=5 AO_STRENGTH=0.70 AA_TYPE=0 !MOTION_BLUR REFRACTION=1 SUN_REFLECTION=1 WAVING=1 V_CLOUDS=0 CLOUD_STEPS_AVG=10 CLOUD_VOL_STYLE=0 BLOOM_SAMPLES=3.0 !BLOOM CHROMA_ABER=0 VOL_LIGHT=0 !CLOUD_REFLECTION WATER_ABSORPTION=0.10 COLOR_SCHEME=1 !VANILLA_WATER WATER_COLOR_SOURCE=0 !COLORED_SHADOW MOTION_BLUR_SAMPLES=4 !MATERIAL_GLOSS
profile.low= SHADOW_CASTING SHADOW_QTY_SLIDER=1
`

describe('perfis de shader', () => {
  it('Complementary LOW e MEDIUM viram as opções do .txt do Iris', () => {
    const low = shaderProfileOptions(COMPLEMENTARY, 'LOW')!
    expect(low.SHADOW_QUALITY).toBe('0')
    expect(low.shadowDistance).toBe('96.0')
    expect(low.FXAA_DEFINE).toBe('-1')
    expect(Object.keys(low)).toHaveLength(14)
    expect(shaderProfileOptions(COMPLEMENTARY, 'MEDIUM')!.SHADOW_QUALITY).toBe('2')
  })

  it('MakeUp: "!OPCAO" desliga e "OPCAO" sozinha liga', () => {
    const light = shaderProfileOptions(MAKEUP, 'shadowless_low')!
    expect(light.SHADOW_CASTING).toBe('false')
    expect(light.BLOOM).toBe('false')
    expect(light.V_CLOUDS).toBe('0')
    expect(light.AO).toBe('0')
    expect(shaderProfileOptions(MAKEUP, 'low')!.SHADOW_CASTING).toBe('true')
  })

  it('perfil que inclui outro, e perfil que não existe', () => {
    const text = 'profile.A = X=1 Y=2\nprofile.B = profile.A Y=3 !Z\n'
    expect(shaderProfileOptions(text, 'B')).toEqual({ X: '1', Y: '3', Z: 'false' })
    expect(shaderProfileOptions(text, 'ULTRA')).toBeNull()
  })
})

describe('arquivos .properties', () => {
  it('troca chaves no iris.properties sem mexer no resto', () => {
    const iris = '#This file stores configuration options for Iris\n#Sat Dec 12 14:26:10 BRT 2026\nenableShaders=true\nmaxShadowRenderDistance=32\nshaderPack=\n'
    const out = setProperties(iris, { shaderPack: 'ComplementaryReimagined_r5.10.1.zip', enableShaders: 'true' })
    expect(out).toContain('#Sat Dec 12 14:26:10 BRT 2026\n')
    expect(out).toContain('maxShadowRenderDistance=32\n')
    expect(parseProperties(out).get('shaderPack')).toBe('ComplementaryReimagined_r5.10.1.zip')
  })

  it('fora do ASCII vai escapado (o Java lê .properties em ISO-8859-1) e volta igual', () => {
    const out = setProperties('', { shaderPack: 'Pack v2§8 ção.zip' })
    expect(out).toBe('shaderPack=Pack v2\\u00a78 \\u00e7\\u00e3o.zip\n')
    expect(parseProperties(out).get('shaderPack')).toBe('Pack v2§8 ção.zip')
  })
})

describe('nome do pack sem versão', () => {
  it.each([
    ['ComplementaryReimagined_r5.10.1.zip', 'complementaryreimagined'],
    ['ComplementaryReimagined_r5.11.zip', 'complementaryreimagined'],
    ['MakeUp-UltraFast-9.6b.zip', 'makeupultrafast'],
    ['LowOnFire v26.2§8.zip', 'lowonfire'],
    ['LowOnFire v27.0§8.zip', 'lowonfire'],
    ['Cataclysm Reimagined v1.3.5 for NeoForge.zip', 'cataclysmreimaginedforneoforge'],
    ['waystones_update_7.zip', 'waystonesupdate'],
    ["Icon Xaero's 1.23.zip", 'iconxaeros']
  ])('%s -> %s', (file, base) => {
    expect(packBaseName(file)).toBe(base)
  })
})

describe('quando aplicar os shaders', () => {
  const policy: PresetPolicy = {
    shader: 'ComplementaryReimagined_r5.10.1.zip',
    profile: 'LOW',
    enabled: true,
    shaderOptions: {},
    options: { renderDistance: '10' },
    sodium: {}
  }
  const options = shaderProfileOptions(COMPLEMENTARY, 'LOW')!
  const record: GraphicsRecord = {
    choice: 'auto',
    tier: 'medio',
    shaderPack: policy.shader,
    enabled: true,
    profile: 'LOW',
    options,
    policyKey: policyKey(policy),
    customized: false,
    appliedAt: 1
  }
  const base: ShaderPlanInput = {
    choice: 'auto',
    preset: 'medio',
    policy,
    record,
    iris: { shaderPack: policy.shader, enabled: true },
    txt: { ...options },
    available: [policy.shader]
  }
  const plan = (over: Partial<ShaderPlanInput>) => planShaders({ ...base, ...over })
  // Como o Iris regrava o .txt depois de carregar: só o que difere do padrão do shader.
  const normalized = { SHADOW_QUALITY: '0', shadowDistance: '96.0', BLOCK_REFLECT_QUALITY: '1', LIGHTSHAFT_QUALI_DEFINE: '0', FXAA_DEFINE: '-1', ENTITY_SHADOW: '-1' }
  const medium = { ...policy, profile: 'MEDIUM' }

  it('primeira vez aplica (iris.properties do pack sem shader escolhido)', () => {
    expect(plan({ record: null, iris: { shaderPack: '', enabled: true }, txt: null })).toMatchObject({ action: 'apply', keep: {}, keepEnabled: null })
    expect(plan({ record: null, iris: null, txt: null }).action).toBe('apply')
  })

  it('quem já tinha escolhido um shader antes do launcher fazer isso é respeitado', () => {
    expect(plan({ record: null, iris: { shaderPack: 'BSL_v10.zip', enabled: true }, available: ['BSL_v10.zip', policy.shader] })).toMatchObject({
      action: 'keep',
      customized: true
    })
  })

  it('nada mudou, ou o Iris só limpou o .txt: não mexe', () => {
    expect(plan({})).toMatchObject({ action: 'keep', customized: false })
    expect(plan({ txt: normalized })).toMatchObject({ action: 'keep', customized: false })
    expect(plan({ txt: {} })).toMatchObject({ action: 'keep', customized: false })
  })

  it('o jogador mexeu no jogo e nada mais mudou: respeita', () => {
    expect(plan({ txt: { ...normalized, SHADOW_QUALITY: '2' } })).toMatchObject({ action: 'keep', customized: true })
    expect(plan({ txt: { ...normalized, BLOOM_STRENGTH: '0.5' } })).toMatchObject({ action: 'keep', customized: true })
    expect(plan({ iris: { shaderPack: policy.shader, enabled: false } })).toMatchObject({ action: 'keep', customized: true }) // tecla K
    expect(plan({ iris: { shaderPack: 'BSL_v10.zip', enabled: true }, available: [policy.shader, 'BSL_v10.zip'] })).toMatchObject({
      action: 'keep',
      customized: true
    })
  })

  it('nível ou pack mudou: aplica o preset novo, mas cada opção que o jogador mexeu continua dele', () => {
    const txt = { ...normalized, SHADOW_QUALITY: '2', WAVING_LEAVES: 'false' }
    expect(plan({ preset: 'alto', policy: medium, txt })).toEqual({
      action: 'apply',
      reason: { key: 'shaderWhy.tierChanged', preset: 'alto' },
      keep: { SHADOW_QUALITY: '2', WAVING_LEAVES: 'false' },
      keepEnabled: null
    })
    expect(plan({ policy: { ...policy, profile: 'VERYLOW' }, iris: { shaderPack: policy.shader, enabled: false } })).toMatchObject({
      action: 'apply',
      reason: { key: 'shaderWhy.packChanged' },
      keep: {},
      keepEnabled: false
    })
    expect(plan({ policy: { ...policy, shaderOptions: { WAVING_LEAVES: 'false' } } }).action).toBe('apply')
  })

  it('registro de launcher antigo (faixa e chave sem opções extras) aplica uma vez, com os ajustes do jogador', () => {
    const old = { ...record, tier: 'medio' as const, policyKey: `${policy.shader}|LOW|true`, customized: true }
    expect(plan({ record: old, txt: { ...normalized, WAVING_PLANTS: 'false' } })).toMatchObject({
      action: 'apply',
      reason: { key: 'shaderWhy.packChanged' },
      keep: { WAVING_PLANTS: 'false' }
    })
    expect(plan({ record: { ...record, tier: 'forte' }, preset: 'alto', policy: medium }).action).toBe('apply')
  })

  it('pack atualizou o Complementary: o preset vai para a versão nova com os ajustes do jogador', () => {
    const newer = { ...policy, shader: 'ComplementaryReimagined_r5.11.zip' }
    expect(plan({ policy: newer, available: [newer.shader], txt: { ...normalized, SHADOW_QUALITY: '2' } })).toEqual({
      action: 'apply',
      reason: { key: 'shaderWhy.packChanged' },
      keep: { SHADOW_QUALITY: '2' },
      keepEnabled: null
    })
  })

  it('shader escolhido pelo jogador e atualizado pelo pack: segue para a versão nova', () => {
    expect(
      plan({ iris: { shaderPack: 'BSL_v10.zip', enabled: true }, available: [policy.shader, 'BSL_v10.1.zip'] })
    ).toEqual({ action: 'migrate', from: 'BSL_v10.zip', to: 'BSL_v10.1.zip' })
  })

  it('saída do MakeUp: shader que o pack tirou vira o Complementary do preset', () => {
    const available = [policy.shader]
    const makeup = 'MakeUp-UltraFast-9.6b.zip'
    // Registro antigo que aplicou o MakeUp.
    const old: GraphicsRecord = { ...record, tier: 'fraco', shaderPack: makeup, profile: 'shadowless_low', policyKey: `${makeup}|shadowless_low|true` }
    expect(plan({ record: old, iris: { shaderPack: makeup, enabled: true }, available, txt: {} })).toMatchObject({
      action: 'apply',
      reason: { key: 'shaderWhy.shaderGone' },
      keep: {}
    })
    // O jogador tinha escolhido o MakeUp no jogo.
    expect(plan({ iris: { shaderPack: makeup, enabled: true }, available })).toMatchObject({ action: 'apply', reason: { key: 'shaderWhy.shaderGone' } })
    // Sem registro (instalado antes do launcher cuidar dos shaders).
    expect(plan({ record: null, iris: { shaderPack: makeup, enabled: true }, available, txt: null })).toMatchObject({
      action: 'apply',
      reason: { key: 'shaderWhy.shaderGone' }
    })
  })

  it('escolha mudada no launcher ou "Restaurar recomendado" passam por cima dos ajustes do jogo', () => {
    const txt = { ...normalized, SHADOW_QUALITY: '2' }
    expect(plan({ choice: 'baixo', preset: 'baixo', txt })).toMatchObject({ action: 'apply', keep: {}, keepEnabled: null })
    expect(plan({ record: { ...record, force: true }, txt })).toMatchObject({ action: 'apply', keep: {}, reason: { key: 'shaderWhy.restore' } })
  })
})

describe('opções de vídeo', () => {
  const preset = (options: Record<string, string>, sodium: Record<string, string> = {}): PresetPolicy => ({
    shader: 'C.zip',
    profile: 'LOW',
    enabled: true,
    shaderOptions: {},
    options,
    sodium
  })

  it('gráficos vêm do preset da placa; distância, entidades e partículas, do preset do processador', () => {
    const main = preset({ renderDistance: '12', graphicsMode: '1', entityDistanceScaling: '1.0', mipmapLevels: '4' }, { 'quality.leaves_quality': 'DEFAULT' })
    const detail = preset({ renderDistance: '8', graphicsMode: '0', entityDistanceScaling: '0.6', particles: '1' })
    expect(targetVideo(main, detail)).toEqual({
      'options:renderDistance': '8',
      'options:graphicsMode': '1',
      'options:entityDistanceScaling': '0.6',
      'options:mipmapLevels': '4',
      'options:particles': '1',
      'sodium:quality.leaves_quality': 'DEFAULT'
    })
  })

  const baseline = { 'options:renderDistance': '12', 'options:particles': '0', 'sodium:quality.leaves_quality': 'DEFAULT' }
  const target = { 'options:renderDistance': '10', 'options:particles': '1', 'sodium:quality.leaves_quality': 'FAST' }

  it('primeira vez: o que está no padrão do pack recebe o preset; o que o jogador mudou fica', () => {
    const current = { 'options:renderDistance': '12', 'options:particles': '2', 'sodium:quality.leaves_quality': null }
    expect(planVideo(current, target, null, baseline, false)).toEqual({
      set: { 'options:renderDistance': '10', 'sodium:quality.leaves_quality': 'FAST' },
      kept: ['options:particles']
    })
  })

  it('depois: compara com o que o launcher gravou; mesmo valor escrito de outro jeito não conta como mudança', () => {
    const applied = { 'options:renderDistance': '10', 'options:particles': '1', 'sodium:quality.leaves_quality': 'FAST' }
    const next = { 'options:renderDistance': '12', 'options:particles': '0', 'sodium:quality.leaves_quality': 'DEFAULT' }
    expect(planVideo({ 'options:renderDistance': '10', 'options:particles': '1.0', 'sodium:quality.leaves_quality': '"FAST"' }, next, applied, baseline, false)).toEqual({
      set: next,
      kept: []
    })
    expect(planVideo({ 'options:renderDistance': '16', 'options:particles': '1', 'sodium:quality.leaves_quality': 'FAST' }, next, applied, baseline, false)).toEqual({
      set: { 'options:particles': '0', 'sodium:quality.leaves_quality': 'DEFAULT' },
      kept: ['options:renderDistance']
    })
  })

  it('jogador já no valor do preset não aparece como mantido; Restaurar aplica tudo', () => {
    const current = { 'options:renderDistance': '10', 'options:particles': '2', 'sodium:quality.leaves_quality': 'FAST' }
    expect(planVideo(current, target, null, baseline, false)).toEqual({ set: {}, kept: ['options:particles'] })
    expect(planVideo(current, target, null, baseline, true)).toEqual({ set: { 'options:particles': '1' }, kept: [] })
  })

  it('caminho no JSON do Sodium, mantendo o tipo do valor', () => {
    const data: Record<string, unknown> = { quality: { leaves_quality: 'DEFAULT', enable_vignette: true }, performance: { chunk_builder_threads: 0 } }
    expect(readJsonPath(data, 'quality.leaves_quality')).toBe('DEFAULT')
    expect(readJsonPath(data, 'quality.nada')).toBeNull()
    writeJsonPath(data, 'quality.leaves_quality', 'FAST')
    writeJsonPath(data, 'quality.enable_vignette', 'false')
    writeJsonPath(data, 'performance.chunk_builder_threads', '2')
    writeJsonPath(data, 'novo.caminho', 'X')
    expect(data).toEqual({ quality: { leaves_quality: 'FAST', enable_vignette: false }, performance: { chunk_builder_threads: 2 }, novo: { caminho: 'X' } })
  })
})

describe('texture packs padrão', () => {
  const packs = ['SodiumTranslations.zip', 'LowOnFire v26.2§8.zip']

  it('liga os do pack no fim da lista do jogo, sem marcar os compatíveis como de outra versão', () => {
    const opts = 'lang:pt_br\nresourcePacks:["vanilla","mod_resources","serilum_mod_translations"]\nincompatibleResourcePacks:[]\n'
    const r = applyResourcePacks(opts, packs, [], ['vanilla', 'mod_resources'])
    expect(JSON.parse(readOption(r.text, 'resourcePacks')!)).toEqual(['vanilla', 'mod_resources', 'serilum_mod_translations', 'file/SodiumTranslations.zip', 'file/LowOnFire v26.2§8.zip'])
    // Compatível na lista de incompatíveis = o jogo tira da lista e deixa o pack desligado.
    expect(JSON.parse(readOption(r.text, 'incompatibleResourcePacks')!)).toEqual([])
    expect(r.offered).toEqual(['sodiumtranslations', 'lowonfire'])
    expect(r.text.startsWith('lang:pt_br\n')).toBe(true)
  })

  it('só o pack de outra versão entra na lista de aceitos', () => {
    const r = applyResourcePacks('lang:pt_br\n', packs, [], ['vanilla'], new Set(['LowOnFire v26.2§8.zip']))
    expect(JSON.parse(readOption(r.text, 'incompatibleResourcePacks')!)).toEqual(['file/LowOnFire v26.2§8.zip'])
  })

  it('tira da lista de incompatíveis os do pack que são compatíveis (e nomes antigos)', () => {
    const opts = 'resourcePacks:["vanilla","file/SodiumTranslations.zip","file/LowOnFire v26.2§8.zip"]\nincompatibleResourcePacks:["file/SodiumTranslations.zip","file/Outro.zip"]\n'
    const r = applyResourcePacks(opts, packs, ['sodiumtranslations', 'lowonfire'], [])
    expect(JSON.parse(readOption(r.text, 'incompatibleResourcePacks')!)).toEqual(['file/Outro.zip'])
    expect(readOption(r.text, 'resourcePacks')).toBe(readOption(opts, 'resourcePacks'))
    const renamed = applyResourcePacks('resourcePacks:["file/LowOnFire v25§8.zip"]\nincompatibleResourcePacks:["file/LowOnFire v25§8.zip"]\n', packs, ['lowonfire'], [])
    expect(JSON.parse(readOption(renamed.text, 'incompatibleResourcePacks')!)).toEqual([])
  })

  it('não religa o que o jogador desligou, e troca a versão no lugar quando o pack atualiza', () => {
    const opts = 'resourcePacks:["vanilla","file/LowOnFire v26.2§8.zip"]\n'
    const r = applyResourcePacks(opts, ['SodiumTranslations.zip', 'LowOnFire v27.0§8.zip'], ['sodiumtranslations', 'lowonfire'], [])
    expect(JSON.parse(readOption(r.text, 'resourcePacks')!)).toEqual(['vanilla', 'file/LowOnFire v27.0§8.zip'])
    expect(r.added).toEqual([])
    expect(r.renamed).toEqual([['file/LowOnFire v26.2§8.zip', 'file/LowOnFire v27.0§8.zip']])
  })

  it('sem lista no options.txt (jogo nunca abriu), começa da lista base', () => {
    const r = applyResourcePacks('lang:pt_br\n', packs, [], ['vanilla', 'mod_resources'])
    expect(JSON.parse(readOption(r.text, 'resourcePacks')!)).toEqual(['vanilla', 'mod_resources', 'file/SodiumTranslations.zip', 'file/LowOnFire v26.2§8.zip'])
  })

  it('tudo já ligado: não reescreve o arquivo', () => {
    const opts = 'resourcePacks:["vanilla","file/SodiumTranslations.zip","file/LowOnFire v26.2§8.zip"]\n'
    expect(applyResourcePacks(opts, packs, [], []).text).toBe(opts)
  })
})

describe('compatibilidade do pack.mcmeta', () => {
  it('segue a regra do jogo', () => {
    expect(resourcePackFormat('1.21.1')).toBe(34)
    expect(resourcePackFormat('1.20.1')).toBeNull()
    expect(isPackCompatible('{"pack":{"pack_format":34}}', 34)).toBe(true)
    expect(isPackCompatible('{"pack":{"pack_format":15}}', 34)).toBe(false)
    expect(isPackCompatible('{"pack":{"pack_format":15,"supported_formats":[15,40]}}', 34)).toBe(true)
    expect(isPackCompatible('{"pack":{"pack_format":15,"supported_formats":{"min_inclusive":15,"max_inclusive":22}}}', 34)).toBe(false)
    expect(isPackCompatible('{"pack":{"pack_format":1,"supported_formats":34}}', 34)).toBe(true)
    expect(isPackCompatible('\uFEFF{"pack":{"pack_format":34}}', 34)).toBe(true)
    expect(isPackCompatible('lixo', 34)).toBe(true)
  })
})
