import type { SkinModel } from '@shared/types'
import { decodePng } from '../session-server/head'

/**
 * Áreas do PNG que só uma skin clássica (braços de 4 pixels) usa. Numa skin slim (braços de 3)
 * elas sobram: as 2 últimas colunas da face de trás de cada braço e o pedaço correspondente no topo/base.
 * [x, y, largura, altura] em pixels de uma skin 64x64.
 */
const CLASSIC_ONLY_AREAS: [number, number, number, number][] = [
  [50, 16, 2, 4], // braço direito: topo/base
  [54, 20, 2, 12], // braço direito: costas
  [42, 48, 2, 4], // braço esquerdo: topo/base
  [46, 52, 2, 12] // braço esquerdo: costas
]

/**
 * Deduz o modelo pela skin. Slim quando todas essas áreas estão vazias (transparentes) ou preenchidas
 * só de preto ou só de branco, que é como os editores costumam deixá-las. Skins antigas 64x32 são
 * sempre clássicas. Devolve null se o PNG não puder ser lido (aí quem chama mantém a escolha atual).
 */
export function detectSkinModel(png: Buffer): SkinModel | null {
  let image: ReturnType<typeof decodePng>
  try {
    image = decodePng(png)
  } catch {
    return null
  }
  if (image.width !== 64) return null
  if (image.height === 32) return 'classic'
  if (image.height !== 64) return null

  const pixels: [number, number, number, number][] = []
  for (const [ax, ay, w, h] of CLASSIC_ONLY_AREAS) {
    for (let y = ay; y < ay + h; y++) {
      for (let x = ax; x < ax + w; x++) {
        const i = (y * 64 + x) * 4
        pixels.push([image.data[i], image.data[i + 1], image.data[i + 2], image.data[i + 3]])
      }
    }
  }
  const empty = pixels.every(([, , , a]) => a === 0)
  const black = pixels.every(([r, g, b, a]) => a === 255 && r === 0 && g === 0 && b === 0)
  const white = pixels.every(([r, g, b, a]) => a === 255 && r === 255 && g === 255 && b === 255)
  return empty || black || white ? 'slim' : 'classic'
}
