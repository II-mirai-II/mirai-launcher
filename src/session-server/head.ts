import { crc32, deflateSync, inflateSync } from 'node:zlib'

/** Imagem RGBA (4 bytes por pixel, linha a linha). */
export interface RgbaImage {
  width: number
  height: number
  data: Buffer
}

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/** Decodifica PNG de 8 bits sem entrelaçamento (cinza, RGB, paleta, cinza+alfa, RGBA) — o suficiente para skins. */
export function decodePng(buf: Buffer): RgbaImage {
  if (!buf.subarray(0, 8).equals(SIGNATURE)) throw new Error('Não é um PNG.')
  let pos = 8
  let width = 0
  let height = 0
  let colorType = 0
  let palette: Buffer | null = null
  let alphaTable: Buffer | null = null
  const idat: Buffer[] = []
  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos)
    const type = buf.toString('ascii', pos + 4, pos + 8)
    const body = buf.subarray(pos + 8, pos + 8 + len)
    if (type === 'IHDR') {
      width = body.readUInt32BE(0)
      height = body.readUInt32BE(4)
      colorType = body[9]
      if (body[8] !== 8 || body[12] !== 0) throw new Error('PNG com profundidade ou entrelaçamento não suportados.')
    } else if (type === 'PLTE') palette = body
    else if (type === 'tRNS') alphaTable = body
    else if (type === 'IDAT') idat.push(body)
    else if (type === 'IEND') break
    pos += 12 + len
  }
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType]
  if (!channels || !width || !height) throw new Error('PNG não suportado.')

  const raw = inflateSync(Buffer.concat(idat))
  const stride = width * channels
  const pixels = Buffer.alloc(stride * height)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    for (let x = 0; x < stride; x++) {
      const left = x >= channels ? pixels[y * stride + x - channels] : 0
      const up = y > 0 ? pixels[(y - 1) * stride + x] : 0
      const upLeft = y > 0 && x >= channels ? pixels[(y - 1) * stride + x - channels] : 0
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
      pixels[y * stride + x] = (line[x] + pred) & 0xff
    }
  }

  const data = Buffer.alloc(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    const s = i * channels
    const d = i * 4
    if (colorType === 6) pixels.copy(data, d, s, s + 4)
    else if (colorType === 2) {
      pixels.copy(data, d, s, s + 3)
      data[d + 3] = 255
    } else if (colorType === 3) {
      const idx = pixels[s]
      if (palette) palette.copy(data, d, idx * 3, idx * 3 + 3)
      data[d + 3] = alphaTable && idx < alphaTable.length ? alphaTable[idx] : 255
    } else {
      data[d] = data[d + 1] = data[d + 2] = pixels[s]
      data[d + 3] = colorType === 4 ? pixels[s + 1] : 255
    }
  }
  return { width, height, data }
}

function chunk(type: string, body: Buffer): Buffer {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(body.length)
  const typed = Buffer.concat([Buffer.from(type, 'ascii'), body])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(typed))
  return Buffer.concat([len, typed, crc])
}

export function encodePng(img: RgbaImage): Buffer {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(img.width, 0)
  ihdr.writeUInt32BE(img.height, 4)
  ihdr[8] = 8 // profundidade
  ihdr[9] = 6 // RGBA
  const stride = img.width * 4
  const raw = Buffer.alloc((stride + 1) * img.height)
  for (let y = 0; y < img.height; y++) img.data.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride)
  return Buffer.concat([SIGNATURE, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

/** Rosto da skin (8x8 em 8,8) com a camada do chapéu (40,8) por cima, ampliado sem suavizar. */
export function renderHead(skinPng: Buffer, size = 128): Buffer {
  const skin = decodePng(skinPng)
  const px = (x: number, y: number): number => (y * skin.width + x) * 4
  const face = Buffer.alloc(8 * 8 * 4)
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const base = px(8 + x, 8 + y)
      const hat = px(40 + x, 8 + y)
      const a = skin.data[hat + 3] / 255
      const o = (y * 8 + x) * 4
      for (let c = 0; c < 3; c++) face[o + c] = Math.round(skin.data[hat + c] * a + skin.data[base + c] * (1 - a))
      face[o + 3] = 255
    }
  }
  const out = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const s = (Math.floor((y * 8) / size) * 8 + Math.floor((x * 8) / size)) * 4
      face.copy(out, (y * size + x) * 4, s, s + 4)
    }
  }
  return encodePng({ width: size, height: size, data: out })
}
