import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crc32, deflateRawSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import { fileRangeSource, httpRangeSource, readZipEntries, type RangeSource } from '../src/main/zip-range'

/** ZIP mínimo (sem ZIP64) com entradas guardadas (store) ou comprimidas (deflate). */
function makeZip(entries: { name: string; data: Buffer; deflate?: boolean }[], comment = ''): Buffer {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const e of entries) {
    const name = Buffer.from(e.name)
    const body = e.deflate ? deflateRawSync(e.data) : e.data
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(e.deflate ? 8 : 0, 8)
    local.writeUInt32LE(crc32(e.data), 14)
    local.writeUInt32LE(body.length, 18)
    local.writeUInt32LE(e.data.length, 22)
    local.writeUInt16LE(name.length, 26)
    local.writeUInt16LE(3, 28) // campo extra, para provar que é pulado
    const extra = Buffer.from([1, 2, 3])
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(e.deflate ? 8 : 0, 10)
    central.writeUInt32LE(crc32(e.data), 16)
    central.writeUInt32LE(body.length, 20)
    central.writeUInt32LE(e.data.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(offset, 42)
    locals.push(local, name, extra, body)
    centrals.push(central, name)
    offset += 30 + name.length + extra.length + body.length
  }
  const cd = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(cd.length, 12)
  end.writeUInt32LE(offset, 16)
  end.writeUInt16LE(Buffer.byteLength(comment), 20)
  return Buffer.concat([...locals, cd, end, Buffer.from(comment)])
}

const memorySource = (buf: Buffer, reads: [number, number][] = []): RangeSource => ({
  size: buf.length,
  read: async (start, end) => {
    reads.push([start, end])
    return buf.subarray(start, end)
  }
})

const big = Buffer.alloc(300_000, 7) // empurra o diretório central para fora da primeira leitura

describe('leitura parcial de ZIP', () => {
  it('lê entradas guardadas e comprimidas e ignora as ausentes', async () => {
    const zip = makeZip([
      { name: 'a.txt', data: Buffer.from('olá') },
      { name: 'pasta/b.png', data: Buffer.from('conteúdo comprimido '.repeat(50)), deflate: true }
    ], 'comentário')
    const out = await readZipEntries(memorySource(zip), ['pasta/b.png', 'a.txt', 'nao-existe'])
    expect(out.get('a.txt')?.toString()).toBe('olá')
    expect(out.get('pasta/b.png')?.toString()).toBe('conteúdo comprimido '.repeat(50))
    expect(out.has('nao-existe')).toBe(false)
  })

  it('não lê o arquivo inteiro: só o fim, o diretório e a entrada', async () => {
    const zip = makeZip([{ name: 'grande.bin', data: big }, { name: 'alvo.txt', data: Buffer.from('achou') }])
    const reads: [number, number][] = []
    const out = await readZipEntries(memorySource(zip, reads), ['alvo.txt'])
    expect(out.get('alvo.txt')?.toString()).toBe('achou')
    const total = reads.reduce((n, [s, e]) => n + (e - s), 0)
    expect(total).toBeLessThan(80_000)
  })

  it('recusa um arquivo que não é ZIP', async () => {
    await expect(readZipEntries(memorySource(Buffer.alloc(100)), ['x'])).rejects.toThrow(/ZIP inválido/)
  })

  describe('fontes', () => {
    let dir: string | null = null
    afterEach(async () => {
      if (dir) await rm(dir, { recursive: true, force: true })
      dir = null
    })

    it('arquivo em disco', async () => {
      dir = await mkdtemp(join(tmpdir(), 'zip-range-'))
      const file = join(dir, 'x.jar')
      await writeFile(file, makeZip([{ name: 'grande.bin', data: big }, { name: 'k.txt', data: Buffer.from('ok'), deflate: true }]))
      const source = await fileRangeSource(file)
      try {
        expect((await readZipEntries(source, ['k.txt'])).get('k.txt')?.toString()).toBe('ok')
      } finally {
        await source.close?.()
      }
    })

    it('HTTP com Range, usando Content-Range para saber o tamanho', async () => {
      const zip = makeZip([{ name: 'grande.bin', data: big }, { name: 'k.txt', data: Buffer.from('remoto') }])
      const ranges: string[] = []
      const fakeFetch = (async (_url: string, init?: RequestInit) => {
        const range = new Headers(init?.headers).get('range')!
        ranges.push(range)
        const suffix = /^bytes=-(\d+)$/.exec(range)
        const [start, end] = suffix ? [Math.max(0, zip.length - Number(suffix[1])), zip.length - 1] : range.slice(6).split('-').map(Number)
        return new Response(zip.subarray(start, end + 1), { status: 206, headers: { 'Content-Range': `bytes ${start}-${end}/${zip.length}` } })
      }) as typeof fetch
      const source = await httpRangeSource('http://x/client.jar', {}, fakeFetch)
      expect((await readZipEntries(source, ['k.txt'])).get('k.txt')?.toString()).toBe('remoto')
      expect(ranges[0]).toMatch(/^bytes=-\d+$/)
    })

    it('HTTP sem suporte a Range é recusado (não baixa o arquivo todo)', async () => {
      const fakeFetch = (async () => new Response('tudo', { status: 200 })) as unknown as typeof fetch
      await expect(httpRangeSource('http://x/client.jar', {}, fakeFetch)).rejects.toThrow(/leitura parcial/)
    })
  })
})
