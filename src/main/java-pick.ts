import type { JavaRuntimeInfo } from '@shared/types'
import { t } from './i18n'

/** Lê "openjdk version \"25.0.4.1\" ..." da saída (stderr) de `java -version`. */
export function parseJavaVersion(output: string): string | null {
  return /version "([^"]+)"/.exec(output)?.[1] ?? null
}

/** Major de uma string de versão do Java: "25.0.4" -> 25, "1.8.0_402" -> 8. */
export function majorOf(version: string): number {
  const parts = version.split(/[._+-]/)
  const first = Number(parts[0])
  return first === 1 ? Number(parts[1]) : first
}

export interface JavaChoice {
  runtime: JavaRuntimeInfo
  /** Preenchido quando o Java escolhido é mais novo que o exigido pela versão do jogo. */
  warning?: string
}

/** Escolhe o runtime exato; senão o menor major maior que o exigido (com aviso); senão null. */
export function pickJava(requiredMajor: number, runtimes: JavaRuntimeInfo[]): JavaChoice | null {
  const exact = runtimes.find((r) => r.major === requiredMajor)
  if (exact) return { runtime: exact }
  const higher = runtimes.filter((r) => r.major > requiredMajor).sort((a, b) => a.major - b.major)[0]
  if (higher) {
    return {
      runtime: higher,
      warning: t('java.newerOnly', { required: requiredMajor, installed: higher.major })
    }
  }
  return null
}
