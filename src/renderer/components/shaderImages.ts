import type { GraphicsPreset } from '@shared/graphics'

/**
 * Fotos dos shaders, todas da mesma vila, do mesmo ponto e nas mesmas três horas: assets/shaders/<shader>_<nível>_<cena>.avif.
 * "nenhum_<cena>" é o jogo sem shader (o nível mínimo). Tiradas no jogo, com o modpack, por
 * mirai-pack/.cache/ajudantes-teste/shaders.
 */
export const SCENES = ['dia', 'tarde', 'noite'] as const
export type Scene = (typeof SCENES)[number]

export const NO_SHADER = 'nenhum'

const FILES = import.meta.glob<string>('../assets/shaders/*.avif', { eager: true, query: '?url', import: 'default' })

/** Endereço da foto; null = shader que ainda não foi fotografado. */
export function shaderImage(id: string, level: GraphicsPreset, scene: Scene): string | null {
  const name = id === NO_SHADER || level === 'minimo' ? `${NO_SHADER}_${scene}` : `${id}_${level}_${scene}`
  return FILES[`../assets/shaders/${name}.avif`] ?? null
}
