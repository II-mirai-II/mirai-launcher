import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { renameServer, renameServerInFile } from '../src/main/servers-dat'

// Monta um servers.dat como o Minecraft grava (NBT sem compressão).
function str(s: Buffer | string): Buffer {
  const b = typeof s === 'string' ? Buffer.from(s, 'utf8') : s
  const len = Buffer.alloc(2)
  len.writeUInt16BE(b.length)
  return Buffer.concat([len, b])
}

function field(type: number, name: string, payload: Buffer): Buffer {
  return Buffer.concat([Buffer.of(type), str(name), payload])
}

function server(fields: Buffer[]): Buffer {
  return Buffer.concat([...fields, Buffer.of(0)])
}

function serversDat(entries: Buffer[]): Buffer {
  const count = Buffer.alloc(4)
  count.writeInt32BE(entries.length)
  const list = Buffer.concat([Buffer.of(10), count, ...entries])
  return Buffer.concat([Buffer.of(10), str(''), field(9, 'servers', list), Buffer.of(0)])
}

// "Casa 🏠" em Modified UTF-8 (o emoji vira par de surrogates de 3 bytes cada): precisa sobreviver intacto.
const cesu = Buffer.concat([Buffer.from('Casa ', 'utf8'), Buffer.from([0xed, 0xa0, 0xbc, 0xed, 0xbf, 0xa0])])
const other = server([field(8, 'name', str(cesu)), field(8, 'ip', str('mc.exemplo.com')), field(8, 'icon', str('iVBORw0KGgo='))])

describe('servers.dat', () => {
  it('renomeia a entrada do servidor do grupo e preserva o resto byte a byte', () => {
    const before = serversDat([
      other,
      server([field(8, 'name', str('Mirai Mine')), field(8, 'ip', str('100.96.77.4')), field(1, 'acceptTextures', Buffer.of(1))])
    ])
    const after = renameServer(before, '100.96.77.4', 'The Mine Odyssey')
    const expected = serversDat([
      other,
      server([field(8, 'name', str('The Mine Odyssey')), field(8, 'ip', str('100.96.77.4')), field(1, 'acceptTextures', Buffer.of(1))])
    ])
    expect(after).toEqual(expected)
    expect(renameServer(expected, '100.96.77.4', 'The Mine Odyssey')).toBeNull()
  })

  it('aceita o endereço com a porta padrão e cria o campo name se faltar', () => {
    const before = serversDat([server([field(8, 'ip', str('100.96.77.4:25565'))])])
    const after = renameServer(before, '100.96.77.4', 'The Mine Odyssey')
    expect(after).toEqual(serversDat([server([field(8, 'name', str('The Mine Odyssey')), field(8, 'ip', str('100.96.77.4:25565'))])]))
  })

  it('não mexe quando o servidor não está na lista', () => {
    expect(renameServer(serversDat([other]), '100.96.77.4', 'The Mine Odyssey')).toBeNull()
    expect(renameServer(serversDat([]), '100.96.77.4', 'The Mine Odyssey')).toBeNull()
  })

  it('recusa conteúdo que não é NBT e deixa o arquivo como está', async () => {
    expect(() => renameServer(Buffer.from([0x1f, 0x8b, 0x08]), 'a', 'b')).toThrow()
    expect(() => renameServer(serversDat([other]).subarray(0, 20), 'a', 'b')).toThrow()

    const dir = await mkdtemp(join(tmpdir(), 'servers-dat-'))
    const file = join(dir, 'servers.dat')
    await writeFile(file, 'lixo')
    expect(await renameServerInFile(file, '100.96.77.4', 'X')).toBe(false)
    expect(await readFile(file, 'utf8')).toBe('lixo')
    expect(await renameServerInFile(join(dir, 'nao-existe.dat'), '100.96.77.4', 'X')).toBe(false)

    await writeFile(file, serversDat([server([field(8, 'name', str('Velho')), field(8, 'ip', str('100.96.77.4'))])]))
    expect(await renameServerInFile(file, '100.96.77.4', 'Novo')).toBe(true)
    expect(await readFile(file)).toEqual(serversDat([server([field(8, 'name', str('Novo')), field(8, 'ip', str('100.96.77.4'))])]))
  })
})
