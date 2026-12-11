import { open } from 'node:fs/promises'
import { inflateRawSync } from 'node:zlib'

/**
 * Leitura de arquivos dentro de um ZIP lendo só os trechos necessários (fim do arquivo, diretório
 * central e as entradas pedidas). Serve tanto para um .jar em disco quanto para um remoto via HTTP
 * Range, sem baixar o arquivo inteiro.
 */
export interface RangeSource {
  size: number
  /** Bytes [start, end). */
  read: (start: number, end: number) => Promise<Buffer>
  close?: () => Promise<void>
}

const EOCD_SIG = 0x06054b50
const CD_SIG = 0x02014b50
const LOCAL_SIG = 0x04034b50
/** O fim do diretório central fica nos últimos 22 bytes + até 64 KB de comentário. */
const TAIL = 22 + 0xffff

/** Devolve as entradas encontradas (nome -> conteúdo); nomes ausentes não aparecem no mapa. */
export async function readZipEntries(source: RangeSource, names: readonly string[]): Promise<Map<string, Buffer>> {
  const tailStart = Math.max(0, source.size - TAIL)
  const tail = await source.read(tailStart, source.size)
  let eocd = -1
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tail.readUInt32LE(i) === EOCD_SIG) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('Arquivo ZIP inválido (fim do diretório central não encontrado).')
  const cdSize = tail.readUInt32LE(eocd + 12)
  const cdOffset = tail.readUInt32LE(eocd + 16)
  if (cdSize === 0xffffffff || cdOffset === 0xffffffff) throw new Error('ZIP64 não suportado.')

  const cd = cdOffset >= tailStart && cdOffset + cdSize <= source.size ? tail.subarray(cdOffset - tailStart, cdOffset - tailStart + cdSize) : await source.read(cdOffset, cdOffset + cdSize)

  const wanted = new Set(names)
  const found: { name: string; method: number; compSize: number; offset: number }[] = []
  for (let p = 0; p + 46 <= cd.length && found.length < wanted.size; ) {
    if (cd.readUInt32LE(p) !== CD_SIG) throw new Error('Diretório central do ZIP corrompido.')
    const method = cd.readUInt16LE(p + 10)
    const compSize = cd.readUInt32LE(p + 20)
    const nameLen = cd.readUInt16LE(p + 28)
    const extraLen = cd.readUInt16LE(p + 30)
    const commentLen = cd.readUInt16LE(p + 32)
    const offset = cd.readUInt32LE(p + 42)
    const name = cd.toString('utf8', p + 46, p + 46 + nameLen)
    if (wanted.has(name)) found.push({ name, method, compSize, offset })
    p += 46 + nameLen + extraLen + commentLen
  }

  const out = new Map<string, Buffer>()
  for (const entry of found) {
    const header = await source.read(entry.offset, entry.offset + 30)
    if (header.readUInt32LE(0) !== LOCAL_SIG) throw new Error(`Entrada do ZIP corrompida: ${entry.name}`)
    const dataStart = entry.offset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28)
    const raw = await source.read(dataStart, dataStart + entry.compSize)
    if (entry.method === 0) out.set(entry.name, raw)
    else if (entry.method === 8) out.set(entry.name, inflateRawSync(raw))
    else throw new Error(`Compressão não suportada em ${entry.name}.`)
  }
  return out
}

export async function fileRangeSource(path: string): Promise<RangeSource> {
  const handle = await open(path, 'r')
  const { size } = await handle.stat()
  return {
    size,
    read: async (start, end) => {
      const buf = Buffer.alloc(end - start)
      const { bytesRead } = await handle.read(buf, 0, buf.length, start)
      return buf.subarray(0, bytesRead)
    },
    close: () => handle.close()
  }
}

/**
 * Fonte HTTP por Range. A primeira leitura (sufixo "bytes=-N") já descobre o tamanho total pelo
 * Content-Range. Servidores que ignoram Range (respondem 200) são recusados, para não baixar tudo.
 */
export async function httpRangeSource(url: string, headers: Record<string, string> = {}, fetchImpl: typeof fetch = fetch, timeoutMs = 20_000): Promise<RangeSource> {
  const get = async (range: string): Promise<{ body: Buffer; total: number }> => {
    const res = await fetchImpl(url, { headers: { ...headers, Range: range }, signal: AbortSignal.timeout(timeoutMs) })
    if (res.status !== 206) throw new Error(`O servidor não aceitou leitura parcial (HTTP ${res.status}).`)
    const match = /\/(\d+)\s*$/.exec(res.headers.get('content-range') ?? '')
    if (!match) throw new Error('Resposta parcial sem Content-Range.')
    return { body: Buffer.from(await res.arrayBuffer()), total: Number(match[1]) }
  }
  const first = await get(`bytes=-${TAIL}`)
  const size = first.total
  const firstStart = size - first.body.length
  return {
    size,
    read: async (start, end) => {
      if (start >= firstStart) return first.body.subarray(start - firstStart, end - firstStart)
      if (end <= start) return Buffer.alloc(0)
      return (await get(`bytes=${start}-${end - 1}`)).body
    }
  }
}
