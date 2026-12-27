import { describe, expect, it } from 'vitest'
import { gcArgs, jvmArgs } from '../src/shared/jvm'

const GIB = 1024 ** 3
const pc = { ramBytes: 15.9 * GIB, threads: 12, heapMb: 6144, javaMajor: 21, osRelease: '10.0.22631' }

describe('coletor de lixo do Java', () => {
  it('PC de 16 GB usa o ZGC, com teto macio de memória', () => {
    expect(gcArgs(pc)).toEqual(['-XX:+UseZGC', '-XX:+ZGenerational', '-XX:SoftMaxHeapSize=3712M', '-XX:ZUncommitDelay=20'])
  })

  it.each([
    [5120, 3712],
    [8192, 4864],
    [12_288, 7424]
  ])('limite de %d MB escolhido à mão: teto macio de %d MB', (heapMb, soft) => {
    expect(gcArgs({ ...pc, heapMb })).toContain(`-XX:SoftMaxHeapSize=${soft}M`)
  })

  it('Java 24 ou mais novo não recebe a opção que deixou de existir', () => {
    expect(gcArgs({ ...pc, javaMajor: 25 })).not.toContain('-XX:+ZGenerational')
  })

  it.each([
    ['pouca RAM', { ramBytes: 11.8 * GIB }],
    ['poucas threads', { threads: 4 }],
    ['pouca memória para o jogo', { heapMb: 4096 }],
    ['Java antigo', { javaMajor: 17 }],
    ['Windows antigo', { osRelease: '10.0.16299' }]
  ])('%s: continua no G1', (_, change) => {
    const args = gcArgs({ ...pc, ...change })
    expect(args).toContain('-XX:+UseG1GC')
    expect(args).not.toContain('-XX:+UseZGC')
  })
})

describe('limite de recompilação do Java', () => {
  it.each([
    ['ZGC', pc],
    ['G1', { ...pc, ramBytes: 8 * GIB }]
  ])('com o %s: vai junto, sem mudar o coletor', (_, machine) => {
    const args = jvmArgs(machine)
    expect(args.slice(0, -2)).toEqual(gcArgs(machine))
    expect(args.slice(-2)).toEqual(['-XX:PerMethodRecompilationCutoff=10000', '-XX:PerBytecodeRecompilationCutoff=10000'])
  })
})
