/**
 * Horizontes: o mod opcional que desenha o terreno a quilômetros de distância (Distant Horizons). Aqui ficam a escolha
 * do jogador, a conta do custo e a sugestão para este PC. Tudo puro, como shaders.ts; quem baixa o mod e grava a
 * configuração é src/main/horizon.ts.
 *
 * O horizonte e a distância de renderização do jogo disputam o mesmo tempo da placa, então os dois saem juntos, num par.
 * Quais pares valem a pena, e em que ordem, vem do pack, com as medidas (horizontes.json). O tamanho da imagem
 * (upscaler, em fluidity.ts) entra na mesma escolha.
 */

import { lossHere, scaledMs, type UpscaleStep } from './fluidity'
import { GRAPHICS_PRESETS, type GraphicsPreset, type HardwareVerdict, type PcPower, type PresetPolicy } from './graphics'
import { cpuMsHere, DEFAULT_SHADER, exactFps, floorFps, gpuMsHere, nearGoal, roundFps, SHADER_CPU_MS } from './shaders'
import type { MeasuredTable, PackFluidity, PackHorizon, PackShader, SettingMap } from './types'

export const HORIZON_QUALITIES = ['minima', 'baixa', 'media', 'alta'] as const
export type HorizonQuality = (typeof HORIZON_QUALITIES)[number]

/** Um quilômetro de horizonte, em chunks. */
export const CHUNKS_PER_KM = 64
/** Até onde o horizonte pode ir, em chunks: de 1 a 6 km. */
export const HORIZON_DISTANCES = [1, 2, 3, 4, 5, 6].map((km) => km * CHUNKS_PER_KM)
/** Distâncias de renderização oferecidas com o horizonte: acima de 12 o servidor não manda. */
export const RENDER_DISTANCES = [6, 7, 8, 9, 10, 11, 12]
/** Onde o servidor para de movimentar o mundo (simulation-distance): abaixo disso, some criatura e máquina de verdade. */
export const ACTIVE_DISTANCE = 8

/** Até onde e com quanto detalhe. */
export interface HorizonView {
  distance: number
  quality: HorizonQuality
}

/** O par: o horizonte e a distância de renderização que combina com ele. */
export interface HorizonPair extends HorizonView {
  renderDistance: number
}

/** Um par do pack. `loss` = quanto ele perde em beleza para o primeiro, em níveis do shader; sem ele, um nível por passo. */
export interface HorizonStep extends HorizonPair {
  loss?: number
}

/** Escolha do jogador na página Horizontes. */
export interface HorizonConfig extends HorizonPair {
  enabled: boolean
  /** true = segue a sugestão para este PC; false = valem os números acima. */
  auto: boolean
}

export const DEFAULT_HORIZON: HorizonConfig = { enabled: false, auto: true, distance: 2 * CHUNKS_PER_KM, quality: 'media', renderDistance: ACTIVE_DISTANCE }

/** Aceita um pedaço da configuração (ou lixo): o que não vale fica como em `base`. */
export function normalizeHorizon(raw: unknown, base: HorizonConfig = DEFAULT_HORIZON): HorizonConfig {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>
  const oneOf = <T>(v: unknown, list: readonly T[], or: T): T => (list.includes(v as T) ? (v as T) : or)
  return {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : base.enabled,
    auto: typeof r.auto === 'boolean' ? r.auto : base.auto,
    distance: oneOf(r.distance, HORIZON_DISTANCES, base.distance),
    quality: oneOf(r.quality, HORIZON_QUALITIES, base.quality),
    renderDistance: oneOf(r.renderDistance, RENDER_DISTANCES, base.renderDistance)
  }
}

export const sameView = (a: HorizonView, b: HorizonView): boolean => a.distance === b.distance && a.quality === b.quality
export const kmOf = (chunks: number): number => Math.round((chunks / CHUNKS_PER_KM) * 10) / 10

// ---------------------------------------------------------------- custo

/** Valor numa tabela medida (chunks -> ms ou MB). Entre dois pontos medidos, a reta; fora da tabela, a ponta. */
export function interpolate(table: MeasuredTable, at: number): number {
  const points = Object.entries(table)
    .map(([x, y]) => [Number(x), y] as const)
    .sort(([a], [b]) => a - b)
  if (!points.length) return 0
  const after = points.findIndex(([x]) => x >= at)
  if (after <= 0) return points[after < 0 ? points.length - 1 : 0][1]
  const [[x0, y0], [x1, y1]] = [points[after - 1], points[after]]
  return y0 + ((y1 - y0) * (at - x0)) / (x1 - x0)
}

/** O que está ligado: o shader (null = nenhum), o nível dele e o tamanho da imagem, em % (sem ele, a inteira). */
export interface HorizonShader {
  shader: PackShader | null
  level: GraphicsPreset
  scale?: number
  fluidity?: PackFluidity | null
}

/** O que o horizonte acrescenta numa distância de renderização: a reta entre as duas medidas mais próximas. */
function horizonMs(byRenderDistance: Record<string, MeasuredTable>, renderDistance: number, distance: number): number {
  const here = Object.fromEntries(Object.entries(byRenderDistance).map(([rd, table]) => [rd, interpolate(table, distance)]))
  return interpolate(here, renderDistance)
}

/**
 * Tempo da placa de referência por quadro, em lugar pesado: o shader no nível, mais o que muda com a distância de
 * renderização, mais o horizonte (null = sem ele). null = shader sem medição.
 */
export function frameMs(h: PackHorizon, { shader, level, scale = 100, fluidity }: HorizonShader, renderDistance: number, view: HorizonView | null): number | null {
  const plain = shader === null || level === 'minimo'
  const cost = plain ? h.cost.plain : h.cost.shader
  const base = plain ? h.cost.plainMs : shader.levels[level].gpuMs
  if (base === undefined) return null
  const factor = plain ? 1 : (h.cost.factor[shader.id] ?? 1)
  const ms = base + interpolate(cost.renderDistance, renderDistance) + (view ? horizonMs(cost.horizon[view.quality], renderDistance, view.distance) * factor : 0)
  return scaledMs(ms, scale, plain ? null : shader.id, fluidity)
}

/**
 * O que muda no processador de referência, por quadro: o horizonte também decide o que desenhar de longe, e sem shader
 * o mundo é desenhado uma vez só.
 */
const extraCpuMs = (h: PackHorizon, { shader, level }: HorizonShader, view: HorizonView | null): number =>
  (view ? interpolate(h.cost.cpuMs[view.quality], view.distance) : 0) - (shader === null || level === 'minimo' ? SHADER_CPU_MS : 0)

/** FPS esperado neste PC, em lugar pesado (null = sem medição do shader ou sem nota da placa). */
export function exactHorizonFps(h: PackHorizon, pc: PcPower, on: HorizonShader, renderDistance: number, view: HorizonView | null): number | null {
  const ms = frameMs(h, on, renderDistance, view)
  return ms === null || pc.scores.gpu === null ? null : exactFps(ms, pc, extraCpuMs(h, on, view))
}
/** O mesmo, como aparece na tela. */
export function horizonFps(...args: Parameters<typeof exactHorizonFps>): number | null {
  const fps = exactHorizonFps(...args)
  return fps === null ? null : roundFps(fps)
}

// ---------------------------------------------------------------- sugestão

/** Por que o horizonte não é sugerido: a placa, o processador, a memória de vídeo ou a memória do PC. */
export type HorizonLimit = 'gpu' | 'cpu' | 'vram' | 'ram'

/** Num PC que já fica abaixo do piso sem o horizonte, ele só é o culpado se tirar mais que isto dos quadros. */
const TOLERABLE_LOSS = 1.1

export interface HorizonFit extends HorizonPair {
  /** Nível dos gráficos com o horizonte ligado: no automático, pode ser um abaixo do normal. */
  level: GraphicsPreset
  /** Tamanho da imagem com o horizonte ligado, em %. */
  scale: number
  /** Vazio = cabe no PC, acima da meta de FPS. Senão, o que falta (e o par é o mais leve). */
  limits: HorizonLimit[]
}

export interface HorizonContext {
  /** Shader em uso (null = o jogador joga sem shader). */
  shader: PackShader | null
  /** Nível de gráficos sem o horizonte. */
  level: GraphicsPreset
  /** O nível foi escolhido à mão: nunca muda sozinho. */
  fixedLevel: boolean
  /** Distância de renderização que o pack usa em cada nível, neste PC. */
  renderDistance: (level: GraphicsPreset) => number
  ramMb: number
  /** Medidas do upscaler (null = o pack não traz) e os tamanhos de imagem que a sugestão pode usar. */
  fluidity: PackFluidity | null
  steps: UpscaleStep[]
}

/** Pares de um nível, do mais bonito ao mais leve. A distância de renderização nunca passa da que o nível já usa. */
const pairsFor = (h: PackHorizon, renderDistance: number): HorizonStep[] => h.steps.map((s) => ({ ...s, renderDistance: Math.min(s.renderDistance, renderDistance) }))

/** O que falta para um par caber neste PC, com um tamanho de imagem. */
function limitsOf(h: PackHorizon, v: HardwareVerdict, ctx: HorizonContext, on: HorizonShader, pair: HorizonPair): HorizonLimit[] {
  const out: HorizonLimit[] = []
  const [withIt, without] = [exactHorizonFps(h, v, on, pair.renderDistance, pair), exactHorizonFps(h, v, on, ctx.renderDistance(on.level), null)]
  if (withIt === null || without === null) out.push('gpu')
  else if (withIt < floorFps(v) && withIt * TOLERABLE_LOSS < without) {
    out.push(cpuMsHere(v, extraCpuMs(h, on, pair)) > gpuMsHere(frameMs(h, on, pair.renderDistance, pair)!, v) ? 'cpu' : 'gpu')
  }
  const vram = v.gpu && !v.gpu.integrated ? v.gpu.gpu.vramMb : null
  if (vram !== null && vram < interpolate(h.cost.vramMb[pair.quality], pair.distance)) out.push('vram')
  if (ctx.ramMb < h.minRamMb) out.push('ram')
  return out
}

/**
 * O melhor par para este PC, com a mesma meta de toda sugestão (nearGoal): o mais bonito que entrega os quadros do
 * monitor ou chega perto, sem descer do piso. Quando nem o mais leve cabe, tenta um nível de gráficos abaixo, só se ele
 * estiver no automático. Se ainda não couber, devolve o mais leve, com o que falta em `limits`: a sugestão é deixar
 * desligado. A imagem menor (upscaler) entra na mesma ordem, pelo que cada
 * escolha perde em beleza.
 *
 * `own` = os números do jogador: só o nível automático se ajusta a eles.
 */
export function fitHorizon(h: PackHorizon, v: HardwareVerdict, ctx: HorizonContext, own?: HorizonPair): HorizonFit {
  const below = GRAPHICS_PRESETS[GRAPHICS_PRESETS.indexOf(ctx.level) + 1]
  // O mínimo é sem shader: ninguém perde o shader por causa do horizonte.
  const levels = ctx.fixedLevel || !below || below === 'minimo' ? [ctx.level] : [ctx.level, below]
  let last: HorizonFit | null = null
  for (const level of levels) {
    const on = (scale: number): HorizonShader => ({ shader: ctx.shader, level, scale, fluidity: ctx.fluidity })
    const pairs: HorizonStep[] = own ? [own] : pairsFor(h, ctx.renderDistance(level))
    const fits = pairs
      .flatMap((p, i) => ctx.steps.map((s) => ({ p, scale: s.scale, loss: (p.loss ?? i) + lossHere(s, v) })))
      .sort((a, b) => a.loss - b.loss)
      .map(({ p, scale }): HorizonFit => ({ distance: p.distance, quality: p.quality, renderDistance: p.renderDistance, level, scale, limits: limitsOf(h, v, ctx, on(scale), p) }))
    const good = fits.filter((f) => !f.limits.length)
    if (good.length) return nearGoal(good, (f) => exactHorizonFps(h, v, on(f.scale), f.renderDistance, f)!, v)
    last = fits[fits.length - 1]
  }
  return last!
}

// ---------------------------------------------------------------- configuração do mod

/**
 * Um quarto dos núcleos lógicos para montar o horizonte, no máximo 4. O padrão do mod é a metade, mas na primeira vez,
 * com o mapa chegando, isso tirava do jogo de 20 a 30% dos quadros e só adiantava o mapa em 20% (6 contra 3 num Ryzen 5
 * 3600, 28/12/2026). As outras chaves que aliviam a primeira vez vêm do pack (`config.always` do horizontes.json).
 */
export const horizonThreads = (threads: number): number => Math.min(4, Math.max(1, Math.floor(threads / 4)))

/** Todas as chaves que o launcher grava para um par. `shader` = o que está em uso (null = nenhum). */
export function horizonSettings(h: PackHorizon, pair: HorizonView, shader: string | null, threads: number): SettingMap {
  const { keys, always, qualities } = h.config
  return {
    ...always,
    ...qualities[pair.quality],
    [keys.distance]: pair.distance,
    [keys.overdraw]: h.overdraw[shader ?? 'nenhum'] ?? h.overdraw.outro,
    [keys.threads]: horizonThreads(threads)
  }
}

/**
 * O nível do shader com a neblina feita para a distância do horizonte. Só as opções da neblina mudam: ao desligar o
 * horizonte, o nível volta ao que era. O que o jogador mudou no jogo continua por cima (planShaders).
 */
export const withFog = (policy: PresetPolicy, h: PackHorizon, shader: string): PresetPolicy => ({
  ...policy,
  shaderOptions: { ...policy.shaderOptions, ...h.fog[shader] }
})

/** Shader do catálogo que está em uso: o escolhido no launcher ou o recomendado. */
export const shaderInUse = (catalog: PackShader[], id: string): PackShader | null => catalog.find((s) => s.id === id) ?? catalog.find((s) => s.id === DEFAULT_SHADER) ?? null
