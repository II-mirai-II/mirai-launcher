import { createSocket } from 'node:dgram'
import { networkInterfaces } from 'node:os'
import { DISCOVERY_PORT, type DiscoveredHost } from '../shared/types'

export interface Announcement {
  id: string
  name: string
  hostNick: string
  port: number
  passwordRequired: boolean
}

const APP_TAG = 'mirai'
const PROTOCOL_VERSION = 1
const ANNOUNCE_INTERVAL_MS = 2000
const HOST_TTL_MS = 7000

interface Ipv4Interface {
  address: string
  netmask: string
}

function ipv4Interfaces(): Ipv4Interface[] {
  const result: Ipv4Interface[] = []
  for (const addrs of Object.values(networkInterfaces())) {
    for (const a of addrs ?? []) {
      if (a.family === 'IPv4' && !a.internal) result.push({ address: a.address, netmask: a.netmask })
    }
  }
  return result
}

function privateRank(address: string): number {
  if (address.startsWith('192.168.')) return 0
  if (address.startsWith('10.')) return 1
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(address)) return 2
  return 3
}

/** IPv4 desta máquina utilizáveis por outros jogadores (LAN primeiro). Sem link-local (169.254.x.x). */
export function getLanAddresses(): string[] {
  return ipv4Interfaces()
    .map((i) => i.address)
    .filter((a) => !a.startsWith('169.254.'))
    .sort((a, b) => privateRank(a) - privateRank(b))
}

function broadcastAddress({ address, netmask }: Ipv4Interface): string {
  const ip = address.split('.').map(Number)
  const mask = netmask.split('.').map(Number)
  return ip.map((octet, i) => (octet & mask[i]) | (~mask[i] & 255)).join('.')
}

/** Anuncia este host na LAN por broadcast UDP. Devolve a função que para o anúncio. */
export function startAnnouncer(info: Announcement): () => void {
  const socket = createSocket('udp4')
  const payload = Buffer.from(JSON.stringify({ app: APP_TAG, v: PROTOCOL_VERSION, ...info }))
  let timer: NodeJS.Timeout | null = null
  let closed = false

  const send = (): void => {
    const targets = new Set<string>(['255.255.255.255'])
    for (const iface of ipv4Interfaces()) targets.add(broadcastAddress(iface))
    for (const target of targets) {
      socket.send(payload, DISCOVERY_PORT, target, () => undefined)
    }
  }

  socket.on('error', () => undefined)
  socket.bind(0, () => {
    if (closed) return
    socket.setBroadcast(true)
    send()
    timer = setInterval(send, ANNOUNCE_INTERVAL_MS)
  })

  return () => {
    closed = true
    if (timer) clearInterval(timer)
    try {
      socket.close()
    } catch {
      // já fechado
    }
  }
}

function parseAnnouncement(raw: Buffer): Announcement | null {
  let data: unknown
  try {
    data = JSON.parse(raw.toString('utf8'))
  } catch {
    return null
  }
  if (typeof data !== 'object' || data === null) return null
  const d = data as Record<string, unknown>
  if (d.app !== APP_TAG || d.v !== PROTOCOL_VERSION) return null
  if (typeof d.id !== 'string' || d.id.length === 0 || d.id.length > 64) return null
  if (typeof d.name !== 'string' || d.name.length > 40) return null
  if (typeof d.hostNick !== 'string' || d.hostNick.length > 16) return null
  if (typeof d.port !== 'number' || !Number.isInteger(d.port) || d.port < 1 || d.port > 65535) return null
  return { id: d.id, name: d.name, hostNick: d.hostNick, port: d.port, passwordRequired: d.passwordRequired === true }
}

/** Escuta anúncios de hosts na LAN. Devolve a função que para a escuta. */
export function startListener(onChange: (hosts: DiscoveredHost[]) => void, ignoreId?: string): () => void {
  const socket = createSocket({ type: 'udp4', reuseAddr: true })
  const hosts = new Map<string, DiscoveredHost>()

  const emit = (): void => onChange([...hosts.values()].sort((a, b) => a.name.localeCompare(b.name)))

  socket.on('error', () => undefined)
  socket.on('message', (msg, rinfo) => {
    const ann = parseAnnouncement(msg)
    if (!ann || ann.id === ignoreId) return
    const known = hosts.get(ann.id)
    const next: DiscoveredHost = { ...ann, address: rinfo.address, lastSeen: Date.now() }
    hosts.set(ann.id, next)
    const changed =
      !known || known.address !== next.address || known.port !== next.port || known.name !== next.name || known.hostNick !== next.hostNick
    if (changed) emit()
  })
  socket.bind(DISCOVERY_PORT)

  const pruneTimer = setInterval(() => {
    const limit = Date.now() - HOST_TTL_MS
    let removed = false
    for (const [id, h] of hosts) {
      if (h.lastSeen < limit) {
        hosts.delete(id)
        removed = true
      }
    }
    if (removed) emit()
  }, ANNOUNCE_INTERVAL_MS)

  return () => {
    clearInterval(pruneTimer)
    try {
      socket.close()
    } catch {
      // já fechado
    }
  }
}
