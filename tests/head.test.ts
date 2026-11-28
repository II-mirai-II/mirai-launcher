import { crc32, deflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { decodePng, encodePng, renderHead } from '../src/session-server/head'

function chunk(type: string, body: Buffer): Buffer {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(body.length)
  const typed = Buffer.concat([Buffer.from(type, 'ascii'), body])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(typed))
  return Buffer.concat([len, typed, crc])
}

/** PNG RGBA com todas as linhas usando o filtro `filter` (0..4), como fazem os editores de skin. */
function pngWithFilter(width: number, height: number, data: Buffer, filter: number): Buffer {
  const stride = width * 4
  const raw = Buffer.alloc((stride + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = filter
    for (let x = 0; x < stride; x++) {
      const cur = data[y * stride + x]
      const left = x >= 4 ? data[y * stride + x - 4] : 0
      const up = y > 0 ? data[(y - 1) * stride + x] : 0
      const upLeft = y > 0 && x >= 4 ? data[(y - 1) * stride + x - 4] : 0
      let pred = 0
      if (filter === 1) pred = left
      else if (filter === 2) pred = up
      else if (filter === 3) pred = (left + up) >> 1
      else if (filter === 4) {
        const p = left + up - upLeft
        const pa = Math.abs(p - left)
        const pb = Math.abs(p - up)
        const pc = Math.abs(p - upLeft)
        pred = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft
      }
      raw[y * (stride + 1) + 1 + x] = (cur - pred) & 0xff
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))
  ])
}

function pixel(img: { width: number; data: Buffer }, x: number, y: number): number[] {
  const i = (y * img.width + x) * 4
  return [...img.data.subarray(i, i + 4)]
}

describe('cabeça do jogador (avatar no Discord)', () => {
  it('decodifica PNG com qualquer filtro de linha', () => {
    const data = Buffer.alloc(16 * 16 * 4)
    for (let i = 0; i < data.length; i++) data[i] = (i * 37 + (i >> 4) * 11) & 0xff
    for (const filter of [0, 1, 2, 3, 4]) {
      expect(decodePng(pngWithFilter(16, 16, data, filter)).data.equals(data)).toBe(true)
    }
  })

  it('recorta o rosto, aplica o chapéu por cima e amplia sem suavizar', () => {
    const skin = Buffer.alloc(64 * 64 * 4)
    const set = (x: number, y: number, rgba: number[]): void => {
      skin.set(rgba, (y * 64 + x) * 4)
    }
    for (let y = 8; y < 16; y++) for (let x = 8; x < 16; x++) set(x, y, [200, 0, 0, 255]) // rosto vermelho
    set(40, 8, [0, 0, 255, 255]) // chapéu opaco no canto superior esquerdo
    set(47, 15, [0, 0, 255, 0]) // chapéu transparente: não muda o rosto
    const head = decodePng(renderHead(pngWithFilter(64, 64, skin, 4), 128))

    expect(head.width).toBe(128)
    expect(head.height).toBe(128)
    expect(pixel(head, 0, 0)).toEqual([0, 0, 255, 255]) // bloco 16x16 do chapéu
    expect(pixel(head, 15, 15)).toEqual([0, 0, 255, 255])
    expect(pixel(head, 16, 0)).toEqual([200, 0, 0, 255])
    expect(pixel(head, 127, 127)).toEqual([200, 0, 0, 255])
  })

  it('aceita skin antiga 64x32', () => {
    const skin = encodePng({ width: 64, height: 32, data: Buffer.alloc(64 * 32 * 4, 255) })
    expect(decodePng(renderHead(skin, 64)).width).toBe(64)
  })
})
