import type { HorizonQuality } from '@shared/horizon'
import type { Scene } from './shaderImages'

/**
 * Fotos da página Horizontes, todas do mesmo ponto e com o shader recomendado: assets/horizons/<qualidade>_<cena>.avif e
 * "sem_<cena>" para o jogo sem o horizonte. Tiradas no jogo, com o modpack, por
 * mirai-pack/.cache/ajudantes-teste/horizonte.
 */
const FILES = import.meta.glob<string>('../assets/horizons/*.avif', { eager: true, query: '?url', import: 'default' })

/** Endereço da foto (null = ainda não há). `quality` null = sem o horizonte. */
export const horizonImage = (quality: HorizonQuality | null, scene: Scene): string | null => FILES[`../assets/horizons/${quality ?? 'sem'}_${scene}.avif`] ?? null
