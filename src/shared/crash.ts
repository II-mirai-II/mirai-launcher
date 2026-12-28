import type { MemoryFailure } from './memory'

/**
 * O jogo fechou por causa de um erro: o que dá para saber só lendo a saída e os arquivos dele. Sem Electron e sem disco
 * (quem junta os arquivos e manda é o src/main/crash.ts).
 */

/** Por que o jogo fechou: memória (dele ou do PC), driver da placa de vídeo, um erro que ele anotou, ou não se sabe. */
export type CrashReason = MemoryFailure | 'driver' | 'report' | 'unknown'

export interface CrashInfo {
  reason: CrashReason
  /** Primeira linha do erro, como o jogo escreveu (null = ele não anotou nada). */
  detail: string | null
  /** O mod que aparece no erro. É um palpite: muitas vezes quem falha é outro. */
  suspect: string | null
  /** O launcher sabe para quem mandar (só o modpack do grupo). */
  canSend: boolean
}

/** O que vai anexado, para mostrar antes de mandar. */
export type CrashFileKind = 'summary' | 'report' | 'log' | 'graphics'
export interface CrashPackage {
  kinds: CrashFileKind[]
  bytes: number
}

/** `server`: o servidor recebeu e o bot entrega. `manual`: ele não respondeu, e o arquivo ficou copiado para colar no Discord. */
export interface CrashDelivery {
  via: 'server' | 'manual'
}

export const MAX_CRASH_MESSAGE = 500

/** Windows encerrando a sessão (logoff, desligar) e Ctrl+C numa janela de comando: ninguém errou. */
const NOT_A_CRASH = new Set([0x40010004, 0xc000013a])

export interface GameExit {
  /** Código de saída; null = o processo foi derrubado por um sinal. */
  code: number | null
  /** O próprio launcher mandou fechar. */
  stopped: boolean
  /** O jogador já tinha saído pelo menu. */
  quit: boolean
  /** O jogo gravou um relatório de erro nesta partida. */
  hasReport: boolean
}

/** Linha que o jogo escreve quando fecha por vontade do jogador. Quando ele cai, o processo acaba sem passar por ela. */
export const gameQuit = (line: string): boolean => /\[net\.minecraft\.client\.Minecraft\/\]: Stopping!/.test(line)

/**
 * Um código de saída diferente de zero é erro. Com zero, ou com o jogador já saindo pelo menu, só se o jogo anotou um (é o
 * caso da tela de erro do NeoForge): um tropeço do driver ao fechar não interessa a quem já parou de jogar.
 */
export function isCrash({ code, stopped, quit, hasReport }: GameExit): boolean {
  if (stopped || code === null || NOT_A_CRASH.has(code >>> 0)) return false
  return hasReport || (code !== 0 && !quit)
}

/** Bibliotecas dos drivers de vídeo da NVIDIA, da AMD e da Intel, como aparecem no relatório do Java. */
const DRIVER = /^#\s*C\s+\[(?:nvoglv|nvwgf|ati|amd|ig)\w*\.dll/im

/** Mods que aparecem em qualquer erro e não dizem nada. */
const NOISE = new Set(['minecraft', 'neoforge', 'fml_loader', 'java.base', 'mixinextras'])

/** Lê o relatório de erro do jogo (crash-reports) ou o do Java (hs_err_pid). */
export function readReport(text: string): Pick<CrashInfo, 'detail' | 'suspect'> & { driver: boolean } {
  const driver = DRIVER.test(text)
  if (/^# A fatal error has been detected by the Java Runtime Environment/m.test(text)) {
    const signal = /^#\s+(EXCEPTION_\w+|SIG\w+|Internal Error)/m.exec(text)?.[1]
    const frame = /^#\s*[CV]\s+\[([\w.-]+\.dll)/m.exec(text)?.[1]
    return { detail: [signal, frame && `(${frame})`].filter(Boolean).join(' ') || null, suspect: null, driver }
  }
  // Um mod que não carregou (falta outro, versão errada): o NeoForge explica por extenso.
  const failure = /^\s*Failure message: (.+)$/m.exec(text)?.[1]
  if (failure) {
    const mod = /^-- Mod loading issue for: (\S+) --$/m.exec(text)?.[1]
    return { detail: failure.trim().slice(0, 300), suspect: mod ? `${mod} ${/^\s*Mod version: (\S+)/m.exec(text)?.[1] ?? ''}`.trim() : null, driver }
  }
  // Depois de "Description:" vem uma linha em branco e a exceção. "Caused by" mais fundo costuma ser a causa de verdade.
  const causes = [...text.matchAll(/^Caused by: (.+)$/gm)].map((m) => m[1])
  const first = /^Description: .*\r?\n\r?\n(.+)$/m.exec(text)?.[1] ?? null
  const stack = text.split(/^A detailed walkthrough/m)[0]
  const mods = [...stack.matchAll(/TRANSFORMER\/([a-z0-9_.-]+)@([^/]*)\//g)].filter((m) => !NOISE.has(m[1]))
  return { detail: (causes.at(-1) ?? first)?.trim().slice(0, 300) ?? null, suspect: mods.length ? `${mods[0][1]} ${mods[0][2]}`.trim() : null, driver }
}

/** Sem relatório: a última linha de erro da saída do jogo. */
export function lastError(lines: string[]): string | null {
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = /(?:\/(?:FATAL|ERROR)\]|^(?:Error|Exception|Caused by|FATAL)\b)[:\s]*(.+)$/.exec(lines[i])
    if (m) return m[1].trim().slice(0, 300)
  }
  return null
}

/**
 * Tira do texto o que não pode sair do PC do jogador: a chave da sessão, o id do launcher e o nome do usuário do Windows
 * (que vai no caminho das pastas). `secrets` são os valores exatos deste PC; o resto é reconhecido pela forma.
 */
export function redact(text: string, secrets: { tokens: Array<string | null | undefined>; userName: string }): string {
  let out = text
  for (const token of secrets.tokens) if (token && token.length >= 6) out = out.split(token).join('<removido>')
  out = out
    .replace(/(SignedJWT: )\S+/g, '$1<removido>') // o Realms do jogo escreve a chave da sessão no log
    .replace(/(--(?:accessToken|clientId|xuid|session)[ =,]+)("[^"]*"|[^\s,\]]+)/gi, '$1<removido>')
    .replace(/((?:access_?token|password|senha)["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, '$1<removido>')
    .replace(/^((?:USERNAME|USERDOMAIN\w*|COMPUTERNAME|LOGONSERVER|HOSTNAME)=).*$/gim, '$1<removido>')
    .replace(/([\\/]Users[\\/])([^\\/\r\n"'<>|:*?]+)/gi, '$1<jogador>')
  // O nome pode aparecer solto. Curto demais ("pc", "eu") estragaria o texto todo.
  const name = secrets.userName.trim()
  if (name.length >= 4) out = out.replace(new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '<jogador>')
  return out
}

/** Guarda o começo e o fim de um texto grande: a abertura do jogo e o que aconteceu antes de ele fechar. */
export function clip(text: string, head: number, tail: number): string {
  if (text.length <= head + tail) return text
  return `${text.slice(0, head)}\n\n[... ${text.length - head - tail} caracteres cortados ...]\n\n${text.slice(-tail)}`
}

/** "2 h 05 min", "35 min", "40 s". */
export function duration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s} s`
  const min = Math.floor(s / 60)
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`
}
