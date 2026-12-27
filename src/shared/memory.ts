const GIB = 1024 ** 3

/**
 * RAM máxima do jogo (MB) recomendada para a RAM total da máquina (bytes).
 *
 * Medido com o Survival Plus 2.3.0 em 27/12/2026 (12 chunks, Complementary, um mundo local junto):
 * - o que o jogo guarda de verdade depois de cada limpeza fica em 2,2 a 2,8 GB;
 * - com 4, 5 ou 6 GB, o G1 gasta o mesmo tempo limpando; com 3 GB, ele para 40% mais vezes, mas aguenta;
 * - fora deste limite, o processo usa mais uns 2 GB (Java, vídeo e mods). É a conta que manda em PC pequeno: 5 GB num PC
 *   de 8 GB podiam virar 7 GB de jogo, e o Windows passava a usar o disco como memória.
 *
 * os.totalmem() informa um pouco menos que o nominal (vídeo integrado etc.), então os limites têm folga:
 * PC de até 6 GB -> 3 GB, 8 GB -> 4 GB, 12 GB -> 5 GB, 16 GB ou mais -> 6 GB.
 */
export function autoMemoryMb(totalBytes: number): number {
  if (totalBytes < 7 * GIB) return 3072
  if (totalBytes < 11 * GIB) return 4096
  if (totalBytes < 15 * GIB) return 5120
  return 6144
}

/** O ajuste à mão anda de 512 em 512 MB. */
export const MEMORY_STEP_MB = 512
/** O menor limite medido. Abaixo dele não sobra folga sobre o que o modpack guarda. */
export const MEMORY_MIN_MB = 3072
const MEMORY_MAX_MB = 16384
/** O que o Windows e a parte do jogo que fica fora deste limite precisam ter. */
const MEMORY_KEEP_FREE_MB = 3072

/** O máximo que dá para escolher à mão neste PC: nunca menos que o automático. */
export function maxMemoryMb(totalBytes: number): number {
  const room = Math.floor((totalBytes / 1024 ** 2 - MEMORY_KEEP_FREE_MB) / MEMORY_STEP_MB) * MEMORY_STEP_MB
  return Math.max(autoMemoryMb(totalBytes), Math.min(MEMORY_MAX_MB, room))
}

/** A escolha à mão, dentro do que este PC e o modpack aguentam. */
export function manualMemoryMb(memoryMb: number, totalBytes: number): number {
  return Math.min(maxMemoryMb(totalBytes), Math.max(MEMORY_MIN_MB, memoryMb))
}

/** Memória que faltou: a do jogo (o limite acima) ou a do PC inteiro. */
export type MemoryFailure = 'game' | 'system'

/** Reconhece, na saída do jogo, a linha em que o Java diz que ficou sem memória. */
export function memoryFailure(line: string): MemoryFailure | null {
  // A explicação do Windows sai no idioma dele; estas partes são do Java. As duas últimas são do ZGC.
  if (/insufficient memory for the Java Runtime|Could not reserve enough space|Native memory allocation \(\w+\) failed|Failed to commit memory|Failed to allocate initial Java heap/.test(line)) return 'system'
  if (/java\.lang\.OutOfMemoryError: (Java heap space|GC overhead limit exceeded)/.test(line)) return 'game'
  return null
}
