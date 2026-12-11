import { encodePng } from '../session-server/head'

/**
 * Capa padrão do launcher (64×32), desenhada aqui em código: fundo índigo em degradê, o 未 do ícone
 * em pixels, faixa no topo e franja na barra. No layout de capa do jogo a face de fora (a que aparece
 * de costas) fica em (1,1) com 10×16; a de dentro em (12,1); bordas e topo ao redor; o élitro usa a
 * região a partir de (22,0).
 */

type Rgb = [number, number, number]
const hex = (h: string): Rgb => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t)) as Rgb

const TOP = hex('#211a58')
const BOTTOM = hex('#110d2c')
const INSIDE = hex('#191443')
const EDGE = hex('#0d0a22')
const TEAL = hex('#7af0e3')
const PURPLE = hex('#8b7bff')
const TRIM = hex('#5a49d6')

/** 未 em 8×8, com o traço central de 2 pixels para ficar simétrico na face de 10 de largura. */
const KANJI = ['...##...', '.######.', '...##...', '########', '..####..', '.#.##.#.', '#..##..#', '...##...']

let cached: Buffer | null = null

export function miraiCapePng(): Buffer {
  if (cached) return cached
  const width = 64
  const height = 32
  const data = Buffer.alloc(width * height * 4)
  const set = (x: number, y: number, c: Rgb): void => {
    const i = (y * width + x) * 4
    data[i] = c[0]
    data[i + 1] = c[1]
    data[i + 2] = c[2]
    data[i + 3] = 255
  }
  const rect = (x: number, y: number, w: number, h: number, color: (dx: number, dy: number) => Rgb): void => {
    for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) set(x + dx, y + dy, color(dx, dy))
  }

  // Capa: topo/base, bordas, lado de dentro.
  rect(0, 0, 22, 17, () => EDGE)
  rect(12, 1, 10, 16, (_x, y) => mix(INSIDE, EDGE, y / 15))

  // Lado de fora: degradê, faixa no topo, 未 e franja.
  rect(1, 1, 10, 16, (_x, y) => mix(TOP, BOTTOM, y / 15))
  rect(1, 1, 10, 1, () => PURPLE)
  KANJI.forEach((row, y) =>
    [...row].forEach((c, x) => {
      if (c === '#') set(2 + x, 4 + y, mix(TEAL, PURPLE, y / 7))
    })
  )
  rect(1, 15, 10, 1, () => TRIM)
  for (let x = 0; x < 10; x += 2) set(1 + x, 16, TEAL)
  for (let x = 1; x < 10; x += 2) set(1 + x, 16, TRIM)

  // Élitro: mesma paleta, com uma linha verde-água na borda de ataque.
  rect(22, 0, 24, 22, (_x, y) => mix(TOP, BOTTOM, y / 21))
  rect(24, 2, 10, 1, () => PURPLE)
  rect(22, 2, 2, 20, () => mix(TEAL, PURPLE, 0.3))

  cached = encodePng({ width, height, data })
  return cached
}
