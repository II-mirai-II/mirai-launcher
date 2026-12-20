import { useEffect, useRef, useState } from 'react'
import type { GalleryItem, SkinModel, TextureKind, TexturePreview } from '@shared/types'
import { useT } from '../i18n'
import { attempt, useStore } from '../store'
import type { useTextures } from './Appearance'
import { Badge, Button } from './ui'

/** Textos que mudam com o tipo (em português, "skin" e "capa" pedem concordância diferente). */
const BY_KIND = {
  skin: { updated: 'appearance.skinUpdated', fresh: 'customize.newSkin', use: 'customize.useSkin' },
  cape: { updated: 'appearance.capeUpdated', fresh: 'customize.newCape', use: 'customize.useCape' }
} as const satisfies Record<TextureKind, unknown>

interface Options {
  textures: ReturnType<typeof useTextures>
  model: SkinModel
  applyDetected: (model: SkinModel | null | undefined) => void
  /** Depois de gravar a skin ou capa da prévia. */
  onApplied?: (kind: TextureKind) => void
}

/**
 * Prévia de skin e capa (boas-vindas e Personalizar): a textura escolhida aparece no boneco e só é
 * gravada com "Usar".
 */
export function useTexturePreview({ textures, model, applyDetected, onApplied }: Options) {
  const notify = useStore((s) => s.notify)
  const t = useT()
  const [preview, setPreview] = useState<TexturePreview | null>(null)
  const [source, setSource] = useState<string | null>(null)
  const [applying, setApplying] = useState(false)
  const pendingToken = useRef<string | null>(null)
  // Muda quando a prévia é descartada: um download que termine depois disso não abre mais nada.
  const round = useRef(0)

  const show = (next: TexturePreview, from: string | null = null): void => {
    const old = pendingToken.current
    if (old && old !== next.token) void window.mirai.invoke('texture:discard', { token: old }).catch(() => undefined)
    pendingToken.current = next.token
    setPreview(next)
    setSource(from)
  }

  const clear = (): void => {
    round.current++
    const token = pendingToken.current
    pendingToken.current = null
    setPreview(null)
    setSource(null)
    if (token) void window.mirai.invoke('texture:discard', { token }).catch(() => undefined)
  }

  // Saiu da página com uma prévia aberta: libera a textura guardada no processo principal.
  useEffect(
    () => () => {
      const token = pendingToken.current
      if (token) void window.mirai.invoke('texture:discard', { token }).catch(() => undefined)
    },
    []
  )

  const apply = async (): Promise<void> => {
    if (!preview) return
    setApplying(true)
    const info = await attempt(() => window.mirai.invoke('texture:apply', { token: preview.token }))
    setApplying(false)
    if (!info) return
    pendingToken.current = null
    textures.applied(preview.kind, info)
    if (preview.kind === 'skin') applyDetected(preview.detectedModel)
    notify('ok', t(BY_KIND[preview.kind].updated))
    setPreview(null)
    setSource(null)
    onApplied?.(preview.kind)
  }

  return {
    preview,
    applying,
    show,
    clear,
    apply,
    /** Clique numa miniatura da galeria: baixa e mostra no boneco. */
    fromGallery: async (kind: TextureKind, item: GalleryItem): Promise<void> => {
      const started = round.current
      const p = await attempt(() => window.mirai.invoke('texture:fetch', { kind, id: item.id, title: item.title }))
      if (!p) return
      if (started === round.current) show(p, `${kind}:${item.id}`)
      else void window.mirai.invoke('texture:discard', { token: p.token }).catch(() => undefined)
    },
    /** Item da galeria que está em prévia agora. */
    selectedId: (kind: TextureKind): string | null => (source?.startsWith(`${kind}:`) ? source.slice(kind.length + 1) : null),
    /** O que o boneco mostra: a prévia ou, sem uma, o que já está salvo. */
    shown: {
      skin: preview?.kind === 'skin' ? preview.dataUrl : textures.skin,
      cape: preview?.kind === 'cape' ? preview.dataUrl : textures.cape,
      model: preview?.kind === 'skin' ? (preview.detectedModel ?? model) : model,
      showBack: preview?.kind === 'cape'
    }
  }
}

/** Embaixo do boneco: o nome da prévia, o link do autor e os botões Usar e Descartar. */
export function PreviewBar({ state: { preview, applying, apply, clear } }: { state: ReturnType<typeof useTexturePreview> }) {
  const t = useT()
  if (!preview) return null
  return (
    <div className="animate-rise mt-3 w-full space-y-3 border-t border-line/70 pt-3">
      <div className="flex items-center gap-2">
        <Badge tone="accent">{t('customize.preview')}</Badge>
        <span className="truncate text-sm" title={preview.title}>
          {preview.title ?? t(BY_KIND[preview.kind].fresh)}
        </span>
      </div>
      {preview.page && (
        <button type="button" className="text-xs text-muted underline hover:text-ink" onClick={() => void window.mirai.invoke('app:openExternal', preview.page!)}>
          {t('customize.viewOnSkinmc')}
        </button>
      )}
      <div className="flex gap-2">
        <Button variant="primary" className="flex-1" busy={applying} onClick={() => void apply()}>
          {t(BY_KIND[preview.kind].use)}
        </Button>
        <Button variant="ghost" onClick={clear} disabled={applying}>
          {t('customize.discard')}
        </Button>
      </div>
    </div>
  )
}
