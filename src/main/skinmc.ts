import type { GalleryItem, GalleryQuery, TextureKind } from '@shared/types'
import { t } from './i18n'

/**
 * Leitura das páginas públicas do SkinMC (https://skinmc.net), fonte da galeria de skins e capas.
 *
 * Não há API documentada: a lista vem do HTML das páginas, procurando só o que é estável (o link de cada item e
 * o `alt` da miniatura), sem depender de classes CSS. Skins com título são as "criações" da comunidade.
 *   skins: /skins/creations?downloadable=1&sort=<s>&page=N   busca: /s?search=<q>&tab=skin_creations&page=N
 *   capas: /capes/custom?sort=<s>&page=N                       busca: /s?search=<q>&tab=capes&page=N
 */
export const SKINMC = 'https://skinmc.net'

const ITEM_LINK: Record<TextureKind, RegExp> = {
  skin: /href="https:\/\/skinmc\.net\/skins\/creations\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})"/g,
  cape: /href="https:\/\/skinmc\.net\/cape\/(\d{1,12})"/g
}

const SORTS: Record<TextureKind, readonly string[]> = {
  skin: ['trending', 'best', 'newest', 'favorites'],
  cape: ['trending', 'downloads', 'newest']
}

export function listUrl(q: GalleryQuery): string {
  const page = Math.max(1, Math.floor(q.page ?? 1))
  const search = q.search?.trim()
  const params = new URLSearchParams()
  let path: string
  if (search) {
    path = '/s'
    params.set('search', search.slice(0, 80))
    params.set('tab', q.kind === 'skin' ? 'skin_creations' : 'capes')
  } else {
    path = q.kind === 'skin' ? '/skins/creations' : '/capes/custom'
    if (q.kind === 'skin') params.set('downloadable', '1')
    const sort = SORTS[q.kind].includes(q.sort ?? '') ? q.sort! : 'trending'
    params.set('sort', sort)
  }
  if (page > 1) params.set('page', String(page))
  return `${SKINMC}${path}?${params}`
}

export function itemPageUrl(kind: TextureKind, id: string): string {
  return kind === 'skin' ? `${SKINMC}/skins/creations/${id}` : `${SKINMC}/cape/${id}`
}

export function thumbUrl(kind: TextureKind, id: string): string {
  return kind === 'skin' ? `${SKINMC}/api/v1/renders/skin-creations/${id}/preview/400` : `${SKINMC}/api/v1/renders/capes/${id}/face/320`
}

/** PNG cru: skin 64x64 ou capa 64x32. */
export function textureUrl(kind: TextureKind, id: string): string {
  return kind === 'skin' ? `${SKINMC}/skins/creations/${id}/download` : `${SKINMC}/capes/${id}/download`
}

export function isValidId(kind: TextureKind, id: string): boolean {
  return kind === 'skin' ? /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id) : /^\d{1,12}$/.test(id)
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'" }
const decode = (s: string): string =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : m
    }
    return ENTITIES[e.toLowerCase()] ?? m
  })

/** Itens de uma página de lista ou de busca, na ordem em que aparecem, e se há próxima página. */
export function parseListing(kind: TextureKind, html: string): { items: GalleryItem[]; hasMore: boolean } {
  const items: GalleryItem[] = []
  const seen = new Set<string>()
  for (const m of html.matchAll(ITEM_LINK[kind])) {
    const id = m[1]
    if (seen.has(id)) continue
    // O título é o alt da miniatura dentro do próprio card, logo depois do link.
    const after = html.slice(m.index, m.index + 1500)
    const end = after.indexOf('</a>')
    const card = end > 0 ? after.slice(0, end) : after
    const alt = /<img[^>]*\salt="([^"]*)"/.exec(card)?.[1]
    if (alt === undefined) continue // link solto (menu, coleção), não é um card da lista
    seen.add(id)
    items.push({ id, title: decode(alt).trim() || t('gallery.untitled'), thumb: thumbUrl(kind, id), page: itemPageUrl(kind, id) })
  }
  return { items, hasMore: /\srel="next"/.test(html) }
}
