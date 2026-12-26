/**
 * Escolha de shader do modpack: o catálogo (client.shaders) e o nível de cada shader para este PC.
 * Tudo puro, como graphics.ts; quem baixa e grava é src/main/shaders.ts e src/main/graphics.ts.
 *
 * O Complementary é a recomendação geral e segue a escala de graphics.ts, afinada para o FPS do monitor. Os outros
 * pesam mais: o nível de cada um sai do tempo medido por quadro (gpuMs), com a meta de ficar acima de 60 FPS nos
 * lugares pesados, ou de 85 em monitor de 120 Hz ou mais.
 */

import { GRAPHICS_PRESETS, minPreset, PRESET_RANK, type GraphicsPreset, type HardwareVerdict } from './graphics'
import type { PackShader } from './types'

/** Níveis com shader (o mínimo é sem shader, qualquer que seja o escolhido). */
export type ShaderLevel = Exclude<GraphicsPreset, 'minimo'>
export const SHADER_LEVELS: ShaderLevel[] = ['ultra', 'alto', 'medio', 'baixo', 'muito-baixo']
/** Recomendação geral e valor inicial da configuração. */
export const DEFAULT_SHADER = 'complementary'

/** Placa da medição: GTX 1660, nota 112 em hardware-score.ts, em 1080p. */
export const REFERENCE_SCORE = 112

export const isShaderId = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9-]{1,40}$/.test(v)

/** Meta dos shaders além do recomendado: tempo da placa por quadro, em lugar pesado, que ainda dá uns 65 FPS. */
export const TARGET_MS = 15.5
/** A mesma meta em monitor de 120 Hz ou mais: uns 85 FPS. */
export const TARGET_MS_HIGH_REFRESH = 11
/** Acima disso nem 45 FPS: o shader é pesado demais para o PC, mesmo no nível mais leve. */
export const HEAVY_MS = 22
/** Tempo do processador por quadro num lugar pesado do pack, medido num Ryzen 5 3600 (nota 95 em hardware-score.ts). */
const CPU_MS = 8
const REFERENCE_CPU = 95

export interface ShaderFit {
  /** Nível recomendado neste PC. Só o recomendado geral pode cair no mínimo (sem shader). */
  level: GraphicsPreset
  /** Nem o nível mais leve roda bem neste PC. */
  heavy: boolean
  /** false = sem medição: o nível é uma estimativa a partir da recomendação geral. */
  measured: boolean
  /** FPS estimado em lugar pesado, por nível. Vazio sem medição ou sem nota da placa. */
  fps: Partial<Record<ShaderLevel, number>>
}

/** Tempo da placa deste PC para um peso medido na referência. */
function gpuMsHere(gpuMs: number, v: HardwareVerdict): number {
  return (gpuMs * REFERENCE_SCORE * v.displayFactor) / Math.max(1, v.scores.gpu ?? 60)
}

/** Quem é mais lento, a placa ou o processador, dita o FPS; perto um do outro, os dois atrasam. Arredonda de 5 em 5. */
function estimateFps(gpuMs: number, v: HardwareVerdict): number {
  const cpuMs = (CPU_MS * REFERENCE_CPU) / Math.max(1, v.scores.cpu)
  const frame = (gpuMs ** 4 + cpuMs ** 4) ** 0.25
  return Math.max(5, Math.round(1000 / frame / 5) * 5)
}

const higher = (a: GraphicsPreset, b: GraphicsPreset): GraphicsPreset => (PRESET_RANK[a] >= PRESET_RANK[b] ? a : b)
const oneUp = (p: GraphicsPreset): GraphicsPreset => GRAPHICS_PRESETS[Math.max(0, GRAPHICS_PRESETS.indexOf(p) - 1)]
const oneDown = (p: GraphicsPreset): GraphicsPreset => GRAPHICS_PRESETS[Math.min(GRAPHICS_PRESETS.length - 1, GRAPHICS_PRESETS.indexOf(p) + 1)]

/** Nível de um shader para este PC e o FPS esperado em cada um. */
export function fitShader(shader: PackShader, v: HardwareVerdict): ShaderFit {
  const measured = SHADER_LEVELS.every((l) => shader.levels[l].gpuMs !== undefined)
  const ms = (l: ShaderLevel): number => gpuMsHere(shader.levels[l].gpuMs ?? 0, v)
  const fps: ShaderFit['fps'] = {}
  if (measured && v.scores.gpu !== null) for (const l of SHADER_LEVELS) fps[l] = estimateFps(ms(l), v)

  // A recomendação geral tem escala própria, afinada para o monitor (graphics.ts).
  if (shader.id === DEFAULT_SHADER) return { level: v.preset, heavy: false, measured, fps }
  // Sem medição: um nível abaixo do geral, por segurança. Quem escolheu um shader não recebe o mínimo, que é sem shader.
  if (!measured) return { level: higher(oneDown(v.preset), 'muito-baixo'), heavy: v.preset === 'minimo', measured, fps }

  let level: GraphicsPreset = SHADER_LEVELS.find((l) => ms(l) <= (v.highRefresh ? TARGET_MS_HIGH_REFRESH : TARGET_MS)) ?? 'muito-baixo'
  // Mesmos tetos da recomendação geral: memória, e o shader no máximo um degrau acima do que o processador segura.
  if (v.memoryCap) level = minPreset(level, v.memoryCap)
  level = higher(minPreset(level, oneUp(v.cpuPreset)), 'muito-baixo')
  return { level, heavy: ms('muito-baixo') > HEAVY_MS || v.memoryCap === 'minimo', measured, fps }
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
