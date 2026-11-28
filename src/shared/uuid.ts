import { createHash } from 'node:crypto'

/**
 * UUID "offline" padrão do Minecraft: UUID v3 de "OfflinePlayer:<nick>" (MD5).
 * O mesmo nick gera sempre o mesmo UUID em qualquer máquina.
 */
export function offlineUuid(nickname: string): string {
  const hash = createHash('md5').update(`OfflinePlayer:${nickname}`, 'utf8').digest()
  hash[6] = (hash[6] & 0x0f) | 0x30
  hash[8] = (hash[8] & 0x3f) | 0x80
  const hex = hash.toString('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/** UUID sem hífens (formato usado nas respostas da API Yggdrasil). */
export function undashedUuid(uuid: string): string {
  return uuid.replace(/-/g, '')
}

export function dashUuid(undashed: string): string {
  const h = undashed.replace(/-/g, '').toLowerCase()
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}
