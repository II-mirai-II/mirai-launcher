import { describe, expect, it } from 'vitest'
import { detectSkinModel } from '../src/main/skin-model'
import { encodePng } from '../src/session-server/head'
import { makePng } from './helpers'

/** Skin 64x64 opaca; `fill` pinta as áreas que só a clássica usa. */
function skin(fill: [number, number, number, number] | null): Buffer {
  const data = Buffer.alloc(64 * 64 * 4)
  for (let i = 0; i < 64 * 64; i++) data.set([120, 90, 200, 255], i * 4)
  if (fill) {
    for (const [ax, ay, w, h] of [[50, 16, 2, 4], [54, 20, 2, 12], [42, 48, 2, 4], [46, 52, 2, 12]]) {
      for (let y = ay; y < ay + h; y++) for (let x = ax; x < ax + w; x++) data.set(fill, (y * 64 + x) * 4)
    }
  }
  return encodePng({ width: 64, height: 64, data })
}

describe('detectSkinModel', () => {
  it('braços de 4 pixels (áreas preenchidas) -> clássico', () => {
    expect(detectSkinModel(skin(null))).toBe('classic')
  })

  it('áreas extras vazias -> slim', () => {
    expect(detectSkinModel(skin([0, 0, 0, 0]))).toBe('slim')
  })

  it('áreas extras só de preto ou só de branco (como alguns editores salvam) -> slim', () => {
    expect(detectSkinModel(skin([0, 0, 0, 255]))).toBe('slim')
    expect(detectSkinModel(skin([255, 255, 255, 255]))).toBe('slim')
  })

  it('skin antiga 64x32 é sempre clássica', () => {
    expect(detectSkinModel(makePng(64, 32))).toBe('classic')
  })

  it('PNG que não dá para ler -> null (mantém a escolha atual)', () => {
    expect(detectSkinModel(Buffer.from('não é png'))).toBeNull()
  })
})
