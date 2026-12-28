/**
 * Fluidez: os dois recursos do mod do grupo (parte Fluidez do Survival Plus) que entram na mesma conta dos gráficos.
 *  - Upscaler: o mundo é desenhado numa imagem menor e ampliado com o FSR 1 da AMD, que funciona em qualquer placa.
 *  - Resposta rápida: o jogo lê o mouse o mais tarde que dá, sem formar fila de quadros. Quase não custa FPS.
 * O launcher decide e grava config/survivalplus-fluidez.json; o mod relê o arquivo sozinho, com o jogo aberto.
 */

import { readToml, setToml } from './toml'
import type { PackFluidity } from './types'

/** Dentro da instância. */
export const FLUIDITY_FILE = 'config/survivalplus-fluidez.json'

/** Tamanho da imagem do mundo, em % da tela, e quanto ela perde em beleza, contado em níveis do shader. */
export interface UpscaleStep {
  scale: number
  loss: number
}
export const FULL_IMAGE: UpscaleStep = { scale: 100, loss: 0 }
/** O que o mod aceita. */
export const MIN_SCALE = 50

/** Config do NeoForge, dentro da instância. */
export const LOADER_FILE = 'config/fml.toml'

/**
 * A janela de carregamento do NeoForge deixa o jogo mais lento em placa NVIDIA: com ela, só a primeira imagem grande ganha o
 * atalho da placa que descarta o que está escondido. Ligou o upscaler, apertou F11 ou mudou a janela, e o mundo sai uns 20%
 * mais devagar (medido na GTX 1660). Em AMD e Intel não há medição, então ela fica. Sem ela, o mod do grupo abre a janela do
 * jogo do mesmo jeito. Devolve o arquivo novo, ou null se ele já está certo.
 */
export function withLoadingWindow(text: string, nvidia: boolean): string | null {
  const wanted = nvidia ? 'false' : 'true'
  return readToml(text, 'earlyWindowControl') === wanted ? null : setToml(text, 'earlyWindowControl', wanted)
}

/** Linha do log que o jogo escreve assim que a janela dele existe. */
export const gameWindowOpened = (line: string): boolean => /\bOpenGL Vendor: /.test(line)

export interface FluidityConfig {
  response: boolean
  /** "auto" = sai da sugestão de gráficos; número = o tamanho escolhido pelo jogador, em %. */
  upscale: 'auto' | number
}

export const DEFAULT_FLUIDITY: FluidityConfig = { response: true, upscale: 'auto' }

/** Aceita um pedaço da configuração (ou lixo): o que não vale fica como em `base`. */
export function normalizeFluidity(raw: unknown, base: FluidityConfig = DEFAULT_FLUIDITY): FluidityConfig {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>
  const valid = r.upscale === 'auto' || (typeof r.upscale === 'number' && Number.isInteger(r.upscale) && r.upscale >= MIN_SCALE && r.upscale <= 100)
  return { response: typeof r.response === 'boolean' ? r.response : base.response, upscale: valid ? (r.upscale as FluidityConfig['upscale']) : base.upscale }
}

/** Conteúdo do arquivo, no formato do mod. */
export const fluidityFile = (response: boolean, scale: number): string => `${JSON.stringify({ resposta: response, escala: scale }, null, 2)}\n`

/** Tamanhos que a sugestão pode usar, do inteiro ao menor. À mão, só o escolhido; pack sem a parte Fluidez, só o inteiro. */
export function upscaleSteps(pack: PackFluidity | null | undefined, { upscale }: FluidityConfig = DEFAULT_FLUIDITY): UpscaleStep[] {
  if (!pack) return [FULL_IMAGE]
  const all = [FULL_IMAGE, ...pack.steps]
  return upscale === 'auto' ? all : [all.find((s) => s.scale === upscale) ?? FULL_IMAGE]
}

/** Quanto uma imagem menor perde neste monitor: em 1440p e 4K há pixels de sobra, e a diferença aparece menos. */
export const lossHere = ({ loss }: UpscaleStep, pc: { displayFactor: number }): number => loss / Math.max(1, pc.displayFactor)

/** Tempo da placa com a imagem menor. Sombras e terreno não dependem dos pixels: cada shader economiza uma parte. `shader` null = nenhum. */
export function scaledMs(ms: number, scale: number, shader: string | null, pack: PackFluidity | null | undefined): number {
  if (!pack || scale >= 100) return ms
  const share = pack.pixels[shader ?? 'nenhum'] ?? pack.pixels.outro
  return ms * (1 - share * (1 - (scale / 100) ** 2)) + pack.passMs
}
