import { readFile, writeFile } from 'node:fs/promises'
import { t } from './i18n'

/**
 * servers.dat do Minecraft (NBT sem compressão). Só o necessário para renomear uma entrada: as outras
 * tags, inclusive os ícones e os textos (Modified UTF-8), são copiadas byte a byte.
 */
const END = 0
const STRING = 8
const LIST = 9
const COMPOUND = 10
const FIXED_SIZE: Record<number, number> = { 1: 1, 2: 2, 3: 4, 4: 8, 5: 4, 6: 8 }
const ARRAY_ITEM_SIZE: Record<number, number> = { 7: 1, 11: 4, 12: 8 }

type Tag =
  | { type: typeof STRING; raw: Buffer }
  | { type: typeof LIST; of: number; items: Tag[] }
  | { type: typeof COMPOUND; entries: Array<[name: Buffer, tag: Tag]> }
  | { type: number; raw: Buffer }

class Reader {
  pos = 0
  constructor(private readonly buf: Buffer) {}

  take(n: number): Buffer {
    if (n < 0 || this.pos + n > this.buf.length) throw new Error('NBT truncado.')
    const out = this.buf.subarray(this.pos, this.pos + n)
    this.pos += n
    return out
  }

  u8(): number {
    return this.take(1)[0]
  }

  i32(): number {
    return this.take(4).readInt32BE(0)
  }

  str(): Buffer {
    return this.take(this.take(2).readUInt16BE(0))
  }

  since(start: number): Buffer {
    return this.buf.subarray(start, this.pos)
  }
}

function readPayload(r: Reader, type: number, depth: number): Tag {
  if (depth > 64) throw new Error('NBT aninhado demais.')
  const start = r.pos
  if (type in FIXED_SIZE) {
    r.take(FIXED_SIZE[type])
    return { type, raw: r.since(start) }
  }
  if (type in ARRAY_ITEM_SIZE) {
    r.take(r.i32() * ARRAY_ITEM_SIZE[type])
    return { type, raw: r.since(start) }
  }
  if (type === STRING) return { type, raw: r.str() }
  if (type === LIST) {
    const of = r.u8()
    const count = r.i32()
    const items: Tag[] = []
    for (let i = 0; i < count; i++) items.push(readPayload(r, of, depth + 1))
    return { type, of, items }
  }
  if (type === COMPOUND) {
    const entries: Array<[Buffer, Tag]> = []
    for (let t = r.u8(); t !== END; t = r.u8()) entries.push([r.str(), readPayload(r, t, depth + 1)])
    return { type, entries }
  }
  throw new Error(`Tag NBT desconhecida: ${type}.`)
}

function u16(n: number): Buffer {
  const b = Buffer.alloc(2)
  b.writeUInt16BE(n)
  return b
}

function writePayload(tag: Tag, out: Buffer[]): void {
  if ('entries' in tag) {
    for (const [name, child] of tag.entries) {
      out.push(Buffer.of(child.type), u16(name.length), name)
      writePayload(child, out)
    }
    out.push(Buffer.of(END))
  } else if ('items' in tag) {
    const count = Buffer.alloc(4)
    count.writeInt32BE(tag.items.length)
    out.push(Buffer.of(tag.of), count)
    for (const item of tag.items) writePayload(item, out)
  } else if (tag.type === STRING) {
    out.push(u16(tag.raw.length), tag.raw)
  } else {
    out.push(tag.raw)
  }
}

function sameServer(a: string, b: string): boolean {
  const norm = (s: string): string => s.trim().toLowerCase().replace(/:25565$/, '')
  return norm(a) === norm(b)
}

/**
 * Dá o nome `name` às entradas cujo endereço é `address`. Devolve o arquivo novo, ou null se nada mudou.
 * Lança erro se o conteúdo não for um servers.dat válido.
 */
export function renameServer(data: Buffer, address: string, name: string): Buffer | null {
  const r = new Reader(data)
  if (r.u8() !== COMPOUND) throw new Error(t('err.serversDat'))
  const rootName = r.str()
  const root = readPayload(r, COMPOUND, 0)
  if (!('entries' in root)) throw new Error(t('err.serversDat'))

  const servers = root.entries.find(([n]) => n.toString('utf8') === 'servers')?.[1]
  if (!servers || !('items' in servers)) return null
  const newName = Buffer.from(name, 'utf8')
  let changed = false
  for (const server of servers.items) {
    if (!('entries' in server)) continue
    const field = (key: string): Tag | undefined => server.entries.find(([n, t]) => t.type === STRING && n.toString('utf8') === key)?.[1]
    const ip = field('ip')
    if (!ip || !('raw' in ip) || !sameServer(ip.raw.toString('utf8'), address)) continue
    const current = field('name')
    if (current && 'raw' in current) {
      if (current.raw.equals(newName)) continue
      current.raw = newName
    } else {
      server.entries.unshift([Buffer.from('name', 'utf8'), { type: STRING, raw: newName }])
    }
    changed = true
  }
  if (!changed) return null

  const out: Buffer[] = [Buffer.of(COMPOUND), u16(rootName.length), rootName]
  writePayload(root, out)
  return Buffer.concat(out)
}

/** Versão em arquivo de renameServer: arquivo ausente, ilegível ou bloqueado fica como está. Devolve se gravou. */
export async function renameServerInFile(file: string, address: string, name: string): Promise<boolean> {
  try {
    const next = renameServer(await readFile(file), address, name)
    if (!next) return false
    await writeFile(file, next)
    return true
  } catch {
    return false
  }
}
