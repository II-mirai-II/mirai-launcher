import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { FLUIDITY_FILE, fluidityFile, LOADER_FILE, withLoadingWindow } from '@shared/fluidity'

/** Grava o upscaler e a resposta rápida na instância. O mod do grupo relê o arquivo sozinho, inclusive com o jogo aberto. */
export async function applyFluidity(instanceDir: string, response: boolean, scale: number): Promise<void> {
  const file = join(instanceDir, FLUIDITY_FILE)
  const text = fluidityFile(response, scale)
  try {
    if ((await readFile(file, 'utf8').catch(() => null)) === text) return
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, text, 'utf8')
  } catch {
    // Só a fluidez fica como estava: o jogo abre igual.
  }
}

/** Liga ou desliga a janela de carregamento do NeoForge conforme a placa. Devolve se o jogo vai abrir com ela. */
export async function applyLoadingWindow(instanceDir: string, nvidia: boolean): Promise<boolean> {
  const file = join(instanceDir, LOADER_FILE)
  try {
    const next = withLoadingWindow(await readFile(file, 'utf8'), nvidia)
    if (next !== null) await writeFile(file, next, 'utf8')
    return !nvidia
  } catch {
    return true // sem o arquivo, vale o padrão do NeoForge: com ela
  }
}
