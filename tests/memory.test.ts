import { describe, expect, it } from 'vitest'
import { autoMemoryMb } from '../src/shared/memory'

const GIB = 1024 ** 3

describe('RAM automática', () => {
  it.each([
    [3.9, 3072],
    [5.9, 4096],
    [7.4, 5120],
    [8, 5120],
    [11.5, 6144],
    [16, 6144],
    [32, 6144]
  ])('%d GiB de RAM total -> %d MB para o jogo', (totalGib, expected) => {
    expect(autoMemoryMb(totalGib * GIB)).toBe(expected)
  })
})
