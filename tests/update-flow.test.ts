import { readFileSync } from 'node:fs'
import { UUID } from 'builder-util-runtime'
import { describe, expect, it } from 'vitest'
import {
  APP_GUID,
  compareVersions,
  detectInstallMode,
  elevateAccepted,
  evaluatePending,
  INSTALL_GRACE_MS,
  installerArgs,
  MAX_AUTO_ATTEMPTS,
  mayAutoInstall,
  nextPending,
  parsePending,
  releaseNotesUrl,
  type PendingUpdate
} from '../src/shared/update-flow'

const NOW = 1_800_000_000_000
const pending = (extra: Partial<PendingUpdate> = {}): PendingUpdate => ({
  from: '2.5.0',
  to: '2.5.1',
  at: NOW - 30_000,
  mode: 'machine',
  attempts: 1,
  installer: 'Mirai-Launcher-Setup-2.5.1.exe',
  ...extra
})

describe('compareVersions', () => {
  it('compara números, não texto', () => {
    expect(compareVersions('2.10.0', '2.9.9')).toBe(1)
    expect(compareVersions('2.4.91', '2.5.0')).toBe(-1)
    expect(compareVersions('2.5.0', '2.5.0')).toBe(0)
    expect(compareVersions('2.5', '2.5.0')).toBe(0)
    expect(compareVersions('2.5.0-beta', '2.5.0')).toBe(0)
  })
})

describe('marcador da atualização', () => {
  it('sem marcador: nada a fazer', () => {
    expect(evaluatePending(null, '2.5.0', NOW)).toEqual({ kind: 'none' })
  })

  it('abriu na versão nova (ou mais nova): deu certo', () => {
    expect(evaluatePending(pending(), '2.5.1', NOW)).toEqual({ kind: 'applied', from: '2.5.0', to: '2.5.1' })
    expect(evaluatePending(pending(), '2.6.0', NOW)).toEqual({ kind: 'applied', from: '2.5.0', to: '2.6.0' })
  })

  it('versão antiga logo depois de chamar o instalador: pode estar instalando', () => {
    expect(evaluatePending(pending(), '2.5.0', NOW)).toEqual({ kind: 'installing', to: '2.5.1', installer: 'Mirai-Launcher-Setup-2.5.1.exe' })
  })

  it('versão antiga depois do prazo: não terminou', () => {
    const old = pending({ at: NOW - INSTALL_GRACE_MS - 1 })
    expect(evaluatePending(old, '2.5.0', NOW)).toEqual({ kind: 'failed', to: '2.5.1', attempts: 1, declined: false })
  })

  it('Windows negou a permissão: falhou na hora, sem esperar o prazo', () => {
    expect(evaluatePending(pending({ stopped: 'declined' }), '2.5.0', NOW)).toEqual({ kind: 'failed', to: '2.5.1', attempts: 1, declined: true })
    expect(evaluatePending(pending({ stopped: 'error' }), '2.5.0', NOW)).toMatchObject({ kind: 'failed', declined: false })
  })

  it('relógio voltou no tempo: não fica preso em "instalando"', () => {
    expect(evaluatePending(pending({ at: NOW + 60_000 }), '2.5.0', NOW).kind).toBe('failed')
  })

  it('lê só marcadores no formato', () => {
    expect(parsePending(pending())).toEqual(pending())
    expect(parsePending({ ...pending(), stopped: 'declined' })?.stopped).toBe('declined')
    expect(parsePending({ ...pending(), stopped: 'whatever' })?.stopped).toBeUndefined()
    expect(parsePending({ ...pending(), mode: 'both' })).toBeNull()
    expect(parsePending({ to: '2.5.1' })).toBeNull()
    expect(parsePending(null)).toBeNull()
    expect(parsePending('x')).toBeNull()
  })
})

describe('tentativas', () => {
  it('conta tentativas seguidas da mesma versão e recomeça numa versão nova', () => {
    const first = nextPending(null, '2.5.0', '2.5.1', 'user', 'a.exe', NOW)
    expect(first.attempts).toBe(1)
    const second = nextPending(first, '2.5.0', '2.5.1', 'user', 'a.exe', NOW + 1)
    expect(second.attempts).toBe(2)
    expect(nextPending(second, '2.5.0', '2.5.2', 'user', 'b.exe', NOW).attempts).toBe(1)
  })

  it('a abertura para de instalar sozinha depois do limite (o botão continua)', () => {
    expect(mayAutoInstall(null, '2.5.1')).toBe(true)
    expect(mayAutoInstall(pending({ attempts: MAX_AUTO_ATTEMPTS - 1 }), '2.5.1')).toBe(true)
    expect(mayAutoInstall(pending({ attempts: MAX_AUTO_ATTEMPTS }), '2.5.1')).toBe(false)
    // Saiu outra versão: tenta de novo sozinho.
    expect(mayAutoInstall(pending({ attempts: MAX_AUTO_ATTEMPTS }), '2.5.2')).toBe(true)
  })
})

describe('modo da instalação', () => {
  it('segue o registro do instalador, não a permissão de escrita', () => {
    // Este PC: "para todos" em D:\Mirai Launcher, pasta que aceita escrita de qualquer usuário.
    expect(detectInstallMode('D:\\Mirai Launcher', 'D:\\Mirai Launcher', null, true)).toBe('machine')
    expect(detectInstallMode('C:\\Users\\a\\AppData\\Local\\Programs\\Mirai Launcher', null, 'C:\\Users\\a\\AppData\\Local\\Programs\\Mirai Launcher', true)).toBe('user')
  })

  it('compara pastas sem diferenciar maiúsculas, barras ou barra final', () => {
    expect(detectInstallMode('d:/mirai launcher/', 'D:\\Mirai Launcher', 'C:\\x', true)).toBe('machine')
  })

  it('as duas chaves existem: vale a que aponta para a pasta do exe', () => {
    expect(detectInstallMode('C:\\x', 'D:\\Mirai Launcher', 'C:\\x', false)).toBe('user')
  })

  it('sem registro (cópia solta): decide pela permissão de escrita', () => {
    expect(detectInstallMode('E:\\Portable', null, null, true)).toBe('user')
    expect(detectInstallMode('C:\\Program Files\\Mirai Launcher', null, null, false)).toBe('machine')
  })
})

describe('chamada do instalador', () => {
  it('atualização visível sem a página "para quem instalar"', () => {
    expect(installerArgs('machine', null)).toEqual(['--updated', '--force-run', '/allusers'])
    expect(installerArgs('user', 'C:\\Users\\a b\\update-install.log')).toEqual(['--updated', '--force-run', '/currentuser', '--mirai-log=C:\\Users\\a b\\update-install.log'])
    expect(installerArgs('user', null)).not.toContain('/S')
  })

  it('só o código 0 do elevate.exe é permissão dada', () => {
    expect(elevateAccepted(0)).toBe(true)
    expect(elevateAccepted(1223)).toBe(false)
    expect(elevateAccepted(1)).toBe(false)
    expect(elevateAccepted(null)).toBe(false)
  })

  it('o GUID é o que o electron-builder deriva do appId', () => {
    const appId = /^appId:\s*(\S+)/m.exec(readFileSync('electron-builder.yml', 'utf8'))?.[1]
    expect(appId).toBe('br.mirai.minelauncher')
    expect(UUID.v5(appId!, UUID.parse('50e065bc-3134-11e6-9bab-38c9862bdaf3'))).toBe(APP_GUID)
  })

  it('link das notas da versão', () => {
    expect(releaseNotesUrl('2.5.0')).toBe('https://github.com/II-mirai-II/mirai-launcher/releases/tag/v2.5.0')
  })
})
