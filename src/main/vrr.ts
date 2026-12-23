import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { readVrrProbe, VRR_UNKNOWN, type VrrStatus } from '@shared/display'
import { isHighRefresh, type DisplayInfo } from '@shared/graphics'
import { VRR_PROBE_SCRIPT } from './vrr-probe'

const run = promisify(execFile)

/** Separado para os testes trocarem a resposta do driver. Devolve o JSON do script. */
export const vrrProbe = {
  run: async (): Promise<string> => {
    const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', VRR_PROBE_SCRIPT], {
      windowsHide: true,
      timeout: 20_000,
      maxBuffer: 1024 * 1024
    })
    return stdout
  }
}

let last: { display: string; at: number; status: VrrStatus } | null = null
let inFlight: Promise<VrrStatus> | null = null

/**
 * G-Sync/FreeSync do monitor principal. Só pergunta ao driver em monitor rápido (nos outros o ajuste não depende
 * disso) e aceita uma resposta de até `maxAgeMs`, porque a pergunta leva cerca de 1 s.
 */
export async function readVrr(display: DisplayInfo | null, maxAgeMs = 0): Promise<VrrStatus> {
  if (process.platform !== 'win32' || !display || !isHighRefresh(display)) return VRR_UNKNOWN
  const id = `${display.width}x${display.height}@${display.refreshHz}`
  if (last?.display === id && Date.now() - last.at < maxAgeMs) return last.status
  inFlight ??= vrrProbe
    .run()
    .then(readVrrProbe)
    .catch((err: unknown) => {
      console.error('Não consegui ler o G-Sync/FreeSync:', err)
      return VRR_UNKNOWN
    })
    .then((status) => {
      last = { display: id, at: Date.now(), status }
      return status
    })
    .finally(() => {
      inFlight = null
    })
  return inFlight
}
