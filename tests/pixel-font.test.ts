import { describe, expect, it } from 'vitest'
import { drawPixelText, hasGlyph, pixelFontIssues, pixelTextWidth } from '../src/renderer/components/pixelFont'

describe('fonte de pixel da etiqueta de nome', () => {
  it('todas as letras estão bem formadas', () => {
    expect(pixelFontIssues()).toEqual([])
  })

  it('cobre todos os caracteres que um nick aceita', () => {
    const allowed = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_'
    expect([...allowed].filter((ch) => !hasGlyph(ch))).toEqual([])
  })

  it('largura proporcional com 1 pixel entre letras', () => {
    expect(pixelTextWidth('')).toBe(0)
    expect(pixelTextWidth('A')).toBe(5)
    expect(pixelTextWidth('Ai')).toBe(5 + 1 + 1)
    expect(pixelTextWidth('il')).toBe(1 + 1 + 2)
  })

  it('desenha exatamente os pixels marcados, sem passar da largura calculada', () => {
    const pixels: [number, number][] = []
    drawPixelText({ fillStyle: '', fillRect: (x, y) => void pixels.push([x, y]) }, 'iT', 0, 0, '#fff')
    expect(pixels.filter(([x]) => x === 0)).toHaveLength(6) // "i": ponto + haste de 5
    expect(Math.max(...pixels.map(([x]) => x))).toBe(pixelTextWidth('iT') - 1)
  })
})
