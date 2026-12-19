import { readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isValidId, listUrl, parseListing, textureUrl } from '../src/main/skinmc'
import { GALLERY_THEMES } from '../src/shared/gallery'
import { HISTORY_LIMIT, TextureHistory } from '../src/main/texture-history'
import type { GalleryQuery } from '../src/shared/types'
import { makePng } from './helpers'

vi.mock('electron', () => ({ app: { getVersion: () => '0.0.0-test' }, dialog: {} }))

const fixture = (name: string): string => readFileSync(join(__dirname, 'fixtures', name), 'utf8')

describe('SkinMC: URLs', () => {
  it.each(['skin', 'cape'] as const)('temas de %s: sem repetir, e só a busca do site (as listas por ordem exigem verificação)', (kind) => {
    const terms = GALLERY_THEMES[kind].map((x) => x.search)
    expect(new Set(terms).size).toBe(terms.length)
    for (const search of terms) expect(listUrl({ kind, search, theme: true })).toMatch(/^https:\/\/skinmc\.net\/s\?search=[a-z]+&tab=(skin_creations|capes)$/)
  })

  it('busca por título usa a busca do site, na aba certa', () => {
    expect(listUrl({ kind: 'skin', search: '  naruto uzumaki ', page: 2 })).toBe('https://skinmc.net/s?search=naruto+uzumaki&tab=skin_creations&page=2')
    expect(listUrl({ kind: 'cape', search: 'fire&tab=x' })).toBe('https://skinmc.net/s?search=fire%26tab%3Dx&tab=capes')
  })

  it('IDs: uuid para skin, número para capa; nada que escape do caminho', () => {
    expect(isValidId('skin', '5785cd51-fb1e-4655-aff5-af860d7dfb96')).toBe(true)
    expect(isValidId('skin', '../../etc')).toBe(false)
    expect(isValidId('cape', '174329')).toBe(true)
    expect(isValidId('cape', '174329/../x')).toBe(false)
    expect(textureUrl('cape', '174329')).toBe('https://skinmc.net/capes/174329/download')
  })
})

describe('SkinMC: leitura das páginas (HTML real salvo em tests/fixtures)', () => {
  it('busca por título: resultados batem com o termo', () => {
    const skins = parseListing('skin', fixture('skinmc-busca-skins.html'))
    expect(skins.items).toHaveLength(18)
    expect(skins.hasMore).toBe(true)
    expect(new Set(skins.items.map((i) => i.id)).size).toBe(18)
    for (const it of skins.items) {
      expect(isValidId('skin', it.id)).toBe(true)
      expect(it.title.length).toBeGreaterThan(0)
      expect(it.thumb).toBe(`https://skinmc.net/api/v1/renders/skin-creations/${it.id}/preview/400`)
      expect(it.page).toBe(`https://skinmc.net/skins/creations/${it.id}`)
    }
    // A busca do site também casa com tags e descrição ("Wyrm", "lizardkin"): o título nem sempre tem o termo.
    expect(skins.items.filter((i) => /dragon/i.test(i.title)).length).toBeGreaterThan(5)
    expect(skins.items.map((i) => i.title)).toContain('"Maddox, the lizardkin emperor"')
    const capes = parseListing('cape', fixture('skinmc-busca-capas.html'))
    expect(capes.items.length).toBeGreaterThan(0)
    expect(capes.items.filter((i) => /fire/i.test(i.title)).length).toBeGreaterThan(capes.items.length / 2)
    expect(capes.hasMore).toBe(true)
  })

  it('busca sem resultado: lista vazia, sem próxima página', () => {
    expect(parseListing('cape', fixture('skinmc-busca-vazia.html'))).toEqual({ items: [], hasMore: false })
  })

  it('ignora links soltos (menu) e decodifica entidades do título', () => {
    const html =
      '<a href="https://skinmc.net/skins/creations">Creations</a>' +
      '<a href="https://skinmc.net/skins/creations/5785cd51-fb1e-4655-aff5-af860d7dfb96"><img src="x" alt="Tom &amp; Jerry &#39;99"></a>' +
      '<a href="https://skinmc.net/skins/creations/5785cd51-fb1e-4655-aff5-af860d7dfb96"><img src="x" alt="repetido"></a>'
    const { items } = parseListing('skin', html)
    expect(items.map((i) => i.title)).toEqual(["Tom & Jerry '99"])
  })
})

describe('galeria: o que o jogador vê quando o SkinMC não responde bem', () => {
  const reply = (body: string, init?: ResponseInit) => vi.stubGlobal('fetch', vi.fn(async (url: string) => Object.defineProperty(new Response(body, init), 'url', { value: url })))
  const list = async (q: GalleryQuery) => (await import('../src/main/textures')).listGallery(q)
  afterEach(() => vi.unstubAllGlobals())

  it('verificação da Cloudflare: diz o que houve, sem culpar a internet nem o autor da skin', async () => {
    reply('<title>Just a moment...</title>', { status: 403, headers: { 'cf-mitigated': 'challenge' } })
    await expect(list({ kind: 'skin', search: 'bloqueada' })).rejects.toThrow(/verificação de navegador/)
    const { fetchTexture } = await import('../src/main/textures')
    await expect(fetchTexture('cape', '1')).rejects.toThrow(/verificação de navegador/)
  })

  it('tema vazio é o site que mudou; busca vazia é só falta de resultado', async () => {
    reply('<html></html>')
    await expect(list({ kind: 'skin', search: 'tema-vazio', theme: true })).rejects.toThrow(/mudou/)
    expect(await list({ kind: 'skin', search: 'busca-vazia' })).toEqual({ items: [], hasMore: false })
  })
})

describe('prévias pendentes', () => {
  it('expira em 10 min e guarda no máximo 20', async () => {
    const { PendingPreviews, PENDING_LIMIT, PENDING_TTL_MS } = await import('../src/main/textures')
    const p = new PendingPreviews()
    const t0 = 1_000_000
    const first = p.add({ kind: 'skin', png: Buffer.alloc(1) }, t0)
    for (let i = 0; i < PENDING_LIMIT; i++) p.add({ kind: 'cape', png: Buffer.alloc(1) }, t0 + 1)
    expect(p.size).toBe(PENDING_LIMIT)
    expect(p.take(first, t0 + 2)).toBeNull() // a mais antiga saiu para caber a nova
    const late = p.add({ kind: 'skin', png: Buffer.alloc(1) }, t0)
    expect(p.take(late, t0 + PENDING_TTL_MS + 1)).toBeNull()
    const ok = p.add({ kind: 'skin', png: Buffer.from('x') }, t0)
    expect(p.take(ok, t0 + 1)?.png.toString()).toBe('x')
    expect(p.take(ok, t0 + 1)).toBeNull() // usar consome
  })
})

describe('histórico de texturas', () => {
  let dir: string
  let h: TextureHistory
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'mirai-hist-'))
    h = new TextureHistory(() => dir)
  })
  afterEach(() => rm(dir, { recursive: true, force: true }))

  it('mais recente primeiro, sem duplicar o mesmo PNG', async () => {
    expect(await h.isNew('skin')).toBe(true)
    const a = makePng(64, 64, [1, 2, 3, 255])
    const b = makePng(64, 64, [9, 9, 9, 255])
    await h.add('skin', a, { title: 'A' }, 1)
    await h.add('skin', b, { title: 'B' }, 2)
    await h.add('skin', a, {}, 3)
    const list = await h.list('skin')
    expect(list.map((i) => i.title)).toEqual(['A', 'B'])
    expect(list[0].dataUrl.startsWith('data:image/png;base64,')).toBe(true)
    expect(await h.isNew('skin')).toBe(false)
    expect(await h.list('cape')).toEqual([])
  })

  it(`corta em ${HISTORY_LIMIT} e apaga`, async () => {
    for (let i = 0; i < HISTORY_LIMIT + 3; i++) await h.add('cape', makePng(64, 32, [i, 0, 0, 255]), { title: `c${i}` }, i)
    const list = await h.list('cape')
    expect(list).toHaveLength(HISTORY_LIMIT)
    expect(list[0].title).toBe(`c${HISTORY_LIMIT + 2}`)
    await h.remove('cape', list[0].id)
    expect((await h.list('cape')).map((i) => i.id)).not.toContain(list[0].id)
    expect(await h.get('cape', list[0].id)).toBeNull()
    expect(await h.get('cape', '../index')).toBeNull()
  })
})
