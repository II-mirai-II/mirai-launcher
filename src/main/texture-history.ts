import { createHash } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { HistoryItem, TextureKind } from '@shared/types'

/**
 * Últimas skins e capas aplicadas, para voltar a qualquer uma com um clique.
 * <pasta>/{skins,capas}/<sha1>.png + index.json (mais recente primeiro, sem repetir o mesmo PNG).
 */
export const HISTORY_LIMIT = 12

interface Entry {
  id: string
  title?: string
  page?: string
  addedAt: number
}

export interface HistoryMeta {
  title?: string
  page?: string
}

export class TextureHistory {
  constructor(private readonly root: () => string) {}

  private dir(kind: TextureKind): string {
    return join(this.root(), kind === 'skin' ? 'skins' : 'capas')
  }

  private async readIndex(kind: TextureKind): Promise<Entry[] | null> {
    try {
      const list = JSON.parse(await readFile(join(this.dir(kind), 'index.json'), 'utf8')) as unknown
      return Array.isArray(list) ? (list as Entry[]).filter((e) => typeof e?.id === 'string' && /^[0-9a-f]{40}$/.test(e.id)) : []
    } catch {
      return null
    }
  }

  private async writeIndex(kind: TextureKind, list: Entry[]): Promise<void> {
    await mkdir(this.dir(kind), { recursive: true })
    await writeFile(join(this.dir(kind), 'index.json'), JSON.stringify(list, null, 2))
  }

  /** O histórico ainda não existe (primeira abertura com ele): quem chama pode semear com a textura atual. */
  async isNew(kind: TextureKind): Promise<boolean> {
    return (await this.readIndex(kind)) === null
  }

  /** Coloca o PNG no topo (ou o move para lá, se já estava). Corta o que passar do limite. */
  async add(kind: TextureKind, png: Buffer, meta: HistoryMeta = {}, now = Date.now()): Promise<void> {
    const id = createHash('sha1').update(png).digest('hex')
    const list = (await this.readIndex(kind)) ?? []
    const old = list.find((e) => e.id === id)
    const entry: Entry = { id, title: meta.title ?? old?.title, page: meta.page ?? old?.page, addedAt: now }
    const next = [entry, ...list.filter((e) => e.id !== id)]
    await mkdir(this.dir(kind), { recursive: true })
    if (!old) await writeFile(join(this.dir(kind), `${id}.png`), png)
    for (const gone of next.slice(HISTORY_LIMIT)) await rm(join(this.dir(kind), `${gone.id}.png`), { force: true })
    await this.writeIndex(kind, next.slice(0, HISTORY_LIMIT))
  }

  async list(kind: TextureKind): Promise<HistoryItem[]> {
    const out: HistoryItem[] = []
    for (const e of (await this.readIndex(kind)) ?? []) {
      const png = await this.read(kind, e.id)
      if (png) out.push({ id: e.id, kind, dataUrl: `data:image/png;base64,${png.toString('base64')}`, title: e.title, page: e.page, addedAt: e.addedAt })
    }
    return out
  }

  async get(kind: TextureKind, id: string): Promise<{ png: Buffer; meta: HistoryMeta } | null> {
    const e = ((await this.readIndex(kind)) ?? []).find((x) => x.id === id)
    const png = e ? await this.read(kind, id) : null
    return e && png ? { png, meta: { title: e.title, page: e.page } } : null
  }

  async remove(kind: TextureKind, id: string): Promise<void> {
    const list = (await this.readIndex(kind)) ?? []
    await rm(join(this.dir(kind), `${id}.png`), { force: true })
    await this.writeIndex(
      kind,
      list.filter((e) => e.id !== id)
    )
  }

  private async read(kind: TextureKind, id: string): Promise<Buffer | null> {
    if (!/^[0-9a-f]{40}$/.test(id)) return null
    try {
      return await readFile(join(this.dir(kind), `${id}.png`))
    } catch {
      return null
    }
  }
}
