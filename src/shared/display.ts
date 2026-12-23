/**
 * Ajuste do jogo ao monitor: limite de FPS e, com a taxa de atualização variável (G-Sync, FreeSync) ligada, o que
 * mais ela pede. Tudo aqui é puro, para testar; quem pergunta ao driver é src/main/vrr.ts e quem grava os arquivos é
 * src/main/display.ts.
 *
 *  - Abaixo de 120 Hz: o dobro dos Hz (60 -> 120). Passa disso só gasta placa de vídeo, e limitar nos próprios Hz
 *    atrasaria o comando, porque cada quadro esperaria mais para aparecer. Vale uma vez por cima do que o jogador
 *    tinha; depois, o que ele mudar fica.
 *  - 120 Hz ou mais com G-Sync ou FreeSync ligado: um pouco abaixo dos Hz (144 -> 140). Só dentro da faixa o monitor
 *    acompanha a placa; se o jogo bate no teto, os quadros formam fila e o atraso dobra (medido numa GTX 1660 em
 *    144 Hz: 20 ms sem limite, 9 a 10 ms com 140). A fila do Sodium fica em 1 quadro e o jogo abre em tela cheia quando
 *    a tecnologia só funciona assim. Vale por cima do que o jogador tinha cada vez que ela é ligada.
 *  - 120 Hz ou mais sem a tecnologia: sem teto na prática (o dobro dos Hz passa do máximo do jogo em 144 Hz). Sem ela,
 *    cada quadro a mais deixa a imagem mais recente, e limitar perto dos Hz faria a imagem engasgar. Não passa por
 *    cima de um limite que o jogador escolheu.
 */

import { FPS_UNLIMITED, isHighRefresh, type DisplayInfo } from './graphics'

/** on/off = ligado ou desligado num monitor que tem; none = não tem; unknown = não deu para saber (vídeo Intel, por exemplo). */
export type VrrState = 'on' | 'off' | 'none' | 'unknown'
export type VrrTech = 'gsync' | 'freesync'

export interface VrrStatus {
  state: VrrState
  tech: VrrTech | null
  /** Ligado, mas só para jogos em tela cheia. */
  fullscreenOnly: boolean
  /** Modelo do monitor no Windows ("AOC2402"), para lembrar o que já foi feito com ele. */
  monitorId: string
  /** Nome que o monitor informa ("24G2W1G4"); vazio = não informa. */
  monitorName: string
}

export const VRR_UNKNOWN: VrrStatus = { state: 'unknown', tech: null, fullscreenOnly: false, monitorId: '', monitorName: '' }

/** Resposta do script de src/main/vrr-probe.ts. Campo ausente = o driver não respondeu. */
interface VrrProbe {
  pci?: string
  monitor?: string
  edid?: string
  /** NV_GET_VRR_INFO: 1 ativo agora, 2 possível, 4 pedido, 8 indicador, 16 monitor em modo VRR. */
  nvVrr?: number
  /** NV_MONITOR_CAPS_GENERIC: 1 aceita VRR, 16 pronto para VRR agora. */
  nvCaps?: number
  /** Opção global do driver: 0 desligado, 1 só tela cheia, 2 tela cheia e janela. Ausente = padrão (1). */
  nvMode?: number
  /** ADLFreeSyncCap.iCaps: 1 placa e monitor aceitam, 4 o monitor aceita. */
  amdCaps?: number
  /** Estado do FreeSync: 0 = desligado. */
  amdState?: number
}

/** Nome do monitor no EDID (descritor 0xFC): até 13 letras, terminadas em quebra de linha. */
export function edidName(hex: string | undefined): string {
  const bytes = (hex ?? '').match(/../g)?.map((h) => parseInt(h, 16)) ?? []
  for (let at = 54; at <= 108 && at + 18 <= bytes.length; at += 18) {
    if (bytes[at] !== 0 || bytes[at + 1] !== 0 || bytes[at + 3] !== 0xfc) continue
    const text = String.fromCharCode(...bytes.slice(at + 5, at + 18))
    return text.split('\n')[0].replace(/[^\x20-\x7e]/g, '').trim()
  }
  return ''
}

export function readVrrProbe(json: string): VrrStatus {
  let p: VrrProbe
  try {
    const parsed: unknown = JSON.parse(json)
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return VRR_UNKNOWN
    p = parsed as VrrProbe
  } catch {
    return VRR_UNKNOWN
  }
  const base = { ...VRR_UNKNOWN, monitorId: String(p.monitor ?? ''), monitorName: edidName(p.edid) }
  const pci = (p.pci ?? '').toUpperCase()

  if (pci.includes('VEN_10DE')) {
    if (p.nvVrr === undefined && p.nvCaps === undefined) return base
    const flags = p.nvVrr ?? 0
    // Monitores "G-SYNC Compatible" às vezes não marcam nada no primeiro; a capacidade vem do segundo.
    const capable = (flags & (1 | 2 | 16)) !== 0 || ((p.nvCaps ?? 0) & (1 | 16)) !== 0
    const on = (flags & (1 | 16)) !== 0 && p.nvMode !== 0
    if (!capable) return { ...base, state: 'none' }
    return { ...base, state: on ? 'on' : 'off', tech: 'gsync', fullscreenOnly: on && p.nvMode !== 2 }
  }
  if (pci.includes('VEN_1002')) {
    if (p.amdCaps === undefined) return base
    if ((p.amdCaps & 1) === 0) return { ...base, state: 'none' }
    if (p.amdState === undefined) return base
    // O FreeSync vale para o jogo em tela cheia; em janela depende da versão do driver e da placa.
    return { ...base, state: p.amdState ? 'on' : 'off', tech: 'freesync', fullscreenOnly: p.amdState !== 0 }
  }
  return base
}

// ---------------------------------------------------------------- regra

export const MAX_FPS = 'options:maxFps'
export const FULLSCREEN = 'options:fullscreen'
export const FRAME_QUEUE = 'sodium:advanced.cpu_render_ahead_limit'
/** Valores de fábrica do pack, para saber se o jogador já mexeu. */
export const DISPLAY_BASELINE: Record<string, string> = { [MAX_FPS]: String(FPS_UNLIMITED), [FULLSCREEN]: 'false', [FRAME_QUEUE]: '3' }

/** O dobro dos Hz, em dezenas (o Minecraft só aceita dezenas) e até o "sem limite" do jogo. */
export const doubleRefresh = (hz: number): number => Math.min(FPS_UNLIMITED, Math.round((2 * hz) / 10) * 10)
/** A dezena logo abaixo dos Hz, com 3 de folga. 250 é o maior limite de verdade do jogo: 260 já é "sem limite". */
export const belowRefresh = (hz: number): number => Math.min(FPS_UNLIMITED - 10, Math.floor((hz - 3) / 10) * 10)

/** instância/.mirai-display.json */
export interface DisplayRecord {
  /** Último ajuste aplicado (situação do monitor + valores). */
  key: string
  /** Valores gravados: o que estiver diferente disso foi o jogador. */
  applied: Record<string, string>
  /** Situações que já passaram uma vez por cima da escolha do jogador. */
  forced: string[]
  /** "Restaurar recomendado": a próxima aplicação vale por cima de tudo. */
  force?: boolean
}

export interface DisplayPlan {
  target: Record<string, string>
  /** Passa por cima do que o jogador tem. */
  force: boolean
  /** Registro depois de aplicar (`applied` é completado por quem grava os arquivos). */
  next: Pick<DisplayRecord, 'key' | 'forced'>
}

/** Situação do monitor e o que ela pede. null = monitor desconhecido, nada a fazer. */
export function displayTarget(display: DisplayInfo | null, vrr: VrrStatus): { situation: string; target: Record<string, string> } | null {
  if (!display || display.refreshHz <= 0) return null
  const hz = display.refreshHz
  if (!isHighRefresh(display)) return { situation: 'comum', target: { [MAX_FPS]: String(doubleRefresh(hz)) } }
  if (vrr.state === 'on') {
    const target: Record<string, string> = { [MAX_FPS]: String(belowRefresh(hz)), [FRAME_QUEUE]: '1' }
    if (vrr.fullscreenOnly) target[FULLSCREEN] = 'true'
    return { situation: `vrr:${vrr.monitorId}`, target }
  }
  return { situation: 'livre', target: { [MAX_FPS]: String(doubleRefresh(hz)) } }
}

/** O que gravar agora. null = nada mudou desde a última vez. */
export function planDisplay(display: DisplayInfo | null, vrr: VrrStatus, record: DisplayRecord | null): DisplayPlan | null {
  const wanted = displayTarget(display, vrr)
  if (!wanted) return null
  const { situation, target } = wanted
  // O driver não respondeu desta vez: não desfaz o que foi ajustado quando respondeu.
  if (situation === 'livre' && vrr.state === 'unknown' && record?.key.startsWith('vrr:')) return null
  const key = `${situation} ${Object.entries(target).map(([k, v]) => `${k}=${v}`).join(' ')}`
  const done = record?.key === key && Object.keys(target).every((k) => k in record.applied)
  if (done && !record.force) return null

  const once = situation !== 'livre'
  const force = Boolean(record?.force) || (once && !record?.forced.includes(situation))
  // Monitor com a tecnologia desligada: se ela for ligada de novo, o ajuste volta a valer por cima.
  let forced = record?.forced ?? []
  if (vrr.state === 'off' || vrr.state === 'none') forced = forced.filter((s) => s !== `vrr:${vrr.monitorId}`)
  if (once && !forced.includes(situation)) forced = [...forced, situation]
  return { target, force, next: { key, forced } }
}

// ---------------------------------------------------------------- aviso no menu

/** Janela do menu sobre o G-Sync/FreeSync. Fica até o jogador fechar no X; depois não volta para o mesmo caso. */
export interface DisplayNotice {
  id: string
  kind: 'on' | 'off'
  tech: VrrTech
  monitor: string
  hz: number
  /** Limite de FPS que ficou no jogo (kind on) ou que vai ficar quando ligar (kind off). */
  fps: number
  /** O jogo passou a abrir em tela cheia. */
  fullscreen: boolean
}

export interface DisplayCheck {
  notice: DisplayNotice | null
  /** Limite de FPS que acabou de mudar num monitor comum, para avisar num recado curto. */
  fpsChanged: { hz: number; fps: number } | null
  /** Situação lida agora (null = monitor comum ou jogo aberto, não perguntou ao driver). */
  vrr: VrrState | null
}

export const noticeId = (kind: 'on' | 'off', monitorId: string): string => `${kind}:${monitorId}`

/** Aviso a mostrar. `fpsInGame` = limite que está no options.txt (null = o jogo ainda não foi instalado). */
export function displayNotice(display: DisplayInfo | null, vrr: VrrStatus, fpsInGame: string | null, seen: string[]): DisplayNotice | null {
  if (!display || !isHighRefresh(display) || !vrr.tech || (vrr.state !== 'on' && vrr.state !== 'off')) return null
  const id = noticeId(vrr.state, vrr.monitorId)
  const fps = belowRefresh(display.refreshHz)
  if (seen.includes(id)) return null
  // "Já ajustei" só vale se o ajuste está lá: sem o jogo instalado, ou com outro limite, o aviso espera.
  if (vrr.state === 'on' && fpsInGame !== String(fps)) return null
  return { id, kind: vrr.state, tech: vrr.tech, monitor: vrr.monitorName, hz: display.refreshHz, fps, fullscreen: vrr.state === 'on' && vrr.fullscreenOnly }
}

/** Avisos já fechados depois de uma leitura: com a tecnologia desligada, ligar de novo merece o aviso outra vez. */
export function seenAfterCheck(vrr: VrrStatus, seen: string[]): string[] {
  return vrr.state === 'off' ? seen.filter((id) => id !== noticeId('on', vrr.monitorId)) : seen
}
