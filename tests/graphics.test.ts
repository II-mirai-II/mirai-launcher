import { describe, expect, it } from 'vitest'
import {
  applyResourcePacks,
  isPackCompatible,
  resourcePackFormat,
  classifyHardware,
  packBaseName,
  parseProperties,
  planShaders,
  policyKey,
  readOption,
  setProperties,
  shaderProfileOptions,
  vendorOf,
  type GpuInfo,
  type GraphicsRecord,
  type HardwareInfo,
  type ShaderPlanInput,
  type TierPolicy
} from '../src/shared/graphics'
import { parseWindowsGpus } from '../src/main/hardware'

const gpu = (name: string, vramGb: number | null = null): GpuInfo => ({ name, vendor: vendorOf(name), vramMb: vramGb === null ? null : vramGb * 1024 })
const hw = (gpus: GpuInfo[], ramGb = 16, threads = 12): HardwareInfo => ({ gpus, ramMb: ramGb * 1024 - 300, threads, cpu: 'CPU' })
const tierOf = (gpus: GpuInfo[], ramGb?: number, threads?: number) => classifyHardware(hw(gpus, ramGb, threads)).tier

describe('faixa do PC', () => {
  it.each([
    ['NVIDIA GeForce RTX 4070', 12, 'forte'],
    ['NVIDIA GeForce RTX 3060', 12, 'forte'],
    ['NVIDIA GeForce RTX 2060', 6, 'forte'],
    ['NVIDIA GeForce RTX 4050 Laptop GPU', 6, 'forte'],
    ['NVIDIA GeForce RTX 3050', 8, 'medio'],
    ['NVIDIA GeForce RTX 3050 Laptop GPU', 4, 'medio'],
    ['NVIDIA GeForce GTX 1080', 8, 'forte'],
    ['NVIDIA GeForce GTX 1660 SUPER', 6, 'medio'],
    ['NVIDIA GeForce GTX 1650', 4, 'medio'],
    ['NVIDIA GeForce GTX 1060 3GB', 3, 'medio'],
    ['NVIDIA GeForce GTX 1050 Ti', 4, 'fraco'],
    ['NVIDIA GeForce GTX 970', 4, 'medio'],
    ['NVIDIA GeForce GTX 750 Ti', 2, 'fraco'],
    ['NVIDIA GeForce GT 1030', 2, 'fraco'],
    ['NVIDIA GeForce GT 730', 2, 'muito-fraco'],
    ['NVIDIA GeForce MX450', 2, 'fraco'],
    ['NVIDIA GeForce MX130', 2, 'muito-fraco'],
    ['AMD Radeon RX 6600', 8, 'forte'],
    ['AMD Radeon RX 7600', 8, 'forte'],
    ['AMD Radeon RX 9070 XT', 16, 'forte'],
    ['AMD Radeon RX 6500 XT', 4, 'medio'],
    ['AMD Radeon RX 5500 XT', 8, 'medio'],
    ['Radeon RX 580 Series', 8, 'medio'],
    ['AMD Radeon RX 560', 4, 'fraco'],
    ['AMD Radeon R7 200 Series', 2, 'muito-fraco'],
    ['Intel(R) Arc(TM) A770 Graphics', 16, 'medio'],
    ['Intel(R) Arc(TM) A380 Graphics', 6, 'fraco']
  ])('%s (%d GB) -> %s', (name, vram, expected) => {
    expect(tierOf([gpu(name, vram)])).toBe(expected)
  })

  it('vídeo integrado: leve com 16 GB, desligado com 8 GB (a RAM também é o vídeo)', () => {
    expect(tierOf([gpu('Intel(R) Iris(R) Xe Graphics', 0.125)], 16)).toBe('fraco')
    expect(tierOf([gpu('Intel(R) Iris(R) Xe Graphics', 0.125)], 8)).toBe('muito-fraco')
    expect(tierOf([gpu('AMD Radeon(TM) Graphics', 0.5)], 16)).toBe('fraco')
    expect(tierOf([gpu('AMD Radeon 780M Graphics', 0.5)], 32)).toBe('fraco')
    expect(tierOf([gpu('AMD Radeon(TM) Vega 3 Graphics', 0.5)], 16)).toBe('muito-fraco')
    expect(tierOf([gpu('Intel(R) UHD Graphics 620', 0.125)], 16)).toBe('muito-fraco')
    expect(tierOf([gpu('Intel(R) HD Graphics 4600')], 16)).toBe('muito-fraco')
  })

  it('notebook híbrido usa a dedicada e avisa que precisa mandar o jogo para ela', () => {
    const v = classifyHardware(hw([gpu('Intel(R) UHD Graphics', 0.125), gpu('NVIDIA GeForce RTX 3060 Laptop GPU', 6)]))
    expect(v.tier).toBe('forte')
    expect(v.hybrid).toBe(true)
    expect(v.gpu?.gpu.name).toContain('RTX 3060')
  })

  it('RAM e processador limitam a faixa', () => {
    expect(tierOf([gpu('NVIDIA GeForce RTX 4070', 12)], 8)).toBe('medio')
    expect(tierOf([gpu('NVIDIA GeForce RTX 4070', 12)], 6)).toBe('fraco')
    expect(tierOf([gpu('NVIDIA GeForce RTX 4070', 12)], 4)).toBe('muito-fraco')
    expect(tierOf([gpu('NVIDIA GeForce RTX 4070', 12)], 16, 4)).toBe('medio')
    expect(tierOf([gpu('NVIDIA GeForce RTX 4070', 12)], 16, 2)).toBe('muito-fraco')
  })

  it('placa dedicada com pouca memória não fica no perfil da tabela', () => {
    expect(tierOf([gpu('NVIDIA GeForce RTX 3060', 4)])).toBe('medio') // forte pede 6 GB
    expect(tierOf([gpu('NVIDIA GeForce GTX 1060', 1.5)])).toBe('fraco')
  })

  it('modelo desconhecido decide pela VRAM; sem placa nenhuma, shader leve', () => {
    expect(tierOf([gpu('Moore Threads MTT S80', 16)])).toBe('medio')
    expect(tierOf([gpu('Placa Misteriosa', 2)])).toBe('muito-fraco')
    expect(tierOf([gpu('Placa Misteriosa')])).toBe('fraco')
    expect(tierOf([])).toBe('fraco')
  })

  it('adaptadores virtuais não contam', () => {
    const v = classifyHardware(hw([gpu('Parsec Virtual Display Adapter'), gpu('Microsoft Basic Display Adapter'), gpu('NVIDIA GeForce GTX 1660', 6)]))
    expect(v.tier).toBe('medio')
    expect(v.hybrid).toBe(false)
  })
})

describe('leitura do Windows', () => {
  it('pega a VRAM real do registro (o WMI corta em 4 GB) e ignora adaptadores virtuais', () => {
    // Saída real do script num PC com GTX 1660 de 6 GB, Parsec e um monitor virtual.
    const json =
      '{"r":[{"d":"NVIDIA GeForce GTX 1660","q":6442450944,"m":4293918720,"dev":"pci\\\\ven_10de&dev_2184"},{"d":"JZFSDisplayDriver Device","q":null,"m":null,"dev":"JZFSDisplayDriver"},{"d":"Parsec Virtual Display Adapter","q":null,"m":null,"dev":"Root\\\\Parsec\\\\VDA"}],' +
      '"a":[{"n":"Parsec Virtual Display Adapter","ram":null,"pnp":"ROOT\\\\DISPLAY\\\\0000","err":0},{"n":"NVIDIA GeForce GTX 1660","ram":4293918720,"pnp":"PCI\\\\VEN_10DE&DEV_2184&SUBSYS_155119DA&REV_A1\\\\4&1FC990D7&0&0019","err":0},{"n":"JZFSDisplayDriver Device","ram":null,"pnp":"SWD\\\\JZFSDISPLAYDRIVER\\\\JZFS-DISPLAY","err":0}]}'
    expect(parseWindowsGpus(json)).toEqual([{ name: 'NVIDIA GeForce GTX 1660', vendor: 'nvidia', vramMb: 6144 }])
  })

  it('aceita objeto único no lugar de lista, VRAM binária e placa desativada', () => {
    const json =
      '{"r":{"d":"AMD Radeon RX 580","q":null,"m":[0,0,0,0,2,0,0,0],"dev":"pci\\\\ven_1002&dev_67df"},' +
      '"a":[{"n":"AMD Radeon RX 580","ram":null,"pnp":"PCI\\\\VEN_1002&DEV_67DF&SUBSYS","err":0},{"n":"Intel(R) UHD Graphics 630","ram":1073741824,"pnp":"PCI\\\\VEN_8086&DEV_3E92","err":22}]}'
    expect(parseWindowsGpus(json)).toEqual([{ name: 'AMD Radeon RX 580', vendor: 'amd', vramMb: 8192 }])
  })
})

// Linhas reais do shaders.properties (Complementary Reimagined r5.10.1 e MakeUp Ultra Fast 9.6b).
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
  const policy: TierPolicy = { shader: 'ComplementaryReimagined_r5.10.1.zip', profile: 'LOW', enabled: true }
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
    tier: 'medio',
    policy,
    record,
    iris: { shaderPack: policy.shader, enabled: true },
    txt: { ...options },
    available: [policy.shader, 'MakeUp-UltraFast-9.6b.zip']
  }
  const plan = (over: Partial<ShaderPlanInput>) => planShaders({ ...base, ...over })
  // Como o Iris regrava o .txt depois de carregar: só o que difere do padrão do shader.
  const normalized = { SHADOW_QUALITY: '0', shadowDistance: '96.0', BLOCK_REFLECT_QUALITY: '1', LIGHTSHAFT_QUALI_DEFINE: '0', FXAA_DEFINE: '-1', ENTITY_SHADOW: '-1' }

  it('primeira vez aplica (iris.properties do pack sem shader escolhido)', () => {
    expect(plan({ record: null, iris: { shaderPack: '', enabled: true }, txt: null }).action).toBe('apply')
    expect(plan({ record: null, iris: null, txt: null }).action).toBe('apply')
  })

  it('quem já tinha escolhido um shader antes do launcher fazer isso é respeitado', () => {
    expect(plan({ record: null, iris: { shaderPack: 'BSL_v10.zip', enabled: true }, available: ['BSL_v10.zip'] })).toMatchObject({ action: 'keep', customized: true })
  })

  it('nada mudou, ou o Iris só limpou o .txt: não mexe', () => {
    expect(plan({})).toMatchObject({ action: 'keep', customized: false })
    expect(plan({ txt: normalized })).toMatchObject({ action: 'keep', customized: false })
  })

  it('o jogador mexeu no jogo: respeita, mesmo se a faixa do PC mudar depois', () => {
    expect(plan({ txt: { ...normalized, SHADOW_QUALITY: '2' } })).toMatchObject({ action: 'keep', customized: true })
    expect(plan({ txt: { ...normalized, BLOOM_STRENGTH: '0.5' } })).toMatchObject({ action: 'keep', customized: true })
    expect(plan({ txt: {} })).toMatchObject({ action: 'keep', customized: true }) // botão Redefinir do Iris
    expect(plan({ iris: { shaderPack: policy.shader, enabled: false } })).toMatchObject({ action: 'keep', customized: true }) // tecla K
    expect(plan({ iris: { shaderPack: 'MakeUp-UltraFast-9.6b.zip', enabled: true } })).toMatchObject({ action: 'keep', customized: true })
    expect(plan({ record: { ...record, customized: true }, tier: 'forte', policy: { ...policy, profile: 'MEDIUM' } })).toMatchObject({ action: 'keep' })
  })

  it('PC trocou de faixa ou o pack mudou o perfil: aplica de novo', () => {
    expect(plan({ tier: 'forte', policy: { ...policy, profile: 'MEDIUM' } }).action).toBe('apply')
    expect(plan({ policy: { ...policy, profile: 'VERYLOW' } }).action).toBe('apply')
  })

  it('shader atualizado pelo pack: sem ajuste do jogador aplica a versão nova; com ajuste, migra mantendo os ajustes', () => {
    const newer = { ...policy, shader: 'ComplementaryReimagined_r5.11.zip' }
    expect(plan({ policy: newer, available: [newer.shader] }).action).toBe('apply')
    expect(plan({ record: { ...record, customized: true }, policy: newer, available: [newer.shader] })).toEqual({
      action: 'migrate',
      from: 'ComplementaryReimagined_r5.10.1.zip',
      to: 'ComplementaryReimagined_r5.11.zip'
    })
  })

  it('escolha mudada no launcher ou "Restaurar recomendado" passam por cima dos ajustes do jogo', () => {
    const custom = { ...record, customized: true }
    expect(plan({ record: custom, choice: 'fraco' }).action).toBe('apply')
    expect(plan({ record: { ...custom, force: true } }).action).toBe('apply')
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
