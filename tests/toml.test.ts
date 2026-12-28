import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readToml, setToml, tomlValue } from '../src/shared/toml'

// O arquivo que o Distant Horizons 3.5.0 gerou na primeira abertura, sem retoque.
const real = readFileSync(join(__dirname, 'fixtures', 'DistantHorizons-3.5.0.toml'), 'utf8')
const Q = 'client.advanced.graphics.quality'

describe('readToml', () => {
  it('lê a raiz, as tabelas e cada tipo de valor do arquivo do mod', () => {
    expect(readToml(real, '_version')).toBe('6')
    expect(readToml(real, `${Q}.lodChunkRenderDistanceRadius`)).toBe('256')
    expect(readToml(real, `${Q}.verticalQuality`)).toBe('"MEDIUM"')
    expect(readToml(real, 'client.advanced.graphics.culling.overdrawPrevention')).toBe('"-1.0"')
    expect(readToml(real, 'client.advanced.graphics.overrideVanillaGraphicsSettings')).toBe('true')
    expect(readToml(real, 'server.serverKey')).toBe('""')
  })

  it('não confunde chaves de mesmo nome em tabelas diferentes, nem o que está em comentário', () => {
    const text = 'a = 1\n[x]\n\t# a = 9\n\ta = 2\n[x.y]\n\ta = 3 # nota\n[z]\n\tb = "com # dentro"\n'
    expect(readToml(text, 'a')).toBe('1')
    expect(readToml(text, 'x.a')).toBe('2')
    expect(readToml(text, 'x.y.a')).toBe('3')
    expect(readToml(text, 'z.b')).toBe('"com # dentro"')
    expect(readToml(text, 'z.a')).toBeNull()
    expect(readToml(text, 'w.a')).toBeNull()
  })
})

describe('setToml', () => {
  it('troca só o valor: o resto do arquivo do mod fica idêntico, com as quebras de linha dele', () => {
    const next = setToml(real, `${Q}.lodChunkRenderDistanceRadius`, '128')
    const [a, b] = [real.split('\r\n'), next.split('\r\n')]
    expect(b).toHaveLength(a.length)
    expect(a.flatMap((line, i) => (line === b[i] ? [] : [b[i]]))).toEqual(['\t\t\t\tlodChunkRenderDistanceRadius = 128'])
    expect(readToml(next, `${Q}.lodChunkRenderDistanceRadius`)).toBe('128')
  })

  it('gravar o que já está lá não muda nada', () => {
    for (const path of ['_version', `${Q}.verticalQuality`, 'client.advanced.graphics.culling.overdrawPrevention', 'server.serverId']) {
      expect(setToml(real, path, readToml(real, path)!)).toBe(real)
    }
  })

  it('cria a chave que falta na tabela certa, e a tabela que falta no fim', () => {
    const text = '_version = 6\n\n[a]\n\tx = 1\n[a.b]\n\ty = 2\n'
    const key = setToml(text, 'a.novo', 'true')
    expect(readToml(key, 'a.novo')).toBe('true')
    expect(readToml(key, 'a.b.novo')).toBeNull()
    const table = setToml(key, 'c.d.z', '"TEXTO"')
    expect(readToml(table, 'c.d.z')).toBe('"TEXTO"')
    expect([readToml(table, 'a.x'), readToml(table, 'a.b.y'), readToml(table, '_version')]).toEqual(['1', '2', '6'])
    expect(setToml(table, 'c.d.z', '"TEXTO"')).toBe(table)
  })

  it('monta um arquivo do zero', () => {
    let text = setToml('', '_version', '6')
    text = setToml(text, `${Q}.lodChunkRenderDistanceRadius`, '128')
    text = setToml(text, `${Q}.verticalQuality`, tomlValue('LOW'))
    expect(text).toBe(`_version = 6\n\n[${Q}]\n\tverticalQuality = "LOW"\n\tlodChunkRenderDistanceRadius = 128\n`)
  })
})

it('tomlValue: texto com aspas, número e booleano sem', () => {
  expect([tomlValue('MEDIUM'), tomlValue('0.4'), tomlValue(128), tomlValue(false)]).toEqual(['"MEDIUM"', '"0.4"', '128', 'false'])
})
