import { describe, expect, it } from 'vitest'
import { miraiCapePng } from '../src/main/mirai-cape'
import { validateCapePng } from '../src/shared/png'
import { decodePng } from '../src/session-server/head'

describe('capa do Mirai', () => {
  it('é um PNG de capa válido (64×32)', () => {
    const png = miraiCapePng()
    expect(() => validateCapePng(png)).not.toThrow()
    const img = decodePng(png)
    expect([img.width, img.height]).toEqual([64, 32])
  })

  it('pinta a face de fora da capa e o élitro, opacos', () => {
    const img = decodePng(miraiCapePng())
    const alpha = (x: number, y: number): number => img.data[(y * img.width + x) * 4 + 3]
    for (let y = 1; y <= 16; y++) for (let x = 1; x <= 10; x++) expect(alpha(x, y)).toBe(255)
    expect(alpha(30, 10)).toBe(255) // élitro
    expect(alpha(60, 30)).toBe(0) // fora das regiões usadas
  })

  it('tem o kanji em destaque na face de fora', () => {
    const img = decodePng(miraiCapePng())
    const brightness = (x: number, y: number): number => {
      const i = (y * img.width + x) * 4
      return img.data[i] + img.data[i + 1] + img.data[i + 2]
    }
    // Centro do traço horizontal longo (linha 4 do kanji) contra o fundo ao lado do topo do kanji.
    expect(brightness(5, 7)).toBeGreaterThan(brightness(2, 4) + 200)
  })
})
