import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ArgfileEncodingError, commandLineLength, encodeCp1252, prepareJavaArgs, toArgfileContent } from '../src/main/java-args'
import { majorOf, parseJavaVersion, pickJava } from '../src/main/java-pick'

describe('argfile do Java', () => {
  it('escapa barras e aspas', () => {
    expect(toArgfileContent(['-cp', 'C:\\libs\\a.jar;C:\\libs\\b.jar', 'say "oi"'])).toBe('"-cp"\n"C:\\\\libs\\\\a.jar;C:\\\\libs\\\\b.jar"\n"say \\"oi\\""\n')
  })

  it('codifica cp1252 só para o que cabe', () => {
    expect(encodeCp1252('João')?.toString('hex')).toBe('4a6fe36f')
    expect(encodeCp1252('日本')).toBeNull()
    expect(encodeCp1252('€')).toBeNull() // fora do subconjunto latin1 suportado
  })

  it('usa a linha de comando normal quando cabe', async () => {
    const out = await prepareJavaArgs('java.exe', ['-Xmx2G', 'Main'], tmpdir(), 'x')
    expect(out).toEqual({ args: ['-Xmx2G', 'Main'] })
  })

  describe('quando passa do limite', () => {
    const longArgs = ['-cp', Array.from({ length: 1000 }, (_, i) => `C:\\libraries\\pasta\\biblioteca-${i}.jar`).join(';'), 'Main']

    it('detecta que é longo', () => {
      expect(commandLineLength('java.exe', longArgs)).toBeGreaterThan(30_000)
    })

    it('grava o argfile em ASCII sem consultar a code page', async () => {
      const dir = await mkdtemp(join(tmpdir(), 'mirai-args-'))
      try {
        const out = await prepareJavaArgs('java.exe', longArgs, dir, 'a', async () => {
          throw new Error('não deveria ler a ACP para conteúdo ASCII')
        })
        expect(out.args).toEqual([`@${join(dir, 'a.args')}`])
        expect((await readFile(out.argfile!, 'utf8')).startsWith('"-cp"\n')).toBe(true)
      } finally {
        await rm(dir, { recursive: true, force: true })
      }
    })

    it('com acentos: codifica em cp1252 se a ACP for 1252', async () => {
      const dir = await mkdtemp(join(tmpdir(), 'mirai-args-'))
      try {
        const args = [...longArgs, '-Dgame.dir=C:\\Users\\João\\jogo']
        const out = await prepareJavaArgs('java.exe', args, dir, 'b', async () => 1252)
        const bytes = await readFile(out.argfile!)
        expect(bytes.includes(Buffer.from('Jo\xe3o', 'latin1'))).toBe(true)
        expect(bytes.includes(Buffer.from('João', 'utf8'))).toBe(false)
      } finally {
        await rm(dir, { recursive: true, force: true })
      }
    })

    it('com acentos e ACP diferente: falha com mensagem clara', async () => {
      const dir = await mkdtemp(join(tmpdir(), 'mirai-args-'))
      try {
        await expect(prepareJavaArgs('java.exe', [...longArgs, '-Dx=João'], dir, 'c', async () => 1251)).rejects.toBeInstanceOf(ArgfileEncodingError)
        await expect(prepareJavaArgs('java.exe', [...longArgs, '-Dx=João'], dir, 'c', async () => null)).rejects.toBeInstanceOf(ArgfileEncodingError)
      } finally {
        await rm(dir, { recursive: true, force: true })
      }
    })
  })
})

describe('seleção de Java', () => {
  const rt = (major: number) => ({ major, path: `java-${major}`, version: `${major}.0.1` })

  it('lê a versão da saída do java -version', () => {
    expect(parseJavaVersion('openjdk version "25.0.4.1" 2026-07-21\nOpenJDK Runtime')).toBe('25.0.4.1')
    expect(parseJavaVersion('sem versão')).toBeNull()
  })

  it('extrai o major', () => {
    expect(majorOf('25.0.4.1')).toBe(25)
    expect(majorOf('1.8.0_402')).toBe(8)
    expect(majorOf('21')).toBe(21)
  })

  it('prefere o exato; senão o menor maior com aviso; senão null', () => {
    expect(pickJava(21, [rt(17), rt(21), rt(25)])?.runtime.major).toBe(21)
    expect(pickJava(21, [rt(17), rt(25)])).toMatchObject({ runtime: { major: 25 }, warning: expect.stringContaining('Java 21') })
    expect(pickJava(21, [rt(17)])).toBeNull()
    expect(pickJava(21, [])).toBeNull()
  })
})
