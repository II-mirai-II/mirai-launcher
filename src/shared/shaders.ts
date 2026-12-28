/**
 * Escolha de shader do modpack: o catálogo (client.shaders) e o nível de cada shader para este PC.
 * Tudo puro, como graphics.ts; quem baixa e grava é src/main/shaders.ts e src/main/graphics.ts.
 *
 * O nível de cada shader sai do tempo medido por quadro (gpuMs), com uma meta só: entregar os quadros que o monitor
 * mostra, no visual mais bonito que consegue isso. Quando nenhum consegue, fica o mais bonito que chega perto. O
 * tamanho da imagem (upscaler, em fluidity.ts) entra na mesma escolha: um nível com a imagem a 77% ainda é mais bonito
 * que o nível de baixo com ela inteira.
 */

import { FULL_IMAGE, lossHere, type UpscaleStep } from './fluidity'
import { GRAPHICS_PRESETS, minPreset, PRESET_RANK, type GraphicsPreset, type HardwareVerdict, type MeasuredLevel, type PcPower } from './graphics'
import type { PackShader } from './types'

/** Níveis com shader (o mínimo é sem shader, qualquer que seja o escolhido). */
export type ShaderLevel = Exclude<GraphicsPreset, 'minimo'>
export const SHADER_LEVELS: ShaderLevel[] = ['ultra', 'alto', 'medio', 'baixo', 'muito-baixo']
/** Recomendação geral e valor inicial da configuração. */
export const DEFAULT_SHADER = 'complementary'

/** Placa da medição: GTX 1660, nota 112 em hardware-score.ts, em 1080p. */
export const REFERENCE_SCORE = 112

export const isShaderId = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9-]{1,40}$/.test(v)

/**
 * Os quadros que o monitor mostra. Abaixo de 120 Hz vai uma folga: sem G-Sync nem FreeSync, cada quadro atrasado vira um
 * engasgo na tela, e a conta é uma média.
 */
export const goalFps = (pc: PcPower): number => (pc.highRefresh ? pc.hz : pc.hz * 1.25)
/** O piso em lugar cheio: nada que deixe o jogo abaixo disto é sugerido. */
export const floorFps = (pc: PcPower): number => (pc.highRefresh ? 85 : 60)
/** Entre opções com quase os mesmos quadros, vale a mais bonita: até 10% a menos não se percebe. */
const CLOSE_ENOUGH = 0.9
/** Acima disso nem 45 FPS: o shader é pesado demais para o PC, mesmo no nível mais leve. */
export const HEAVY_MS = 22
/**
 * Tempo do processador por quadro num lugar pesado do pack, com shader, num Ryzen 5 3600 (nota 95 em hardware-score.ts):
 * de 5,4 a 5,9 ms na base do mirai, em sobrevivência, com a interface e as criaturas, ligado a um servidor e com a
 * imagem a 50% para a placa sobrar (28/12/2026). No modo espectador são 4 a 5: menos do que se joga de verdade. Meça
 * sempre sem VSync: com ele, o quadro espera o monitor, e o processador parece mais lento do que é.
 */
const CPU_MS = 5.6
/** Quanto disso é do shader: ele desenha o mundo de novo para as sombras. Sem shader, a mesma cena dá 326 FPS. */
export const SHADER_CPU_MS = 2.1
const REFERENCE_CPU = 95

export interface ShaderFit {
  /** Nível recomendado neste PC. Só o recomendado geral pode cair no mínimo (sem shader). */
  level: GraphicsPreset
  /** Nem o nível mais leve roda bem neste PC. */
  heavy: boolean
  /** false = sem medição: o nível é uma estimativa a partir da recomendação geral. */
  measured: boolean
  /** FPS estimado em lugar pesado, por nível, já com o upscaler. Vazio sem medição ou sem nota da placa. */
  fps: Partial<Record<ShaderLevel, number>>
  /** Tamanho da imagem em cada nível, em % (100 = inteira). */
  scale: Partial<Record<ShaderLevel, number>>
}

/** Notebook esquenta em sessões longas, e a placa baixa o ritmo. */
const LAPTOP_HEAT = 0.9

/** Tempo da placa deste PC para um peso medido na referência. */
export function gpuMsHere(gpuMs: number, pc: PcPower): number {
  return (gpuMs * REFERENCE_SCORE * pc.displayFactor) / (Math.max(1, pc.scores.gpu ?? 60) * (pc.laptop ? LAPTOP_HEAT : 1))
}

/** Tempo do processador deste PC por quadro, em lugar pesado. `extra` = o que mais se pede dele, medido na referência. */
export function cpuMsHere(pc: PcPower, extra = 0): number {
  return ((CPU_MS + extra) * REFERENCE_CPU) / Math.max(1, pc.scores.cpu)
}

/** Tempo do quadro inteiro. Quem é mais lento, a placa ou o processador, dita o ritmo; perto um do outro, os dois atrasam. */
export const wholeFrameMs = (gpuMs: number, cpuMs: number): number => (gpuMs ** 4 + cpuMs ** 4) ** 0.25

/** FPS esperado em lugar cheio, para um peso medido na placa de referência. */
export const exactFps = (gpuMs: number, pc: PcPower, cpuExtra = 0): number => 1000 / wholeFrameMs(gpuMsHere(gpuMs, pc), cpuMsHere(pc, cpuExtra))
/** O FPS que aparece na tela: de 5 em 5, porque é uma estimativa. */
export const roundFps = (fps: number): number => Math.max(5, Math.round(fps / 5) * 5)

/**
 * A escolha de toda sugestão do launcher. `options` vai da mais bonita à mais leve: fica a primeira que entrega os
 * quadros do monitor ou, se nenhuma entrega, a primeira que chega perto do máximo que este PC dá.
 */
export function nearGoal<T>(options: readonly T[], fpsOf: (option: T) => number, pc: PcPower): T {
  const reach = Math.max(...options.map((o) => Math.min(goalFps(pc), fpsOf(o))))
  return options.find((o) => fpsOf(o) >= reach * CLOSE_ENOUGH)!
}

/** O nível de um shader para o monitor, sem descer do piso. null = nem o mais leve chega ao piso. */
function levelForGoal(fpsOf: (level: ShaderLevel, scale: number) => number, pc: PcPower, steps: UpscaleStep[]): ShaderLevel | null {
  const views = SHADER_LEVELS.flatMap((level) => steps.map((s) => ({ level, scale: s.scale, beauty: PRESET_RANK[level] - lossHere(s, pc) }))).sort((a, b) => b.beauty - a.beauty)
  const good = views.filter((v) => fpsOf(v.level, v.scale) >= floorFps(pc))
  return good.length ? nearGoal(good, (v) => fpsOf(v.level, v.scale), pc).level : null
}

/** O tamanho da imagem num nível já decidido: a menor só entra quando a inteira não entrega os quadros e ela ajuda. */
export function scaleFor(steps: UpscaleStep[], fpsOf: (scale: number) => number | null, pc: PcPower): number {
  if (steps.length === 1 || steps.some((s) => fpsOf(s.scale) === null)) return steps[0].scale
  return nearGoal(steps, (s) => fpsOf(s.scale)!, pc).scale
}

/** FPS de um shader em cada nível e tamanho de imagem, neste PC. null = sem medição. */
export type ShaderFps = (shader: PackShader, level: ShaderLevel, pc: PcPower, scale: number) => number | null
/** A conta simples: só o peso do shader. A completa, com a distância de cada nível, é a de main/graphics.ts. */
const plainFps: ShaderFps = (shader, level, pc) => {
  const ms = shader.levels[level].gpuMs
  return ms === undefined ? null : exactFps(ms, pc)
}
const isMeasured = (shader: PackShader): boolean => SHADER_LEVELS.every((l) => shader.levels[l].gpuMs !== undefined)

/** Nível do shader recomendado pela medição (vai em classifyHardware). Só ele pode cair no mínimo, que é sem shader. */
export const recommendedLevel =
  (shader: PackShader | null, fps: ShaderFps = plainFps, steps: UpscaleStep[] = [FULL_IMAGE]): MeasuredLevel =>
  (pc) => {
    if (!shader || !isMeasured(shader)) return null
    const fpsOf = (l: ShaderLevel, scale: number): number => fps(shader, l, pc, scale) ?? 0
    const bestFps = (l: ShaderLevel): number => Math.max(...steps.map((s) => fpsOf(l, s.scale)))
    const level = levelForGoal(fpsOf, pc, steps) ?? (bestFps('muito-baixo') >= floorFps({ ...pc, highRefresh: false }) ? 'muito-baixo' : 'minimo')
    return { level, reaches: level !== 'minimo' && bestFps(level) >= goalFps(pc) * CLOSE_ENOUGH }
  }

const higher = (a: GraphicsPreset, b: GraphicsPreset): GraphicsPreset => (PRESET_RANK[a] >= PRESET_RANK[b] ? a : b)
const oneUp = (p: GraphicsPreset): GraphicsPreset => GRAPHICS_PRESETS[Math.max(0, GRAPHICS_PRESETS.indexOf(p) - 1)]
const oneDown = (p: GraphicsPreset): GraphicsPreset => GRAPHICS_PRESETS[Math.min(GRAPHICS_PRESETS.length - 1, GRAPHICS_PRESETS.indexOf(p) + 1)]

/** Nível de um shader para este PC e o FPS esperado em cada um. */
export function fitShader(shader: PackShader, v: HardwareVerdict, fpsOf: ShaderFps = plainFps, steps: UpscaleStep[] = [FULL_IMAGE]): ShaderFit {
  const measured = isMeasured(shader)
  const [fps, scale]: [ShaderFit['fps'], ShaderFit['scale']] = [{}, {}]
  if (measured && v.scores.gpu !== null) {
    for (const l of SHADER_LEVELS) {
      scale[l] = scaleFor(steps, (s) => fpsOf(shader, l, v, s), v)
      fps[l] = roundFps(fpsOf(shader, l, v, scale[l]!)!)
    }
  }

  // O da recomendação geral já saiu da análise do PC (recommendedLevel, em classifyHardware).
  if (shader.id === DEFAULT_SHADER) return { level: v.preset, heavy: false, measured, fps, scale }
  // Sem medição: um nível abaixo do geral, por segurança. Quem escolheu um shader não recebe o mínimo, que é sem shader.
  if (!measured) return { level: higher(oneDown(v.preset), 'muito-baixo'), heavy: v.preset === 'minimo', measured, fps, scale }

  let level: GraphicsPreset = levelForGoal((l, s) => fpsOf(shader, l, v, s)!, v, steps) ?? 'muito-baixo'
  // Mesmos tetos da recomendação geral: memória, e o shader no máximo um degrau acima do que o processador segura.
  if (v.memoryCap) level = minPreset(level, v.memoryCap)
  level = higher(minPreset(level, oneUp(v.cpuPreset)), 'muito-baixo')
  return { level, heavy: gpuMsHere(shader.levels['muito-baixo'].gpuMs!, v) > HEAVY_MS || v.memoryCap === 'minimo', measured, fps, scale }
}

/** www.exemplo.com e static.exemplo.com são o mesmo site. */
export const sameSite = (a: string, b: string): boolean => {
  const site = (url: string): string | null => {
    try {
      const { protocol, hostname } = new URL(url)
      return /^https?:$/.test(protocol) ? hostname.split('.').slice(-2).join('.') : null
    } catch {
      return null
    }
  }
  return site(a) !== null && site(a) === site(b)
}
