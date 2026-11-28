const GIB = 1024 ** 3

/**
 * RAM máxima do jogo (MB) recomendada para a RAM total da máquina (bytes).
 * os.totalmem() reporta um pouco menos que o nominal (vídeo integrado etc.), então os limites têm folga:
 * PC de 4 GB -> 3 GB (deixa ~1 GB para o Windows), 6 GB -> 4 GB, 8 GB -> 5 GB, 12 GB ou mais -> 6 GB.
 */
export function autoMemoryMb(totalBytes: number): number {
  if (totalBytes < 5 * GIB) return 3072
  if (totalBytes < 7 * GIB) return 4096
  if (totalBytes < 11 * GIB) return 5120
  return 6144
}
