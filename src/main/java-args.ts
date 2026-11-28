import { execFile } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/**
 * O Windows limita a linha de comando a ~32 mil caracteres, e o classpath do NeoForge chega perto
 * disso (ou passa, em caminhos longos). Nesse caso os argumentos vão para um `@argfile` do Java.
 *
 * Detalhe verificado na prática: o java.exe lê o argfile na code page ANSI do Windows (cp1252 em
 * pt-BR), NÃO em UTF-8; já a linha de comando normal é UTF-16 e sempre segura. Por isso o argfile
 * só é usado quando necessário e codificado em cp1252.
 */

/** Margem abaixo do limite de 32767 do CreateProcess. */
export const MAX_COMMAND_LINE = 30_000

export class ArgfileEncodingError extends Error {}

/** Tamanho aproximado da linha de comando que o Node montaria (cada argumento entre aspas). */
export function commandLineLength(command: string, args: string[]): number {
  return [command, ...args].reduce((sum, a) => sum + a.length + 3, 0)
}

/** Formato do argfile do Java: um argumento por linha, entre aspas, com `\` e `"` escapados. */
export function toArgfileContent(args: string[]): string {
  const quoted = args.map((a) => `"${a.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r/g, '\\r').replace(/\n/g, '\\n')}"`)
  return `${quoted.join('\n')}\n`
}

/** Codifica em cp1252 apenas ASCII e U+00A0–U+00FF (idênticos ao latin1). Devolve null se algo não couber. */
export function encodeCp1252(text: string): Buffer | null {
  const bytes = Buffer.alloc(text.length)
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code > 0xff || (code >= 0x80 && code < 0xa0)) return null
    bytes[i] = code
  }
  return bytes
}

const isAscii = (text: string): boolean => /^[\x00-\x7f]*$/.test(text)

/** Code page ANSI do Windows (ex.: 1252), via registro. Null se não for possível ler. */
export function readAnsiCodePage(): Promise<number | null> {
  return new Promise((resolve) => {
    execFile('reg', ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Nls\\CodePage', '/v', 'ACP'], { windowsHide: true, timeout: 5000 }, (err, stdout) => {
      const match = /ACP\s+REG_SZ\s+(\d+)/.exec(stdout)
      resolve(err || !match ? null : Number(match[1]))
    })
  })
}

export interface PreparedArgs {
  args: string[]
  /** Arquivo temporário criado (a quem chamou cabe apagar quando o processo terminar). */
  argfile?: string
}

/**
 * Devolve os argumentos a passar ao java.exe: os originais se couberem, senão `@argfile`.
 * `readAcp` é injetável para teste.
 */
export async function prepareJavaArgs(
  command: string,
  args: string[],
  argfileDir: string,
  name: string,
  readAcp: () => Promise<number | null> = readAnsiCodePage
): Promise<PreparedArgs> {
  if (commandLineLength(command, args) <= MAX_COMMAND_LINE) return { args }

  const content = toArgfileContent(args)
  let bytes: Buffer
  if (isAscii(content)) {
    bytes = Buffer.from(content, 'ascii')
  } else {
    const acp = await readAcp()
    const encoded = acp === 1252 ? encodeCp1252(content) : null
    if (!encoded) {
      throw new ArgfileEncodingError(
        'A linha de comando do jogo é longa demais para o Windows e o caminho de instalação contém caracteres que o Java não consegue ler em um arquivo de argumentos. Mova a pasta de dados do launcher para um caminho sem acentos.'
      )
    }
    bytes = encoded
  }

  await mkdir(argfileDir, { recursive: true })
  const argfile = join(argfileDir, `${name}.args`)
  await writeFile(argfile, bytes)
  return { args: [`@${argfile}`], argfile }
}
