import { describe, expect, it } from 'vitest'
import { DEFAULT_HORIZON } from '../src/shared/horizon'
import { DEFAULT_HUD } from '../src/shared/hud'
import { DEFAULT_FLUIDITY } from '../src/shared/fluidity'
import { applyPreset, isPresetModpack, type Preset } from '../src/shared/preset'
import type { AppConfig } from '../src/shared/types'

const preset: Preset = {
  modpack: { repo: 'dono/pack', ref: 'main' },
  sessionAddress: '100.64.0.1:25585',
  serverAddress: '100.64.0.1'
}

function config(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    clientId: 'id',
    nickname: 'Dev1234',
    skinModel: 'classic',
    activeInstanceId: null,
    memoryAuto: true,
    memoryMb: 4096,
    showBetas: false,
    javaMajor: 25,
    language: 'pt',
    modpack: { repo: '', ref: 'main' },
    session: { mode: 'solo', hostName: 'Sessão', hostPort: 25585, hostPassword: '', joinAddress: '', joinPassword: '' },
    onboarded: false,
    joinOnPlay: true,
    trayWhilePlaying: true,
    miraiCape: true,
    discordPresence: true,
    uiVolume: 0.3,
    graphicsTier: 'auto',
    shader: 'complementary',
    hud: DEFAULT_HUD,
    fluidity: DEFAULT_FLUIDITY,
    horizon: DEFAULT_HORIZON,
    displayNoticesSeen: [],
    ...overrides
  }
}

describe('preset embutido', () => {
  it('troca o modpack aposentado do grupo pelo atual, mas não o escolhido pelo usuário', () => {
    const withRetired: Preset = { ...preset, retiredModpacks: ['Dono/Pack-Antigo'] }
    const onOld = applyPreset(config({ modpack: { repo: 'dono/pack-antigo', ref: 'main' } }), withRetired, false)
    expect(onOld.modpack).toEqual({ repo: 'dono/pack', ref: 'main' })
    const own = applyPreset(config({ modpack: { repo: 'outro/pack', ref: 'dev' } }), withRetired, false)
    expect(own.modpack).toEqual({ repo: 'outro/pack', ref: 'dev' })
    const empty = applyPreset(config(), { ...withRetired, modpack: null }, false)
    expect(empty.modpack).toEqual({ repo: '', ref: 'main' })
  })

  it('instalação nova já sai com modpack, sessão remota e modo "entrar"', () => {
    const out = applyPreset(config(), preset, true)
    expect(out.modpack).toEqual({ repo: 'dono/pack', ref: 'main' })
    expect(out.session.mode).toBe('join')
    expect(out.session.joinAddress).toBe('100.64.0.1:25585')
    expect(out.session.joinPassword).toBe('')
  })

  it('instalação existente só tem os campos vazios preenchidos', () => {
    const existing = config({
      modpack: { repo: 'outro/pack', ref: 'dev' },
      session: { mode: 'host', hostName: 'X', hostPort: 25585, hostPassword: 's', joinAddress: '', joinPassword: 'abc' }
    })
    const out = applyPreset(existing, preset, false)
    expect(out.modpack).toEqual({ repo: 'outro/pack', ref: 'dev' })
    expect(out.session.mode).toBe('host')
    expect(out.session.joinAddress).toBe('100.64.0.1:25585')
    expect(out.session.joinPassword).toBe('abc')
  })

  it('preset sem modpack: só a sessão do grupo, o modpack fica a cargo do jogador', () => {
    const out = applyPreset(config(), { ...preset, modpack: null }, true)
    expect(out.modpack).toEqual({ repo: '', ref: 'main' })
    expect(out.session.mode).toBe('join')
    expect(out.session.joinAddress).toBe('100.64.0.1:25585')
  })

  it('preset sem sessão não troca o modo nem o endereço', () => {
    const out = applyPreset(config(), { ...preset, sessionAddress: null }, true)
    expect(out.session.mode).toBe('solo')
    expect(out.session.joinAddress).toBe('')
  })

  it('reconhece o modpack do preset sem diferenciar maiúsculas', () => {
    expect(isPresetModpack(preset, 'Dono/Pack')).toBe(true)
    expect(isPresetModpack(preset, 'outro/pack')).toBe(false)
    expect(isPresetModpack({ ...preset, modpack: null }, 'dono/pack')).toBe(false)
    expect(isPresetModpack(null, 'dono/pack')).toBe(false)
  })

  it('sem preset nada muda', () => {
    const base = config()
    expect(applyPreset(base, null, true)).toBe(base)
  })
})
