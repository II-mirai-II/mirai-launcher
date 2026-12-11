import { describe, expect, it } from 'vitest'
import { compareVersions, findNeoForgeVersionDir, groupByMinecraft, parseNeoForgeVersion } from '@shared/neoforge'
import { isValidNickname } from '@shared/nickname'
import { offlineUuid } from '@shared/uuid'

describe('parseNeoForgeVersion', () => {
  it.each([
    ['21.1.80', '1.21.1', false],
    ['21.0.5', '1.21', false],
    ['20.4.237', '1.20.4', false],
    ['20.2.3-beta', '1.20.2', true],
    ['21.11.45', '1.21.11', false],
    ['26.1.2.112', '26.1.2', false],
    ['26.2.0.88', '26.2', false],
    ['26.1.1.15-beta', '26.1.1', true]
  ])('%s -> MC %s', (version, minecraft, beta) => {
    expect(parseNeoForgeVersion(version)).toEqual({ version, minecraft, beta })
  })

  it.each(['0.25w14craftmine.3-beta', '26.1.0.0-alpha.1+snapshot-1', 'abc', '21.1', ''])('descarta %s', (version) => {
    expect(parseNeoForgeVersion(version)).toBeNull()
  })
})

describe('compareVersions', () => {
  it('compara numericamente, não por texto', () => {
    expect(compareVersions('21.1.9', '21.1.80')).toBeLessThan(0)
    expect(compareVersions('21.10.1', '21.9.99')).toBeGreaterThan(0)
    expect(compareVersions('21.1.80-beta', '21.1.80')).toBe(0)
  })
})

describe('groupByMinecraft', () => {
  const all = ['20.4.1-beta', '20.4.2', '21.1.5', '21.1.80', '21.0.9', '26.1.2.10', '26.1.0.0-alpha.1+snapshot-1', '21.11.3-beta']

  it('ordena Minecraft mais novo primeiro e versões mais novas primeiro, sem betas', () => {
    const groups = groupByMinecraft(all, false)
    expect(groups.map((g) => g.minecraft)).toEqual(['26.1.2', '1.21.1', '1.21', '1.20.4'])
    expect(groups[1].versions.map((v) => v.version)).toEqual(['21.1.80', '21.1.5'])
    expect(groups[3].versions.map((v) => v.version)).toEqual(['20.4.2'])
  })

  it('inclui betas quando pedido', () => {
    const groups = groupByMinecraft(all, true)
    expect(groups[0].minecraft).toBe('26.1.2')
    expect(groups[1].minecraft).toBe('1.21.11')
    expect(groups.find((g) => g.minecraft === '1.20.4')?.versions[1].beta).toBe(true)
  })
})

describe('offlineUuid / nickname', () => {
  it('gera o UUID offline padrão do Minecraft', () => {
    // Valor conhecido: UUID.nameUUIDFromBytes("OfflinePlayer:Notch")
    expect(offlineUuid('Notch')).toBe('b50ad385-829d-3141-a216-7e7d7539ba7f')
  })

  it('valida nicknames', () => {
    expect(isValidNickname('Steve_01')).toBe(true)
    expect(isValidNickname('ab')).toBe(false)
    expect(isValidNickname('nome com espaço')).toBe(false)
    expect(isValidNickname('a'.repeat(17))).toBe(false)
  })
})

describe('findNeoForgeVersionDir', () => {
  const dirs = ['1.21.1', 'neoforge-21.1.80', 'neoforge-21.1.8', 'neoforge-21.1.200-beta']

  it('acha a pasta exata, sem confundir 21.1.8 com 21.1.80', () => {
    expect(findNeoForgeVersionDir(dirs, '21.1.8')).toBe('neoforge-21.1.8')
    expect(findNeoForgeVersionDir(dirs, '21.1.80')).toBe('neoforge-21.1.80')
    expect(findNeoForgeVersionDir(dirs, '21.1.200-beta')).toBe('neoforge-21.1.200-beta')
  })

  it('não aceita uma versão que só existe como prefixo de outra', () => {
    expect(findNeoForgeVersionDir(['neoforge-21.1.80'], '21.1.8')).toBeNull()
    expect(findNeoForgeVersionDir(['neoforge-21.1.80'], '1.1.80')).toBeNull()
  })

  it('aceita nome diferente do padrão quando a versão aparece inteira', () => {
    expect(findNeoForgeVersionDir(['1.21.1-NeoForge-21.1.80'], '21.1.80')).toBe('1.21.1-NeoForge-21.1.80')
    expect(findNeoForgeVersionDir(['NeoForge-21.1.80'], '21.1.80')).toBe('NeoForge-21.1.80')
  })
})
