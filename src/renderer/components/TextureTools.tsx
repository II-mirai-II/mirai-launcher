import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react'
import type { HistoryItem, TextureKind } from '@shared/types'
import { tNow, useT } from '../i18n'
import { attempt } from '../store'
import { PlayerHead } from './Appearance'

/** Histórico das últimas skins/capas usadas (guardado pelo processo principal). */
export function useTextureHistory(kind: TextureKind) {
  const [items, setItems] = useState<HistoryItem[]>([])
  const reload = async (): Promise<void> => {
    const list = await attempt(() => window.mirai.invoke('history:list', { kind }))
    if (list) setItems(list)
  }
  useEffect(() => {
    void reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind])
  return {
    items,
    reload,
    remove: async (id: string): Promise<void> => {
      const list = await attempt(() => window.mirai.invoke('history:delete', { kind, id }))
      if (list) setItems(list)
    }
  }
}

/** Frente da capa (recorte 10×16 a partir de 1,1 numa textura 64×32), em pixels nítidos. */
export function CapeFront({ src, height = 40 }: { src: string; height?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')!
    ctx.clearRect(0, 0, 10, 16)
    const img = new Image()
    img.onload = () => {
      const s = img.width / 64
      ctx.imageSmoothingEnabled = false
      ctx.drawImage(img, 1 * s, 1 * s, 10 * s, 16 * s, 0, 0, 10, 16)
    }
    img.src = src
  }, [src])
  return <canvas ref={ref} width={10} height={16} style={{ height, width: (height * 10) / 16, imageRendering: 'pixelated' }} className="rounded-sm" />
}

/** Fileira "Usadas recentemente": clicar abre a prévia, o × tira do histórico. */
export function HistoryStrip({ kind, items, onPick, onDelete }: { kind: TextureKind; items: HistoryItem[]; onPick: (item: HistoryItem) => void; onDelete: (item: HistoryItem) => void }) {
  const t = useT()
  if (!items.length) return null
  return (
    <div>
      <p className="mb-2 text-xs font-medium tracking-wide text-muted uppercase">{t('history.recent')}</p>
      <div className="flex flex-wrap gap-2">
        {items.map((item) => (
          <div key={item.id} className="group relative">
            <button
              type="button"
              onClick={() => onPick(item)}
              title={`${item.title ?? (kind === 'skin' ? t('customize.skin') : t('appearance.cape'))} · ${new Date(item.addedAt).toLocaleDateString(t.locale)}`}
              className="flex h-14 w-14 items-center justify-center rounded-xl border border-line bg-bg/60 transition-all duration-200 hover:-translate-y-0.5 hover:border-accent/60"
            >
              {kind === 'skin' ? <PlayerHead src={item.dataUrl} size={36} /> : <CapeFront src={item.dataUrl} height={40} />}
            </button>
            <button
              type="button"
              aria-label={t('history.remove')}
              title={t('history.remove')}
              onClick={() => onDelete(item)}
              className="absolute -top-1.5 -right-1.5 hidden h-5 w-5 items-center justify-center rounded-full border border-line bg-panel2 text-xs leading-none text-muted group-hover:flex hover:text-danger"
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}

function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''))
    reader.onerror = () => reject(reader.error ?? new Error(tNow('drop.readFailed')))
    reader.readAsDataURL(file)
  })
}

/** Área que aceita um PNG arrastado do computador (o card decide se é skin ou capa). */
export function DropZone({ label, onFile, children }: { label: string; onFile: (base64: string, name: string) => void; children: ReactNode }) {
  const [over, setOver] = useState(false)
  const depth = useRef(0)
  const hasFiles = (e: DragEvent): boolean => Array.from(e.dataTransfer.types).includes('Files')

  return (
    <div
      className="relative"
      onDragEnter={(e) => {
        if (!hasFiles(e)) return
        e.preventDefault()
        depth.current++
        setOver(true)
      }}
      onDragOver={(e) => {
        if (!hasFiles(e)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
      }}
      onDragLeave={() => {
        depth.current = Math.max(0, depth.current - 1)
        if (!depth.current) setOver(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        depth.current = 0
        setOver(false)
        const file = e.dataTransfer.files[0]
        if (!file) return
        void attempt(async () => {
          if (file.size > 1024 * 1024) throw new Error(tNow('drop.tooBig'))
          return onFile(await readAsBase64(file), file.name)
        })
      }}
    >
      {children}
      {over && (
        <div className="pointer-events-none absolute -inset-2 flex items-center justify-center rounded-2xl border-2 border-dashed border-accent bg-bg/80 text-sm font-medium backdrop-blur-sm">
          {label}
        </div>
      )}
    </div>
  )
}
