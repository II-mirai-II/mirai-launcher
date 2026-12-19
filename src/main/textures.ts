import { randomUUID } from 'node:crypto'
import { app } from 'electron'
import { InvalidSkinError, MAX_SKIN_BYTES } from '@shared/png'
import type { GalleryPage, GalleryQuery, HistoryItem, SkinInfo, TextureKind, TexturePreview } from '@shared/types'
import { USER_AGENT } from './download'
import { currentTexturePng, pickTexturePng, saveTexture, textureHistory, validateTexture } from './skin'
import { detectSkinModel } from './skin-model'
import { isChallenge, isValidId, itemPageUrl, listUrl, parseListing, SKINMC, textureUrl } from './skinmc'
import { t } from './i18n'

/**
 * Galeria do SkinMC, prévia antes de aplicar e histórico. Toda origem (galeria, arquivo do PC, arrastar,
 * histórico) vira uma prévia pendente; só "Usar" (texture:apply) grava a skin/capa de verdade.
 */

const ua = (): string => `${USER_AGENT}/${app.getVersion()} (+https://github.com/II-mirai-II/mirai-launcher)`

/* ---------------------------------------------------------------- prévias pendentes */

interface Pending {
  kind: TextureKind
  png: Buffer
  title?: string
  page?: string
  at: number
}

export const PENDING_LIMIT = 20
export const PENDING_TTL_MS = 10 * 60 * 1000

export class PendingPreviews {
  private readonly map = new Map<string, Pending>()

  add(p: Omit<Pending, 'at'>, now = Date.now()): string {
    this.sweep(now)
    while (this.map.size >= PENDING_LIMIT) this.map.delete(this.map.keys().next().value!)
    const token = randomUUID()
    this.map.set(token, { ...p, at: now })
    return token
  }

  take(token: string, now = Date.now()): Pending | null {
    this.sweep(now)
    const p = this.map.get(token) ?? null
    this.map.delete(token)
    return p
  }

  get size(): number {
    return this.map.size
  }

  private sweep(now: number): void {
    for (const [k, v] of this.map) if (now - v.at > PENDING_TTL_MS) this.map.delete(k)
  }
}

const pending = new PendingPreviews()

function preview(kind: TextureKind, png: Buffer, meta: { title?: string; page?: string } = {}): TexturePreview {
  validateTexture(kind, png)
  const token = pending.add({ kind, png, ...meta })
  return {
    token,
    kind,
    dataUrl: `data:image/png;base64,${png.toString('base64')}`,
    detectedModel: kind === 'skin' ? detectSkinModel(png) : undefined,
    ...meta
  }
}

/* ---------------------------------------------------------------- galeria */

const LIST_TTL_MS = 5 * 60 * 1000
const listCache = new Map<string, { at: number; page: GalleryPage }>()

export class GalleryError extends Error {}

export async function listGallery(q: GalleryQuery): Promise<GalleryPage> {
  const url = listUrl(q)
  const hit = listCache.get(url)
  if (hit && Date.now() - hit.at < LIST_TTL_MS) return hit.page

  let html: string
  try {
    const res = await fetch(url, { headers: { 'User-Agent': ua(), Accept: 'text/html' }, signal: AbortSignal.timeout(20_000) })
    if (isChallenge(res)) throw new GalleryError(t('err.skinmcBlocked'))
    if (!res.ok) throw new GalleryError(t('err.skinmcHttp', { status: res.status }))
    html = await res.text()
  } catch (err) {
    if (err instanceof GalleryError) throw err
    throw new GalleryError(t('err.skinmcOffline'))
  }

  const page = parseListing(q.kind, html)
  // Tema sem nenhum card: o site mudou o formato. Na busca do jogador, é só falta de resultado.
  if (page.items.length === 0 && q.theme && (q.page ?? 1) === 1) throw new GalleryError(t('err.skinmcChanged'))
  if (listCache.size > 60) listCache.clear()
  listCache.set(url, { at: Date.now(), page })
  return page
}

/** Lê o corpo com teto de tamanho (o PNG de skin/capa tem poucos KB; mais que 1 MB não é textura). */
async function readLimited(res: Response, limit: number): Promise<Buffer> {
  const declared = Number(res.headers.get('content-length'))
  if (declared > limit) throw new InvalidSkinError(t('err.textureTooBig'))
  const reader = res.body?.getReader()
  if (!reader) return Buffer.alloc(0)
  const chunks: Buffer[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > limit) {
      await reader.cancel()
      throw new InvalidSkinError(t('err.textureTooBig'))
    }
    chunks.push(Buffer.from(value))
  }
  return Buffer.concat(chunks)
}

export async function fetchTexture(kind: TextureKind, id: string, title?: string): Promise<TexturePreview> {
  if (!isValidId(kind, id)) throw new GalleryError(t('err.galleryItem'))
  const url = textureUrl(kind, id)
  let res: Response
  try {
    res = await fetch(url, { headers: { 'User-Agent': ua() }, redirect: 'follow', signal: AbortSignal.timeout(20_000) })
  } catch {
    throw new GalleryError(t('err.skinmcDownload'))
  }
  if (!res.url.startsWith(`${SKINMC}/`)) throw new GalleryError(t('err.skinmcRedirect'))
  if (isChallenge(res)) throw new GalleryError(t('err.skinmcBlocked'))
  if (res.status === 403) throw new GalleryError(t(kind === 'skin' ? 'err.skinmcNoDownloadSkin' : 'err.skinmcNoDownloadCape'))
  if (res.status === 404) throw new GalleryError(t(kind === 'skin' ? 'err.skinmcMissingSkin' : 'err.skinmcMissingCape'))
  if (!res.ok) throw new GalleryError(t('err.skinmcHttpDownload', { status: res.status }))
  const png = await readLimited(res, MAX_SKIN_BYTES)
  return preview(kind, png, { title: title?.slice(0, 120), page: itemPageUrl(kind, id) })
}

/* ---------------------------------------------------------------- arquivo do PC e arrastar */

export function previewFromBytes(kind: TextureKind, base64: string, name?: string): TexturePreview {
  if (base64.length > Math.ceil((MAX_SKIN_BYTES * 4) / 3) + 4) throw new InvalidSkinError(t('err.fileTooBig'))
  const png = Buffer.from(base64, 'base64')
  const title = name?.replace(/\.png$/i, '').slice(0, 120) || undefined
  return preview(kind, png, { title })
}

export async function previewFromFile(kind: TextureKind): Promise<TexturePreview | null> {
  const png = await pickTexturePng(kind)
  return png ? preview(kind, png) : null
}

/* ---------------------------------------------------------------- aplicar e histórico */

export async function applyPreview(token: string): Promise<SkinInfo> {
  const p = pending.take(token)
  if (!p) throw new Error(t('err.previewExpired'))
  return saveTexture(p.kind, p.png, { title: p.title, page: p.page })
}

export function discardPreview(token: string): void {
  pending.take(token)
}

/** Na primeira vez, a skin/capa que o jogador já usava entra no histórico (para não se perder ao trocar). */
export async function listHistory(kind: TextureKind): Promise<HistoryItem[]> {
  if (await textureHistory.isNew(kind)) {
    const current = await currentTexturePng(kind)
    if (current) await textureHistory.add(kind, current, { title: kind === 'skin' ? t('history.prevSkin') : t('history.prevCape') }).catch(() => undefined)
  }
  return textureHistory.list(kind)
}

export async function previewFromHistory(kind: TextureKind, id: string): Promise<TexturePreview> {
  const item = await textureHistory.get(kind, id)
  if (!item) throw new Error(t('err.historyMissing'))
  return preview(kind, item.png, item.meta)
}

export async function deleteFromHistory(kind: TextureKind, id: string): Promise<HistoryItem[]> {
  await textureHistory.remove(kind, id)
  return textureHistory.list(kind)
}
