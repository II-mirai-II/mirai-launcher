/**
 * Medidor de FPS na tela do jogo. Quem desenha é o mod do grupo (parte Medidor do Survival Plus); o launcher só grava a
 * escolha em config/survivalplus-medidor.json, que o mod relê sozinho, inclusive com o jogo aberto.
 */

export const HUD_POSITIONS = ['cima-esquerda', 'cima-centro', 'cima-direita', 'baixo-esquerda', 'baixo-direita'] as const
export type HudPosition = (typeof HUD_POSITIONS)[number]

export const HUD_ITEMS = ['fps', 'uso_cpu', 'temp_cpu', 'uso_gpu', 'temp_gpu'] as const
export type HudItem = (typeof HUD_ITEMS)[number]

export interface HudConfig {
  enabled: boolean
  position: HudPosition
  show: Record<HudItem, boolean>
}

/** Dentro da instância. */
export const HUD_FILE = 'config/survivalplus-medidor.json'

/**
 * Desligado até o jogador ligar. Ao ligar, mostra o que todo PC informa (só a temperatura da CPU depende de outro
 * programa), no canto de cima à direita: o da esquerda é do minimapa.
 */
export const DEFAULT_HUD: HudConfig = {
  enabled: false,
  position: 'cima-direita',
  show: { fps: true, uso_cpu: true, temp_cpu: false, uso_gpu: true, temp_gpu: true }
}

/** Aceita um pedaço da configuração (ou lixo): o que não vale fica como em `base`. */
export function normalizeHud(raw: unknown, base: HudConfig = DEFAULT_HUD): HudConfig {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>
  const show = (typeof r.show === 'object' && r.show !== null ? r.show : {}) as Record<string, unknown>
  return {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : base.enabled,
    position: HUD_POSITIONS.includes(r.position as HudPosition) ? (r.position as HudPosition) : base.position,
    show: Object.fromEntries(HUD_ITEMS.map((k) => [k, typeof show[k] === 'boolean' ? show[k] : base.show[k]])) as Record<HudItem, boolean>
  }
}

/** Conteúdo do arquivo, no formato do mod. */
export function hudFile(hud: HudConfig): string {
  return `${JSON.stringify({ ligado: hud.enabled, posicao: hud.position, mostrar: hud.show }, null, 2)}\n`
}
