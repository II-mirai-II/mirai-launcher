/* Gera o ícone original do app (bloco isométrico) em build/icon.png, build/icon.ico e src/renderer/assets/logo.png.
 *   node scripts/make-icon.cjs
 * Sem dependências: rasteriza com supersampling e codifica PNG/ICO à mão. */
const { crc32, deflateSync } = require('node:zlib')
const { mkdirSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]
const COLORS = { outline: hex('#08090c'), top: hex('#4fd1c5'), left: hex('#8b7bff'), right: hex('#5a49d6') }

/** Cor [r,g,b,a] (0..255) no ponto (x,y) normalizado em [0,1]. */
function shade(x, y) {
  // Sem fundo: só o cubo isométrico, ocupando quase todo o ícone, com contorno preto.
  const cx = x - 0.5
  const cy = y - 0.5
  const r = 0.44
  const outline = 0.028
  const w = r * Math.cos(Math.PI / 6)
  const px = cx
  const py = cy

  // Distância ao hexágono (lados a 0°, 60° e 120°): negativa dentro, positiva fora.
  const apothem = w
  let sdf = -Infinity
  for (const deg of [0, 60, 120]) {
    const n = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)]
    sdf = Math.max(sdf, Math.abs(px * n[0] + py * n[1]) - apothem)
  }
  if (sdf > outline) return [0, 0, 0, 0]
  let color = COLORS.outline
  if (sdf > 0) return [color[0], color[1], color[2], 255]
  const faces = [
    { o: [-w, -r / 2], a: [w, -r / 2], b: [w, r / 2], base: COLORS.top, shadeBy: 1 }, // topo: o=UL, a=T-UL, b=C-UL
    { o: [-w, -r / 2], a: [w, r / 2], b: [0, r], base: COLORS.left, shadeBy: 0.92 }, // esquerda
    { o: [0, 0], a: [w, -r / 2], b: [0, r], base: COLORS.right, shadeBy: 0.92 } // direita
  ]
  // topo: a = T - UL = (w, -r/2); b = C - UL = (w, r/2); esquerda: a = C-UL = (w, r/2), b = LL-UL = (0, r)
  for (const f of faces) {
    const det = f.a[0] * f.b[1] - f.a[1] * f.b[0]
    const dx = px - f.o[0]
    const dy = py - f.o[1]
    const u = (dx * f.b[1] - dy * f.b[0]) / det
    const v = (f.a[0] * dy - f.a[1] * dx) / det
    if (u < 0 || u > 1 || v < 0 || v > 1) continue
    // Grade de "pixels" do bloco: linhas finas escuras entre células 3x3.
    const gu = Math.abs(((u * 4) % 1) - 0.5)
    const gv = Math.abs(((v * 4) % 1) - 0.5)
    const line = gu > 0.47 || gv > 0.47
    // Leve gradiente para dar volume.
    const light = f.shadeBy * (0.9 + 0.1 * (1 - v))
    color = f.base.map((c) => Math.min(255, c * light * (line ? 0.78 : 1)))
    break
  }
  return [color[0], color[1], color[2], 255]
}

function render(size) {
  const ss = 3
  const out = Buffer.alloc(size * size * 4)
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      for (let sj = 0; sj < ss; sj++) {
        for (let si = 0; si < ss; si++) {
          const c = shade((i + (si + 0.5) / ss) / size, (j + (sj + 0.5) / ss) / size)
          r += c[0] * c[3]
          g += c[1] * c[3]
          b += c[2] * c[3]
          a += c[3]
        }
      }
      const o = (j * size + i) * 4
      out[o] = a ? r / a : 0
      out[o + 1] = a ? g / a : 0
      out[o + 2] = a ? b / a : 0
      out[o + 3] = a / (ss * ss)
    }
  }
  return out
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}

function png(size) {
  const rgba = render(size)
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  const stride = size * 4
  const raw = Buffer.alloc((stride + 1) * size)
  for (let y = 0; y < size; y++) rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride)
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
}

function ico(sizes) {
  const images = sizes.map((s) => ({ s, data: png(s) }))
  const header = Buffer.alloc(6)
  header.writeUInt16LE(1, 2) // tipo: ícone
  header.writeUInt16LE(images.length, 4)
  let offset = 6 + images.length * 16
  const entries = images.map(({ s, data }) => {
    const e = Buffer.alloc(16)
    e[0] = s === 256 ? 0 : s
    e[1] = s === 256 ? 0 : s
    e.writeUInt16LE(1, 4) // planos
    e.writeUInt16LE(32, 6) // bits por pixel
    e.writeUInt32LE(data.length, 8)
    e.writeUInt32LE(offset, 12)
    offset += data.length
    return e
  })
  return Buffer.concat([header, ...entries, ...images.map((i) => i.data)])
}

const root = join(__dirname, '..')
mkdirSync(join(root, 'build'), { recursive: true })
mkdirSync(join(root, 'src', 'renderer', 'assets'), { recursive: true })
writeFileSync(join(root, 'build', 'icon.png'), png(512))
writeFileSync(join(root, 'build', 'icon.ico'), ico([16, 24, 32, 48, 64, 128, 256]))
writeFileSync(join(root, 'src', 'renderer', 'assets', 'logo.png'), png(128))
console.log('Ícones gerados em build/ e src/renderer/assets/.')
