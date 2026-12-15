import { useEffect, useRef, useState } from 'react'
import type { GalleryItem, TextureKind } from '@shared/types'
import type { MessageKey } from '@shared/i18n'
import { useT } from '../i18n'
import { Button, Card, TextInput } from './ui'

const SORTS: Record<TextureKind, { id: string; label: MessageKey }[]> = {
  skin: [
    { id: 'trending', label: 'gallery.sort.trending' },
    { id: 'best', label: 'gallery.sort.best' },
    { id: 'newest', label: 'gallery.sort.newest' },
    { id: 'favorites', label: 'gallery.sort.favorites' }
  ],
  cape: [
    { id: 'trending', label: 'gallery.sort.trending' },
    { id: 'downloads', label: 'gallery.sort.downloads' },
    { id: 'newest', label: 'gallery.sort.newest' }
  ]
}

const BY_KIND = {
  skin: { subtitle: 'gallery.subtitle.skin', search: 'gallery.search.skin', none: 'gallery.none.skin' },
  cape: { subtitle: 'gallery.subtitle.cape', search: 'gallery.search.cape', none: 'gallery.none.cape' }
} as const

interface Props {
  kind: TextureKind
  onKindChange: (kind: TextureKind) => void
  /** Clique numa miniatura: baixa e mostra a prévia no boneco. */
  onPick: (item: GalleryItem) => Promise<void>
  onClose: () => void
  /** Item em prévia agora (destacado). */
  selectedId?: string | null
}

/** Miniatura com um fundo pulsando até a imagem chegar (o SkinMC renderiza na hora e pode demorar). */
function Thumb({ src }: { src: string }) {
  const t = useT()
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading')
  return (
    <div className={`flex h-28 w-full items-center justify-center rounded-lg ${state === 'loading' ? 'animate-pulse bg-panel2/60' : ''}`}>
      {state === 'error' ? (
        <span className="text-xs text-muted">{t('gallery.noThumb')}</span>
      ) : (
        <img
          src={src}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onLoad={() => setState('ok')}
          onError={() => setState('error')}
          className={`h-full w-full object-contain [image-rendering:pixelated] transition-opacity duration-300 ${state === 'ok' ? 'opacity-100' : 'opacity-0'}`}
        />
      )}
    </div>
  )
}

/** Galeria do SkinMC: lista por ordem ou busca por título, com "Carregar mais". */
export function Gallery({ kind, onKindChange, onPick, onClose, selectedId }: Props) {
  const [sort, setSort] = useState('trending')
  const [input, setInput] = useState('')
  const [search, setSearch] = useState('')
  const [items, setItems] = useState<GalleryItem[]>([])
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [picking, setPicking] = useState<string | null>(null)
  const request = useRef(0)
  const t = useT()

  const load = async (nextPage: number): Promise<void> => {
    const id = ++request.current
    setLoading(true)
    setError(null)
    try {
      const res = await window.mirai.invoke('gallery:list', { kind, sort, search: search || undefined, page: nextPage })
      if (id !== request.current) return
      setItems((prev) => {
        const base = nextPage === 1 ? [] : prev
        const seen = new Set(base.map((i) => i.id))
        return [...base, ...res.items.filter((i) => !seen.has(i.id))]
      })
      setPage(nextPage)
      setHasMore(res.hasMore)
    } catch (err) {
      if (id === request.current) setError(err instanceof Error ? err.message : String(err))
    } finally {
      if (id === request.current) setLoading(false)
    }
  }

  useEffect(() => {
    setItems([])
    void load(1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, sort, search])

  const changeKind = (next: TextureKind): void => {
    if (next === kind) return
    setSort('trending')
    onKindChange(next)
  }

  const pick = async (item: GalleryItem): Promise<void> => {
    setPicking(item.id)
    try {
      await onPick(item)
    } finally {
      setPicking(null)
    }
  }

  return (
    <Card
      title={t('gallery.title')}
      subtitle={t(BY_KIND[kind].subtitle)}
      actions={
        <Button variant="ghost" onClick={onClose}>
          {t('gallery.close')}
        </Button>
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex shrink-0 rounded-xl border border-line bg-bg/60 p-0.5">
          {(['skin', 'cape'] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => changeKind(k)}
              className={`rounded-lg px-3 py-1.5 text-sm transition-colors ${kind === k ? 'bg-accent/20 text-ink' : 'text-muted hover:text-ink'}`}
            >
              {k === 'skin' ? t('gallery.tab.skins') : t('gallery.tab.capes')}
            </button>
          ))}
        </div>
        <form
          className="flex min-w-56 flex-1 gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            setSearch(input.trim())
          }}
        >
          <TextInput value={input} onChange={(e) => setInput(e.target.value)} placeholder={t(BY_KIND[kind].search)} maxLength={80} className="flex-1" />
          <Button type="submit">{t('gallery.searchButton')}</Button>
          {search && (
            <Button
              variant="ghost"
              onClick={() => {
                setInput('')
                setSearch('')
              }}
            >
              {t('gallery.clear')}
            </Button>
          )}
        </form>
        {!search && (
          <div className="flex basis-full flex-wrap gap-1">
            {SORTS[kind].map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSort(s.id)}
                className={`rounded-full border px-3 py-1 text-xs transition-colors ${sort === s.id ? 'border-accent bg-accent/12 text-ink' : 'border-line text-muted hover:text-ink'}`}
              >
                {t(s.label)}
              </button>
            ))}
          </div>
        )}
      </div>

      {search && !loading && !error && items.length === 0 && <p className="py-8 text-center text-sm text-muted">{t(BY_KIND[kind].none, { search })}</p>}
      {error && (
        <div className="rounded-xl border border-danger/40 bg-danger/10 p-3 text-sm">
          {error}{' '}
          <button type="button" className="underline" onClick={() => void window.mirai.invoke('app:openExternal', 'https://skinmc.net')}>
            {t('gallery.openSkinmc')}
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
        {items.map((item) => (
          <button
            key={item.id}
            data-gallery-item
            type="button"
            title={item.title}
            onClick={() => void pick(item)}
            disabled={picking !== null}
            className={`group relative overflow-hidden rounded-xl border bg-bg/60 p-2 text-left transition-all duration-200 hover:-translate-y-0.5 disabled:cursor-wait ${selectedId === item.id ? 'border-accent shadow-[0_0_0_3px_rgb(139_123_255/0.18)]' : 'border-line hover:border-accent/60'}`}
          >
            <Thumb src={item.thumb} />
            <span className="mt-1.5 block truncate text-xs">{item.title}</span>
            {picking === item.id && (
              <span className="absolute inset-0 flex items-center justify-center bg-bg/60">
                <span className="h-5 w-5 animate-spin rounded-full border-2 border-accent border-t-transparent" />
              </span>
            )}
          </button>
        ))}
        {loading &&
          Array.from({ length: items.length ? 4 : 8 }, (_, i) => <div key={`s${i}`} className="h-[9.5rem] animate-pulse rounded-xl border border-line bg-panel2/60" />)}
      </div>

      {hasMore && !loading && (
        <div className="mt-4 flex justify-center">
          <Button onClick={() => void load(page + 1)}>{t('gallery.loadMore')}</Button>
        </div>
      )}

      <p className="mt-4 text-xs text-muted">
        {t.rich('gallery.credit', {
          skinmc: (
            <button type="button" className="underline hover:text-ink" onClick={() => void window.mirai.invoke('app:openExternal', 'https://skinmc.net')}>
              SkinMC
            </button>
          )
        })}
      </p>
    </Card>
  )
}
