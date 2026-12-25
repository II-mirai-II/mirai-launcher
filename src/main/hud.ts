import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { HUD_FILE, hudFile, type HudConfig } from '@shared/hud'

/** Grava a escolha do medidor de FPS na instância. O mod relê o arquivo sozinho, inclusive com o jogo aberto. */
export async function applyHud(instanceDir: string, hud: HudConfig): Promise<void> {
  const file = join(instanceDir, HUD_FILE)
  const text = hudFile(hud)
  try {
    if ((await readFile(file, 'utf8').catch(() => null)) === text) return
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, text, 'utf8')
  } catch {
    // Só o medidor fica como estava: o jogo abre igual.
  }
}
