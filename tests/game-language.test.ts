import { describe, expect, it } from 'vitest'
import { syncGameLanguage } from '../src/shared/game-language'

describe('syncGameLanguage', () => {
  it('troca entre os idiomas do launcher', () => {
    expect(syncGameLanguage('version:3955\nlang:pt_br\nfov:0.0\n', 'en')).toBe('version:3955\nlang:en_us\nfov:0.0\n')
    expect(syncGameLanguage('lang:en_us\n', 'pt')).toBe('lang:pt_br\n')
  })

  it('não mexe quando já está certo', () => {
    expect(syncGameLanguage('lang:pt_br\n', 'pt')).toBeNull()
  })

  it('cria o options.txt ou a linha quando faltam', () => {
    expect(syncGameLanguage('', 'pt')).toBe('lang:pt_br\n')
    expect(syncGameLanguage('fov:0.0\r\n', 'pt')).toBe('fov:0.0\nlang:pt_br\n')
  })

  it('respeita outro idioma escolhido no jogo', () => {
    expect(syncGameLanguage('lang:es_es\n', 'en')).toBeNull()
    expect(syncGameLanguage('lang:pt_pt\n', 'pt')).toBeNull()
  })
})
