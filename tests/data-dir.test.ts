import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// paths.ts e config.ts dependem só de app.getPath('appData') do Electron.
let appData = ''
vi.mock('electron', () => ({ app: { getPath: () => appData } }))

beforeEach(async () => {
  appData = await mkdtemp(join(tmpdir(), 'mirai-appdata-'))
  vi.resetModules() // estado de módulo (pasta escolhida, config em cache) limpo a cada teste
})

afterEach(async () => {
  await rm(appData, { recursive: true, force: true })
})

describe('migração da pasta de dados (Mirai Mine Launcher -> Mirai Launcher)', () => {
  it('renomeia a pasta antiga, preservando o conteúdo', async () => {
    mkdirSync(join(appData, 'MiraiMineLauncher', 'instances', 'pack-x'), { recursive: true })
    writeFileSync(join(appData, 'MiraiMineLauncher', 'config.json'), '{"nickname":"Antigo"}')
    const { migrateLegacyDataDir, dataRoot } = await import('../src/main/paths')

    expect(await migrateLegacyDataDir()).toBe('migrated')
    expect(dataRoot()).toBe(join(appData, 'MiraiLauncher'))
    expect(existsSync(join(appData, 'MiraiMineLauncher'))).toBe(false)
    expect(readFileSync(join(appData, 'MiraiLauncher', 'config.json'), 'utf8')).toContain('Antigo')
    expect(existsSync(join(appData, 'MiraiLauncher', 'instances', 'pack-x'))).toBe(true)
  })

  it('não mexe em nada quando a pasta nova já existe', async () => {
    mkdirSync(join(appData, 'MiraiMineLauncher'))
    mkdirSync(join(appData, 'MiraiLauncher'))
    const { migrateLegacyDataDir } = await import('../src/main/paths')
    expect(await migrateLegacyDataDir()).toBe('none')
    expect(existsSync(join(appData, 'MiraiMineLauncher'))).toBe(true)
  })

  it('instalação nova: nada a migrar', async () => {
    const { migrateLegacyDataDir, dataRoot } = await import('../src/main/paths')
    expect(await migrateLegacyDataDir()).toBe('none')
    expect(dataRoot()).toBe(join(appData, 'MiraiLauncher'))
  })
})

describe('config.json ilegível', () => {
  const dataDir = (): string => join(appData, 'MiraiLauncher')

  it('guarda o arquivo quebrado ao lado em vez de sobrescrevê-lo sem rastro', async () => {
    mkdirSync(dataDir(), { recursive: true })
    writeFileSync(join(dataDir(), 'config.json'), '{"nickname": "Fulano",') // JSON cortado
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { loadConfig } = await import('../src/main/config')

    const config = await loadConfig()
    expect(config.nickname).toMatch(/^Dev\d{4}$/) // voltou aos padrões
    const backups = readdirSync(dataDir()).filter((f) => f.startsWith('config.corrompido-'))
    expect(backups).toHaveLength(1)
    expect(readFileSync(join(dataDir(), backups[0]), 'utf8')).toBe('{"nickname": "Fulano",')
    expect(JSON.parse(readFileSync(join(dataDir(), 'config.json'), 'utf8')).clientId).toBeTruthy()
  })

  it('aceita config.json salvo com BOM (ex.: editado no Bloco de Notas)', async () => {
    mkdirSync(dataDir(), { recursive: true })
    writeFileSync(join(dataDir(), 'config.json'), '﻿{"nickname":"Fulano","onboarded":true}')
    const { loadConfig } = await import('../src/main/config')
    expect((await loadConfig()).nickname).toBe('Fulano')
    expect(readdirSync(dataDir()).some((f) => f.startsWith('config.corrompido-'))).toBe(false)
  })
})
