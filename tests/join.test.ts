import { describe, expect, it } from 'vitest'
import { joinServerOptions } from '../src/main/join'

describe('entrar direto num servidor', () => {
  it('Minecraft 1.20+ usa --quickPlayMultiplayer (ignora --server/--port)', () => {
    expect(joinServerOptions('1.21.1', '192.168.18.189:25565')).toEqual({ quickPlayMultiplayer: '192.168.18.189:25565' })
    expect(joinServerOptions('1.20.1', 'mc.exemplo.com')).toEqual({ quickPlayMultiplayer: 'mc.exemplo.com:25565' })
    expect(joinServerOptions('26.1', '10.0.0.5:1026')).toEqual({ quickPlayMultiplayer: '10.0.0.5:1026' })
  })

  it('versões antigas continuam com --server/--port', () => {
    expect(joinServerOptions('1.19.4', '10.0.0.5:25570')).toEqual({ server: { ip: '10.0.0.5', port: 25570 } })
    expect(joinServerOptions('1.16.5', '10.0.0.5')).toEqual({ server: { ip: '10.0.0.5', port: undefined } })
  })

  it('recusa endereço ou porta inválidos', () => {
    expect(() => joinServerOptions('1.21.1', 'host com espaço')).toThrow()
    expect(() => joinServerOptions('1.21.1', '10.0.0.5:99999')).toThrow()
  })
})
