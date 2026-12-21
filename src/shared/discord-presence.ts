/**
 * Discord Rich Presence: o que aparece no perfil de quem usa o launcher ("Jogando Survival Plus").
 * Lógica pura (estado a partir do log do jogo e atividade a mostrar); a conexão com o Discord fica em
 * src/main/discord.ts.
 */

/** Onde o jogador está: no launcher, no menu do jogo, num servidor ou num mundo local. */
export type PresencePhase = 'launcher' | 'menu' | 'server' | 'local'

export interface PresenceState {
  phase: PresencePhase
  /** Servidor em que entrou (host), quando phase = 'server'. */
  host: string | null
  /** Quando o launcher abriu ou o jogo abriu (ms), para o "há X min" do Discord. */
  since: number
}

const CONNECTING = /ConnectScreen.*Connecting to ([^,\s]+)/
const LOCAL_START = /Starting integrated minecraft server/
const LEFT = /Client disconnected with reason|Stopping server|Disconnecting from server|Stopping!/

/** Próximo estado a partir de uma linha do log do jogo (o que não se reconhece não muda nada). */
export function phaseFromLog(state: PresenceState, line: string): PresenceState {
  if (state.phase === 'launcher') return state
  const connecting = CONNECTING.exec(line)
  if (connecting) return { ...state, phase: 'server', host: connecting[1] ?? null }
  if (LOCAL_START.test(line)) return { ...state, phase: 'local', host: null }
  if (LEFT.test(line)) return { ...state, phase: 'menu', host: null }
  return state
}

export interface PresenceTexts {
  launcher: string
  menu: string
  groupServer: string
  otherServer: string
  local: string
  pack: string
  image: string
  button: string
}

export interface PresenceButton {
  label: string
  url: string
}

/** Atividade no formato do comando SET_ACTIVITY do Discord. */
export interface DiscordActivity {
  type: 0
  details: string
  state?: string
  timestamps: { start: number }
  assets: { large_image: string; large_text: string }
  buttons: PresenceButton[]
  instance: false
}

export const PRESENCE_IMAGE = 'https://raw.githubusercontent.com/II-mirai-II/mirai-launcher/main/build/icon.png'
export const PRESENCE_DOWNLOAD = 'https://github.com/II-mirai-II/mirai-launcher/releases/latest'

/** O Discord recusa texto com menos de 2 ou mais de 128 caracteres (botão: 32). */
function fit(text: string, max: number): string {
  const s = text.trim()
  if (s.length > max) return `${s.slice(0, max - 1)}…`
  return s.length < 2 ? `${s}  `.slice(0, 2) : s
}

export function buildActivity(state: PresenceState, texts: PresenceTexts, groupServer: string | null): DiscordActivity {
  let details: string
  let extra: string | undefined
  switch (state.phase) {
    case 'launcher':
      details = texts.launcher
      break
    case 'menu':
      details = texts.menu
      extra = texts.pack
      break
    case 'local':
      details = texts.local
      extra = texts.pack
      break
    case 'server':
      details = groupServer && state.host?.toLowerCase() === groupServer.toLowerCase() ? texts.groupServer : texts.otherServer
      extra = texts.pack
      break
  }
  return {
    type: 0,
    details: fit(details, 128),
    ...(extra ? { state: fit(extra, 128) } : {}),
    timestamps: { start: state.since },
    assets: { large_image: PRESENCE_IMAGE, large_text: fit(texts.image, 128) },
    buttons: [{ label: fit(texts.button, 32), url: PRESENCE_DOWNLOAD }],
    instance: false
  }
}
