import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { validateCapePng, validateSkinPng } from '../shared/png'

const HASH_REGEX = /^[a-f0-9]{64}$/

/** Armazena PNGs de skin endereçados pelo SHA-256 do conteúdo. */
export class TextureStore {
  constructor(private readonly dir: string) {}

  /** Valida e grava a skin (ou capa); devolve o hash usado na URL pública. */
  async save(png: Buffer, kind: 'skin' | 'cape' = 'skin'): Promise<string> {
    if (kind === 'cape') validateCapePng(png)
    else validateSkinPng(png)
    const hash = createHash('sha256').update(png).digest('hex')
    await mkdir(this.dir, { recursive: true })
    const file = join(this.dir, `${hash}.png`)
    const tmp = `${file}.tmp`
    await writeFile(tmp, png)
    await rename(tmp, file)
    return hash
  }

  async read(hash: string): Promise<Buffer | null> {
    if (!HASH_REGEX.test(hash)) return null
    try {
      return await readFile(join(this.dir, `${hash}.png`))
    } catch {
      return null
    }
  }
}
