/* Gera o ícone do app e a logo do launcher: o kanji 未 (de 未来 = "mirai") em traço liso, com degradê.
 *   build/icon.png (512) e build/icon.ico (16 a 256): o kanji sobre a placa arredondada.
 *   src/renderer/assets/logo.png (256): só o kanji, sem placa (menu e boas-vindas).
 *   node scripts/make-icon.cjs            (grava no projeto)
 *   node scripts/make-icon.cjs --out DIR  (grava PNGs de prévia em DIR)
 * Sem dependências: rasteriza com supersampling e codifica PNG/ICO à mão.
 *
 * Medidas numa grade de 21 células: o traço tem WEIGHT células de largura. Até 64 px (barra de tarefas,
 * bandeja, atalhos), a largura vira um número inteiro de pixels e os traços retos caem na grade de pixels,
 * com pontas retas, para ficarem nítidos em vez de borrados. */
const { crc32, deflateSync } = require('node:zlib')
const { mkdirSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')

// ---------- desenho do kanji ----------

/** Traços do 未 no quadro [0,1] (polilinhas). */
const STROKES = [
  [[0.25, 0.3], [0.75, 0.3]], // horizontal de cima (curta)
  [[0.06, 0.5], [0.94, 0.5]], // horizontal de baixo (longa)
  [[0.5, 0.1], [0.5, 0.97]], // vertical
  [[0.5, 0.5], [0.4, 0.6], [0.28, 0.71], [0.15, 0.8], [0.03, 0.86]], // 丿, curvando para fora
  [[0.5, 0.5], [0.6, 0.6], [0.72, 0.71], [0.85, 0.8], [0.97, 0.86]] // ㇏
]

/** Largura do traço, em células da grade de 21. */
const WEIGHT = 2

/**
 * Geometria do kanji num quadro de `size` px, ocupando `fill` dele (com as pontas).
 * `snap`: largura inteira e traços retos alinhados aos pixels, com pontas retas (tamanhos pequenos).
 */
function glyph(size, fill, snap) {
  const span = (fill * size * 20) / (20 + WEIGHT) // do centro do primeiro traço ao do último
  const c = size / 2
  let w = (WEIGHT * span) / 20
  if (snap) w = Math.max(size >= 24 ? 2 : 1, Math.round(w))
  // Largura ímpar: o centro do traço fica no meio de um pixel; par: na divisa entre dois.
  const cc = snap && w % 2 === 1 ? c - 0.5 : c
  const at = (v) => {
    const d = (v - 0.5) * span
    return snap ? cc + Math.sign(d) * Math.round(Math.abs(d)) : c + d
  }
  const segments = []
  for (const s of STROKES) {
    for (let k = 0; k + 1 < s.length; k++) {
      const [ax, ay, bx, by] = [at(s[k][0]), at(s[k][1]), at(s[k + 1][0]), at(s[k + 1][1])]
      segments.push({ ax, ay, bx, by, square: snap && (ax === bx || ay === by) })
    }
  }
  return { half: w / 2, first: c - span / 2, span, segments }
}

/** Distância do ponto ao segmento AB. */
function segment(px, py, ax, ay, bx, by) {
  const dx = bx - ax
  const dy = by - ay
  const t = Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

/** O ponto cai no traço? Pontas redondas, ou retas nos traços retos alinhados aos pixels. */
function inGlyph(G, x, y) {
  const h = G.half
  for (const s of G.segments) {
    if (s.square) {
      if (x >= Math.min(s.ax, s.bx) - h && x <= Math.max(s.ax, s.bx) + h && y >= Math.min(s.ay, s.by) - h && y <= Math.max(s.ay, s.by) + h) return true
    } else if (segment(x, y, s.ax, s.ay, s.bx, s.by) <= h) return true
  }
  return false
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

/** Degradê do kanji: do ciano (alto) ao roxo (baixo), com um pouco da esquerda para a direita. */
const glyphColor = (G, x, y) => ramp(GLYPH, ((y - G.first) / G.span) * 0.85 + ((x - G.first) / G.span) * 0.15)

/** Distância com sinal a um retângulo arredondado centrado na origem (meia-largura h, raio r). */
function roundedBox(px, py, h, r) {
  const qx = Math.abs(px) - h + r
  const qy = Math.abs(py) - h + r
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r
}

// ---------- ícone e logo ----------

/** Ícone do app: o kanji sobre a placa. Grandes (128+) ganham a borda fina e a sombra do traço. */
function iconShader(size) {
  const big = size >= 128
  const G = glyph(size, 0.7, !big)
  const inset = big ? 0.047 * size : size >= 32 ? 1 : 0
  return (x, y) => {
    const tileD = roundedBox(x - size / 2, y - size / 2, size / 2 - inset, 0.22 * size)
    if (tileD > 0) return [0, 0, 0, 0]
    let color = mix(TILE_TOP, TILE_BOTTOM, y / size)
    const g = Math.hypot(x - size / 2, y - size * 0.52) / (size * 0.48) // brilho atrás do kanji
    if (g < 1) color = mix(color, GLOW, 0.4 * (1 - g) * (1 - g))
    if (inGlyph(G, x, y)) color = glyphColor(G, x, y)
    else if (big && inGlyph(G, x, y - 0.012 * size)) color = mix(color, SHADOW, 0.9)
    if (big && tileD > -size * 0.006) color = mix(color, TILE_EDGE, 0.9)
    return [...color, 255]
  }
}

/** Logo do launcher: só o kanji, em fundo transparente. */
function logoShader(size) {
  const G = glyph(size, 0.86, false)
  return (x, y) => (inGlyph(G, x, y) ? [...glyphColor(G, x, y), 255] : [0, 0, 0, 0])
}

function render(size, shade, ss) {
  const out = Buffer.alloc(size * size * 4)
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      for (let sj = 0; sj < ss; sj++) {
        for (let si = 0; si < ss; si++) {
          const c = shade(i + (si + 0.5) / ss, j + (sj + 0.5) / ss)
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

/** PNG do ícone (`kind` = 'icon') ou da logo ('logo'). */
function png(size, kind = 'icon') {
  const rgba = render(size, kind === 'logo' ? logoShader(size) : iconShader(size), size <= 64 ? 8 : 4)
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
  writeFileSync(join(dir, 'logo-256.png'), png(256, 'logo'))
  console.log(`Prévias gravadas em ${dir}.`)
} else {
  const root = join(__dirname, '..')
  mkdirSync(join(root, 'build'), { recursive: true })
  mkdirSync(join(root, 'src', 'renderer', 'assets'), { recursive: true })
  writeFileSync(join(root, 'build', 'icon.png'), png(512))
  writeFileSync(join(root, 'build', 'icon.ico'), ico([16, 24, 32, 48, 64, 128, 256]))
  writeFileSync(join(root, 'src', 'renderer', 'assets', 'logo.png'), png(256, 'logo'))
  console.log('Ícones gerados em build/ e src/renderer/assets/.')
}
