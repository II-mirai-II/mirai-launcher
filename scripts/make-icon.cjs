/* Gera o ícone do app (o kanji 未, de 未来 = "mirai", montado em blocos) em build/icon.png,
 * build/icon.ico e src/renderer/assets/logo.png.
 *   node scripts/make-icon.cjs            (grava no projeto)
 *   node scripts/make-icon.cjs --out DIR  (grava PNGs de prévia em DIR)
 * Sem dependências: rasteriza com supersampling e codifica PNG/ICO à mão.
 *
 * Tamanhos grandes usam o kanji numa grade fina (21×21) com blocos arredondados, sombra e brilho.
 * Tamanhos pequenos usam grades menores alinhadas ao pixel, para o traço ficar nítido na barra de tarefas. */
const { crc32, deflateSync } = require('node:zlib')
const { mkdirSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')

// ---------- desenho do kanji ----------

/** Traços do 未 no quadro [0,1]: polilinhas rasterizadas como pixel art. */
const STROKES = [
  [[0.25, 0.3], [0.75, 0.3]], // horizontal de cima (curta)
  [[0.06, 0.5], [0.94, 0.5]], // horizontal de baixo (longa)
  [[0.5, 0.1], [0.5, 0.97]], // vertical
  [[0.5, 0.5], [0.4, 0.6], [0.28, 0.71], [0.15, 0.8], [0.03, 0.86]], // 丿, curvando para fora
  [[0.5, 0.5], [0.6, 0.6], [0.72, 0.71], [0.85, 0.8], [0.97, 0.86]] // ㇏
]

function bresenham(grid, x0, y0, x1, y1) {
  const dx = Math.abs(x1 - x0)
  const dy = -Math.abs(y1 - y0)
  const sx = x0 < x1 ? 1 : -1
  const sy = y0 < y1 ? 1 : -1
  let err = dx + dy
  for (;;) {
    grid[y0][x0] = true
    if (x0 === x1 && y0 === y1) return
    const e2 = 2 * err
    if (e2 >= dy) {
      err += dy
      x0 += sx
    }
    if (e2 <= dx) {
      err += dx
      y0 += sy
    }
  }
}

function kanjiGrid(n) {
  const grid = Array.from({ length: n }, () => Array(n).fill(false))
  const at = (v) => Math.min(n - 1, Math.max(0, Math.round(v * (n - 1))))
  for (const s of STROKES) for (let k = 0; k + 1 < s.length; k++) bresenham(grid, at(s[k][0]), at(s[k][1]), at(s[k + 1][0]), at(s[k + 1][1]))
  for (const row of grid) for (let i = 0; i < n; i++) row[i] = row[i] || row[n - 1 - i] // simetria exata
  return grid
}

// ---------- cores ----------

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t)
const ramp = (stops, t) => {
  t = Math.min(1, Math.max(0, t))
  const k = Math.min(stops.length - 2, Math.floor(t * (stops.length - 1)))
  return mix(stops[k], stops[k + 1], t * (stops.length - 1) - k)
}
const GLYPH = [hex('#86fff0'), hex('#7cc8ff'), hex('#8b7bff'), hex('#6c58f0')]
const TILE_TOP = hex('#232a4d')
const TILE_BOTTOM = hex('#0b0c17')
const TILE_EDGE = hex('#323a5c')
const GLOW = hex('#8b7bff')
const SHADOW = hex('#1d1650')
const WHITE = [255, 255, 255]

/** Distância com sinal a um retângulo arredondado centrado na origem (meia-largura h, raio r). */
function roundedBox(px, py, h, r) {
  const qx = Math.abs(px) - h + r
  const qy = Math.abs(py) - h + r
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r
}

/** Parâmetros por tamanho: grade fina e detalhada nos grandes, alinhada ao pixel nos pequenos. */
function layout(size) {
  const fancy = size >= 128
  // Pequenos: grade e tamanho de bloco inteiros, ocupando ~2/3 da placa como nos grandes.
  const [n, cell] = fancy ? [21, (0.72 * size) / 21] : size >= 64 ? [21, 2] : size >= 48 ? [11, 3] : size >= 32 ? [11, 2] : size >= 24 ? [9, 2] : [11, 1]
  const origin = fancy ? (size - n * cell) / 2 : Math.floor((size - n * cell) / 2)
  const inset = fancy ? 0.047 * size : size >= 32 ? 1 : 0
  return { fancy, n, cell, origin, inset, radius: 0.22 * size, grid: kanjiGrid(n) }
}

/** Cor [r,g,b,a] no ponto (x,y) em pixels. */
function shade(L, size, x, y) {
  // Placa arredondada.
  const half = size / 2 - L.inset
  const tileD = roundedBox(x - size / 2, y - size / 2, half, L.radius)
  if (tileD > 0) return [0, 0, 0, 0]
  let color = mix(TILE_TOP, TILE_BOTTOM, y / size)

  // Brilho atrás do kanji.
  const g = Math.hypot(x - size / 2, y - size * 0.52) / (size * 0.48)
  if (g < 1) color = mix(color, GLOW, 0.4 * (1 - g) * (1 - g))

  const cellAt = (cx, cy) => {
    const i = Math.floor((cx - L.origin) / L.cell)
    const j = Math.floor((cy - L.origin) / L.cell)
    return i >= 0 && j >= 0 && i < L.n && j < L.n && L.grid[j][i] ? [i, j] : null
  }
  const glyphColor = (i, j) => ramp(GLYPH, (j + 0.5) / L.n * 0.85 + (i + 0.5) / L.n * 0.15)

  if (L.fancy) {
    const gap = L.cell * 0.09
    const r = L.cell * 0.24
    const inBlock = (cx, cy) => {
      const c = cellAt(cx, cy)
      if (!c) return null
      const lx = cx - (L.origin + (c[0] + 0.5) * L.cell)
      const ly = cy - (L.origin + (c[1] + 0.5) * L.cell)
      return roundedBox(lx, ly, L.cell / 2 - gap / 2, r) <= 0 ? { c, ly } : null
    }
    // Sombra (o bloco "levantado"), depois o bloco com um realce no topo.
    if (!inBlock(x, y) && inBlock(x, y - L.cell * 0.3)) color = mix(color, SHADOW, 0.9)
    const hit = inBlock(x, y)
    if (hit) {
      color = glyphColor(hit.c[0], hit.c[1])
      const top = (hit.ly + L.cell / 2) / L.cell // 0 no topo do bloco, 1 na base
      if (top < 0.22) color = mix(color, WHITE, 0.32)
      else color = mix(color, [0, 0, 0], 0.1 * Math.max(0, top - 0.5))
    }
    // Borda clara e fina da placa.
    if (tileD > -size * 0.006) color = mix(color, TILE_EDGE, 0.9)
  } else {
    const c = cellAt(x, y)
    if (c) color = glyphColor(c[0], c[1])
  }
  return [...color, 255]
}

function render(size) {
  const L = layout(size)
  const ss = L.fancy ? 4 : 3
  const out = Buffer.alloc(size * size * 4)
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      for (let sj = 0; sj < ss; sj++) {
        for (let si = 0; si < ss; si++) {
          const c = shade(L, size, i + (si + 0.5) / ss, j + (sj + 0.5) / ss)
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

// ---------- PNG / ICO ----------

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

const outFlag = process.argv.indexOf('--out')
if (outFlag > 0) {
  const dir = process.argv[outFlag + 1]
  mkdirSync(dir, { recursive: true })
  for (const s of [16, 24, 32, 48, 64, 128, 256, 512]) writeFileSync(join(dir, `icon-${s}.png`), png(s))
  console.log(`Prévias gravadas em ${dir}.`)
} else {
  const root = join(__dirname, '..')
  mkdirSync(join(root, 'build'), { recursive: true })
  mkdirSync(join(root, 'src', 'renderer', 'assets'), { recursive: true })
  writeFileSync(join(root, 'build', 'icon.png'), png(512))
  writeFileSync(join(root, 'build', 'icon.ico'), ico([16, 24, 32, 48, 64, 128, 256]))
  writeFileSync(join(root, 'src', 'renderer', 'assets', 'logo.png'), png(256))
  console.log('Ícones gerados em build/ e src/renderer/assets/.')
}
