import { describe, expect, it } from 'vitest'
import { autoMemoryMb, manualMemoryMb, maxMemoryMb, memoryFailure } from '../src/shared/memory'

const GIB = 1024 ** 3

describe('RAM automática', () => {
  it.each([
    [3.9, 3072],
    [5.9, 3072],
    [7.4, 4096],
    [8, 4096],
    [11.8, 5120],
    [13.9, 5120], // 16 GB com 2 GB reservados para o vídeo integrado
    [15.9, 6144],
    [32, 6144]
  ])('%d GiB de RAM total -> %d MB para o jogo', (totalGib, expected) => {
    expect(autoMemoryMb(totalGib * GIB)).toBe(expected)
  })

  it('PC de 8 GB ou mais: sobra pelo menos 1,4 GB depois do jogo inteiro (uns 2 GB além do limite)', () => {
    for (const gib of [7.4, 7.9, 11.8, 15.9, 31.9]) expect(gib * 1024 - autoMemoryMb(gib * GIB) - 2048).toBeGreaterThan(1400)
  })
})

describe('RAM escolhida à mão', () => {
  it.each([
    [3.9, 3072],
    [7.9, 4608],
    [15.9, 13_312 - 512],
    [63.9, 16_384]
  ])('PC de %d GiB: no máximo %d MB', (totalGib, expected) => {
    expect(maxMemoryMb(totalGib * GIB)).toBe(expected)
  })

  it('o máximo nunca fica abaixo do automático', () => {
    for (let gib = 2; gib <= 64; gib += 0.5) expect(maxMemoryMb(gib * GIB)).toBeGreaterThanOrEqual(autoMemoryMb(gib * GIB))
  })

  it('valor antigo fora do limite entra no limite; dentro dele, fica como está', () => {
    expect(manualMemoryMb(16_384, 7.9 * GIB)).toBe(4608)
    expect(manualMemoryMb(1024, 15.9 * GIB)).toBe(3072)
    expect(manualMemoryMb(8192, 15.9 * GIB)).toBe(8192)
  })
})

describe('falta de memória na saída do jogo', () => {
  it.each([
    ['Caused by: java.lang.OutOfMemoryError: Java heap space', 'game'],
    ['java.lang.OutOfMemoryError: GC overhead limit exceeded', 'game'],
    ['# There is insufficient memory for the Java Runtime Environment to continue.', 'system'],
    ['Error: Could not reserve enough space for 6291456KB object heap', 'system'],
    ['# Native memory allocation (mmap) failed to map 429496729600 bytes. Error detail: G1 virtual space', 'system'],
    ['[10.158s][error][gc] Failed to commit memory (1455)', 'system'],
    ['[10.336s][error][gc] Failed to allocate initial Java heap (409600M)', 'system'],
    ['[Render thread/INFO]: Allocated memory: 3072 MB', null],
    ['java.lang.OutOfMemoryError: Direct buffer memory', null]
  ])('%s -> %s', (line, expected) => {
    expect(memoryFailure(line)).toBe(expected)
  })
})
