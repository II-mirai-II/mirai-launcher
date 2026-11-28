import { createSocket } from 'node:dgram'
import { afterEach, describe, expect, it } from 'vitest'
import { normalizeAddress } from '../src/shared/address'
import { getLanAddresses, startListener } from '../src/session-server/discovery'
import { DISCOVERY_PORT, type DiscoveredHost } from '../src/shared/types'

const stops: Array<() => void> = []
afterEach(() => {
  while (stops.length) stops.pop()!()
})

function send(payload: unknown): Promise<void> {
  const socket = createSocket('udp4')
  const data = Buffer.from(typeof payload === 'string' ? payload : JSON.stringify(payload))
  return new Promise((resolve, reject) => {
    socket.send(data, DISCOVERY_PORT, '127.0.0.1', (err) => {
      socket.close()
      if (err) reject(err)
      else resolve()
    })
  })
}

const announcement = (over: Record<string, unknown> = {}) => ({ app: 'mirai', v: 1, id: 'host-1', name: 'Sala do Ruben', hostNick: 'Ruben', port: 25585, passwordRequired: false, ...over })

function waitFor(predicate: () => boolean, ms = 3000): Promise<void> {
  return new Promise((resolve, reject) => {
    const start = Date.now()
    const timer = setInterval(() => {
      if (predicate()) {
        clearInterval(timer)
        resolve()
      } else if (Date.now() - start > ms) {
        clearInterval(timer)
        reject(new Error('timeout'))
      }
    }, 20)
  })
}

describe('descoberta de hosts na LAN', () => {
  it('lista um host anunciado, com o endereço de origem do pacote', async () => {
    let latest: DiscoveredHost[] = []
    stops.push(startListener((hosts) => (latest = hosts)))
    await new Promise((r) => setTimeout(r, 100)) // dá tempo ao bind do socket
    await send(announcement())
    await waitFor(() => latest.length === 1)
    expect(latest[0]).toMatchObject({ id: 'host-1', name: 'Sala do Ruben', hostNick: 'Ruben', port: 25585, address: '127.0.0.1', passwordRequired: false })
  })

  it('ignora pacotes inválidos e o próprio anúncio', async () => {
    let latest: DiscoveredHost[] = []
    stops.push(startListener((hosts) => (latest = hosts), 'eu-mesmo'))
    await new Promise((r) => setTimeout(r, 100))
    await send('isto não é json')
    await send(announcement({ app: 'outro-app' }))
    await send(announcement({ port: 70000 }))
    await send(announcement({ name: 'x'.repeat(100) }))
    await send(announcement({ id: 'eu-mesmo' }))
    await send(announcement({ id: 'valido', name: 'Valido' })) // sentinela: chega por último
    await waitFor(() => latest.length > 0)
    expect(latest.map((h) => h.id)).toEqual(['valido'])
  })
})

describe('endereços', () => {
  it('lista IPs da LAN sem link-local', () => {
    for (const ip of getLanAddresses()) expect(ip.startsWith('169.254.')).toBe(false)
  })

  it.each([
    ['192.168.0.10', '192.168.0.10:25585'],
    ['192.168.0.10:30000', '192.168.0.10:30000'],
    ['http://meu.servidor.com:25585/', 'meu.servidor.com:25585'],
    ['  HTTPS://exemplo.org  ', 'exemplo.org:25585']
  ])('normaliza %j', (input, expected) => expect(normalizeAddress(input)).toBe(expected))

  it.each(['', 'a b', 'host:abc', 'host:0', 'host:70000', 'ht!tp://x', 'host:1:2'])('recusa %j', (input) => expect(() => normalizeAddress(input)).toThrow('Endereço inválido'))
})
