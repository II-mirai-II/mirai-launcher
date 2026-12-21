import { describe, expect, it } from 'vitest'
import { buildActivity, phaseFromLog, type PresenceState, type PresenceTexts } from '../src/shared/discord-presence'

const texts: PresenceTexts = {
  launcher: 'No Mirai Launcher',
  menu: 'No menu do jogo',
  groupServer: 'No servidor do grupo',
  otherServer: 'Num servidor',
  local: 'Num mundo local',
  pack: 'Modpack Survival Plus',
  image: 'Mirai Launcher',
  button: 'Baixar o Mirai Launcher'
}

const menu: PresenceState = { phase: 'menu', host: null, since: 1000 }

describe('phaseFromLog', () => {
  it('entra no servidor pela linha do ConnectScreen', () => {
    const line = '[21dez.2026 13:00:18.087] [Render thread/INFO] [net.minecraft.client.gui.screens.ConnectScreen/]: Connecting to 100.96.77.4, 25565'
    expect(phaseFromLog(menu, line)).toEqual({ phase: 'server', host: '100.96.77.4', since: 1000 })
  })

  it('mundo local e volta ao menu', () => {
    const local = phaseFromLog(menu, '[Server thread/INFO] [minecraft/IntegratedServer]: Starting integrated minecraft server version 1.21.1')
    expect(local.phase).toBe('local')
    expect(phaseFromLog(local, '[Server thread/INFO] [minecraft/MinecraftServer]: Stopping server').phase).toBe('menu')
  })

  it('volta ao menu quando o servidor derruba a conexão', () => {
    const server: PresenceState = { phase: 'server', host: 'x', since: 1 }
    expect(phaseFromLog(server, '[Render thread/WARN] [minecraft/ClientCommonPacketListenerImpl]: Client disconnected with reason: Servidor fechado').phase).toBe('menu')
  })

  it('ignora linhas comuns e não mexe no estado do launcher', () => {
    expect(phaseFromLog(menu, 'Sound engine started')).toBe(menu)
    const launcher: PresenceState = { phase: 'launcher', host: null, since: 1 }
    expect(phaseFromLog(launcher, 'ConnectScreen: Connecting to a, 1')).toBe(launcher)
  })
})

describe('buildActivity', () => {
  it('servidor do grupo pelo endereço do preset', () => {
    const a = buildActivity({ phase: 'server', host: '100.96.77.4', since: 5 }, texts, '100.96.77.4')
    expect(a.details).toBe('No servidor do grupo')
    expect(a.state).toBe('Modpack Survival Plus')
    expect(a.timestamps.start).toBe(5)
    expect(a.buttons[0]?.url).toMatch(/^https:\/\/github\.com\//)
  })

  it('outro servidor e launcher', () => {
    expect(buildActivity({ phase: 'server', host: 'localhost', since: 5 }, texts, '100.96.77.4').details).toBe('Num servidor')
    const l = buildActivity({ phase: 'launcher', host: null, since: 5 }, texts, null)
    expect(l.details).toBe('No Mirai Launcher')
    expect(l.state).toBeUndefined()
  })

  it('respeita os limites do Discord', () => {
    const a = buildActivity(menu, { ...texts, button: 'x'.repeat(40), menu: 'a' }, null)
    expect(a.buttons[0]?.label.length).toBeLessThanOrEqual(32)
    expect(a.details.length).toBeGreaterThanOrEqual(2)
  })
})
