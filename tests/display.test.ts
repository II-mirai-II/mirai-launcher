import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { belowRefresh, displayNotice, displayTarget, doubleRefresh, readVrrProbe, VRR_UNKNOWN, type VrrStatus } from '../src/shared/display'

// ---- o PC de teste: monitor, resposta do driver e config em memória
let refreshHz = 144
let probe = '{}'
let seen: string[] = []
vi.mock('../src/main/hardware', () => ({ primaryDisplay: async () => ({ width: 1920, height: 1080, refreshHz }) }))
vi.mock('../src/main/config', async () => {
  const fs = await import('node:fs/promises')
  return {
    getConfig: () => ({ displayNoticesSeen: seen }),
    updateConfig: async (patch: { displayNoticesSeen: string[] }) => void (seen = patch.displayNoticesSeen),
    readJsonFile: async (f: string) => fs.readFile(f, 'utf8').then((s) => JSON.parse(s) as unknown).catch(() => null),
    writeJsonAtomic: (f: string, data: unknown) => fs.writeFile(f, JSON.stringify(data))
  }
})
vi.mock('../src/main/i18n', () => ({ t: (key: string, p?: Record<string, unknown>) => `${key} ${JSON.stringify(p ?? {})}` }))
const vrr = await import('../src/main/vrr')
vrr.vrrProbe.run = async () => probe
const { applyDisplay, checkDisplay, dismissDisplayNotice, requestDisplayRestore } = await import('../src/main/display')

const NVIDIA = 'PCI\\VEN_10DE&DEV_2184&SUBSYS_155119DA&REV_A1'
const AMD = 'PCI\\VEN_1002&DEV_73DF&SUBSYS_00000000&REV_C1'
/** EDID real do AOC 24G2W1G4 (primeiro bloco). */
const EDID =
  '00ffffffffffff0005e302247f0c00001d210104a5351e783b0a85aa4f46ab270d5054bfef00d1c081803168317c4568457c6168617c023a801871382d40582c45000f282100001e000000ff00554b434e375841303033313939000000fc0032344732573147340a20202020000000fd003090a0a021010a20202020202001e3'
/** Resposta real da GTX 1660 com o G-Sync ligado para janela e tela cheia. */
const GSYNC_ON = { pci: NVIDIA, monitor: 'AOC2402', edid: EDID, nvVrr: 26, nvCaps: 17, nvMode: 2 }
const GSYNC_OFF = { ...GSYNC_ON, nvVrr: 2, nvCaps: 1, nvMode: 0 }
const read = (p: object): VrrStatus => readVrrProbe(JSON.stringify(p))

describe('leitura do G-Sync e do FreeSync', () => {
  it('NVIDIA: ligado, com o nome do monitor e onde vale', () => {
    expect(read(GSYNC_ON)).toEqual({ state: 'on', tech: 'gsync', fullscreenOnly: false, monitorId: 'AOC2402', monitorName: '24G2W1G4' })
    expect(read({ ...GSYNC_ON, nvMode: 1 }).fullscreenOnly).toBe(true)
    // Opção nunca mexida no driver: o padrão é só tela cheia.
    expect(read({ ...GSYNC_ON, nvMode: undefined }).fullscreenOnly).toBe(true)
  })

  it('NVIDIA: desligado no driver ou só para este monitor', () => {
    expect(read(GSYNC_OFF)).toMatchObject({ state: 'off', tech: 'gsync', fullscreenOnly: false })
    expect(read({ ...GSYNC_ON, nvMode: 0 }).state).toBe('off')
    expect(read({ ...GSYNC_ON, nvVrr: 2 }).state).toBe('off')
    // Alguns "G-SYNC Compatible" só aparecem na segunda pergunta.
    expect(read({ ...GSYNC_ON, nvVrr: 0, nvCaps: 1 }).state).toBe('off')
  })

  it('NVIDIA: monitor sem a tecnologia', () => {
    expect(read({ ...GSYNC_ON, nvVrr: 0, nvCaps: 0 })).toMatchObject({ state: 'none', tech: null })
  })

  it('AMD: ligado, desligado e monitor sem FreeSync', () => {
    expect(read({ pci: AMD, monitor: 'GSM5B7F', amdCaps: 13, amdState: 1 })).toMatchObject({ state: 'on', tech: 'freesync', fullscreenOnly: true })
    expect(read({ pci: AMD, monitor: 'GSM5B7F', amdCaps: 13, amdState: 0 })).toMatchObject({ state: 'off', tech: 'freesync', fullscreenOnly: false })
    expect(read({ pci: AMD, monitor: 'GSM5B7F', amdCaps: 0 }).state).toBe('none')
  })

  it('sem resposta do driver, vídeo Intel ou saída estranha: desconhecido', () => {
    expect(read({ pci: NVIDIA, monitor: 'AOC2402' }).state).toBe('unknown')
    expect(read({ pci: AMD, amdCaps: 13 }).state).toBe('unknown')
    expect(read({ pci: 'PCI\\VEN_8086&DEV_46A6', monitor: 'BOE0A1C' }).state).toBe('unknown')
    for (const junk of ['', 'null', '[]', 'erro']) expect(readVrrProbe(junk)).toEqual(VRR_UNKNOWN)
  })
})

describe('regra do limite de FPS', () => {
  it('o dobro dos Hz, em dezenas, até o "sem limite" do jogo', () => {
    expect([50, 59, 60, 75, 100, 119, 120, 144, 165].map(doubleRefresh)).toEqual([100, 120, 120, 150, 200, 240, 240, 260, 260])
  })

  it('com G-Sync: abaixo dos Hz, sem chegar no 260, que é "sem limite"', () => {
    expect([119, 120, 143, 144, 165, 180, 240, 280, 360].map(belowRefresh)).toEqual([110, 110, 140, 140, 160, 170, 230, 250, 250])
  })

  it('abaixo de 120 Hz o G-Sync não muda a regra; sem a tecnologia, monitor rápido fica livre', () => {
    const at = (hz: number, status: VrrStatus) => displayTarget({ width: 1920, height: 1080, refreshHz: hz }, status)?.target
    expect(at(75, read(GSYNC_ON))).toEqual({ 'options:maxFps': '150' })
    expect(at(144, read({ ...GSYNC_ON, nvMode: 1 }))).toEqual({ 'options:maxFps': '140', 'sodium:advanced.cpu_render_ahead_limit': '1', 'options:fullscreen': 'true' })
    expect(at(144, read(GSYNC_ON))).not.toHaveProperty('options:fullscreen')
    expect(at(144, read(GSYNC_OFF))).toEqual({ 'options:maxFps': '260' })
    expect(at(144, VRR_UNKNOWN)).toEqual({ 'options:maxFps': '260' })
    expect(displayTarget(null, VRR_UNKNOWN)).toBeNull()
  })

  it('"já ajustei" só aparece se o ajuste está no jogo', () => {
    const display = { width: 1920, height: 1080, refreshHz: 144 }
    expect(displayNotice(display, read(GSYNC_ON), '140', [])).toMatchObject({ kind: 'on', fps: 140, monitor: '24G2W1G4' })
    expect(displayNotice(display, read(GSYNC_ON), '90', [])).toBeNull()
    expect(displayNotice(display, read(GSYNC_ON), null, [])).toBeNull()
    expect(displayNotice(display, read(GSYNC_OFF), null, [])).toMatchObject({ kind: 'off', tech: 'gsync' })
  })
})

describe.runIf(process.platform === 'win32')('ajuste gravado no jogo', () => {
  let dir: string
  const idle = (): boolean => false
  const check = () => checkDisplay(dir, idle)
  const options = () => readFile(join(dir, 'options.txt'), 'utf8')
  const set = (fps: number, fullscreen = false) => writeFile(join(dir, 'options.txt'), `fullscreen:${fullscreen}\nmaxFps:${fps}\nlang:pt_br\n`)
  const queue = async (): Promise<unknown> => (JSON.parse(await readFile(join(dir, 'config/sodium-options.json'), 'utf8')) as { advanced: Record<string, unknown> }).advanced.cpu_render_ahead_limit
  const setQueue = (n: number) => writeFile(join(dir, 'config/sodium-options.json'), JSON.stringify({ advanced: { cpu_render_ahead_limit: n }, quality: { x: 'y' } }))
  const driver = (p: object): void => void (probe = JSON.stringify(p))

  beforeEach(async () => {
    refreshHz = 144
    seen = []
    driver(GSYNC_ON)
    dir = await mkdtemp(join(tmpdir(), 'mirai-display-'))
    await mkdir(join(dir, 'config'))
    await set(260)
    await setQueue(3)
  })
  afterEach(() => rm(dir, { recursive: true, force: true }))

  it('monitor comum: passa por cima da escolha do jogador uma vez só', async () => {
    refreshHz = 60
    await set(90)
    expect(await check()).toEqual({ notice: null, fpsChanged: { hz: 60, fps: 120 }, vrr: null })
    expect(await options()).toBe('fullscreen:false\nmaxFps:120\nlang:pt_br\n')
    expect(await queue()).toBe(3)

    await set(90)
    for (let i = 0; i < 3; i++) expect((await check()).fpsChanged).toBeNull()
    expect(await options()).toContain('maxFps:90')
  })

  it('G-Sync ligado: ajusta na hora e avisa até o jogador fechar', async () => {
    driver({ ...GSYNC_ON, nvMode: 1 })
    await set(90)
    const first = await check()
    expect(first.notice).toMatchObject({ id: 'on:AOC2402', kind: 'on', fps: 140, fullscreen: true })
    expect(await options()).toBe('fullscreen:true\nmaxFps:140\nlang:pt_br\n')
    expect(await queue()).toBe(1)

    expect((await check()).notice).not.toBeNull()
    await dismissDisplayNotice(first.notice!.id)
    expect((await check()).notice).toBeNull()
  })

  it('o que o jogador mudar depois do ajuste fica, e o aviso não mente sobre isso', async () => {
    await check()
    await set(100)
    await setQueue(2)
    expect((await check()).notice).toBeNull()
    expect(await options()).toContain('maxFps:100')
    expect(await queue()).toBe(2)
  })

  it('desligado recomenda; ao ligar e voltar ao launcher, ajusta por cima e avisa de novo', async () => {
    const on = await check()
    await dismissDisplayNotice(on.notice!.id)
    driver(GSYNC_OFF)
    const off = await check()
    expect(off).toMatchObject({ vrr: 'off', notice: { id: 'off:AOC2402', kind: 'off', fps: 140 } })
    expect(await options()).toContain('maxFps:260')
    await dismissDisplayNotice('off:AOC2402')
    await set(100)

    driver(GSYNC_ON)
    expect((await check()).notice).toMatchObject({ kind: 'on' })
    expect(await options()).toContain('maxFps:140')
    // Quem desligou de propósito não recebe a recomendação outra vez.
    driver(GSYNC_OFF)
    expect((await check()).notice).toBeNull()
  })

  it('o driver sem responder uma vez não desfaz o ajuste', async () => {
    await check()
    driver({})
    expect((await check()).notice).toBeNull()
    expect(await options()).toContain('maxFps:140')
  })

  it('monitor rápido sem a tecnologia: sem aviso e sem mexer no limite do jogador', async () => {
    driver({ ...GSYNC_ON, nvVrr: 0, nvCaps: 0 })
    await set(120)
    expect(await check()).toEqual({ notice: null, fpsChanged: null, vrr: 'none' })
    expect(await options()).toContain('maxFps:120')
    refreshHz = 120
    await set(260)
    await check()
    expect(await options()).toContain('maxFps:240')
  })

  it('voltar do monitor da sala para o rápido não refaz o ajuste por cima do jogador', async () => {
    await check()
    refreshHz = 60
    await check()
    expect(await options()).toContain('maxFps:120')
    await set(80)
    refreshHz = 144
    await check()
    expect(await options()).toContain('maxFps:80')
  })

  it('Sodium ainda sem arquivo: completa na próxima vez, sem refazer o resto', async () => {
    await rm(join(dir, 'config/sodium-options.json'))
    await check()
    expect(await options()).toContain('maxFps:140')
    await set(100)
    await setQueue(3)
    await applyDisplay(dir, () => {})
    expect(await queue()).toBe(1)
    expect(await options()).toContain('maxFps:100')
  })

  it('jogo aberto ou sem instalar: não grava nada', async () => {
    expect(await checkDisplay(dir, () => true)).toEqual({ notice: null, fpsChanged: null, vrr: null })
    expect(await options()).toContain('maxFps:260')
    driver(GSYNC_OFF)
    expect((await checkDisplay(null, idle)).notice).toMatchObject({ kind: 'off' })
    driver(GSYNC_ON)
    expect((await checkDisplay(join(dir, 'nada'), idle)).notice).toBeNull()
  })

  it('"Restaurar recomendado" volta ao ajuste do monitor', async () => {
    await check()
    await set(60)
    await requestDisplayRestore(dir)
    const lines: string[] = []
    await applyDisplay(dir, (l) => lines.push(l))
    expect(await options()).toContain('maxFps:140')
    expect(lines[0]).toContain('maxFps=140')
  })
})
