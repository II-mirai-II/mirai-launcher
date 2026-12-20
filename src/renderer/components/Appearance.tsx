import { useEffect, useRef, useState } from 'react'
import type { DefaultSkins, SkinInfo, SkinModel } from '@shared/types'
import { tNow, useT } from '../i18n'
import { attempt, useStore } from '../store'
import { Button } from './ui'

let defaultSkins: Promise<DefaultSkins> | null = null

/**
 * Steve e Alex do próprio jogo (lidos do client.jar pelo processo principal), para quem ainda não
 * escolheu skin. null enquanto carrega; campos null se não deu para obter (offline na 1ª vez).
 */
export function useDefaultSkins(): DefaultSkins | null {
  const [value, setValue] = useState<DefaultSkins | null>(null)
  useEffect(() => {
    let alive = true
    defaultSkins ??= window.mirai
      .invoke('skin:default')
      .catch(() => ({ classic: null, slim: null }))
      .then((d) => {
        if (!d.classic || !d.slim) defaultSkins = null // tenta de novo na próxima vez
        return d
      })
    void defaultSkins.then((d) => alive && setValue(d))
    return () => {
      alive = false
    }
  }, [])
  return value
}

/** Skin que aparece para o jogador: a dele ou, sem uma, a padrão do modelo escolhido. */
export function useEffectiveSkin(skin: string | null, model: SkinModel): string | null {
  const defaults = useDefaultSkins()
  return skin ?? (model === 'slim' ? defaults?.slim : defaults?.classic) ?? null
}

/** Rosto da skin (com a camada do chapéu), em pixels nítidos. */
export function PlayerHead({ src, size = 40, className = '' }: { src: string | null; size?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')!
    ctx.clearRect(0, 0, 8, 8)
    if (!src) return
    const img = new Image()
    img.onload = () => {
      ctx.imageSmoothingEnabled = false
      ctx.drawImage(img, 8, 8, 8, 8, 0, 0, 8, 8)
      ctx.drawImage(img, 40, 8, 8, 8, 0, 0, 8, 8)
    }
    img.src = src
  }, [src])
  return <canvas ref={ref} width={8} height={8} style={{ width: size, height: size, imageRendering: 'pixelated' }} className={`rounded-md bg-panel2 ${className}`} />
}

const MODEL_KEY = { classic: 'appearance.model.classic', slim: 'appearance.model.slim' } as const

/**
 * Modelo da skin salvo na configuração. A troca é gravada na hora (a skin também é), e ao importar
 * uma skin o modelo é deduzido dela automaticamente.
 */
export function useSkinModel() {
  const model = useStore((s) => s.config?.skinModel ?? 'classic')
  const saveConfig = useStore((s) => s.saveConfig)
  const notify = useStore((s) => s.notify)
  return {
    model,
    setModel: (next: SkinModel): void => {
      if (next !== model) void saveConfig({ skinModel: next })
    },
    /** Chamado depois de importar uma skin: ajusta o modelo se a skin indicar outro. */
    applyDetected: (detected: SkinModel | null | undefined): void => {
      if (!detected || detected === model) return
      void saveConfig({ skinModel: detected }).then((ok) => {
        if (ok) notify('info', tNow('appearance.modelDetected', { model: tNow(MODEL_KEY[detected]) }))
      })
    }
  }
}

/** Skin e capa salvas pelo launcher, com as ações de escolher e remover (usadas nas boas-vindas e em Personalizar). */
export function useTextures(onSkinModelDetected?: (model: SkinModel | null | undefined) => void) {
  const notify = useStore((s) => s.notify)
  const saveConfig = useStore((s) => s.saveConfig)
  const [skin, setSkin] = useState<string | null>(null)
  const [cape, setCape] = useState<SkinInfo>({ dataUrl: null, source: null })

  const reloadCape = async (): Promise<void> => {
    const info = await attempt(() => window.mirai.invoke('cape:get'))
    if (info) setCape(info)
  }

  useEffect(() => {
    void attempt(() => window.mirai.invoke('skin:get')).then((info) => setSkin(info?.dataUrl ?? null))
    void reloadCape()
  }, [])

  return {
    skin,
    cape: cape.dataUrl,
    capeSource: cape.source ?? null,
    pickSkin: async (): Promise<void> => {
      const info = await attempt(() => window.mirai.invoke('skin:import'))
      if (info) {
        setSkin(info.dataUrl)
        notify('ok', tNow('appearance.skinUpdated'))
        onSkinModelDetected?.(info.detectedModel)
      }
    },
    removeSkin: async (): Promise<void> => {
      await attempt(() => window.mirai.invoke('skin:clear'))
      setSkin(null)
    },
    pickCape: async (): Promise<void> => {
      const info = await attempt(() => window.mirai.invoke('cape:import'))
      if (info) {
        setCape(info)
        notify('ok', tNow('appearance.capeUpdated'))
      }
    },
    /** Depois de aplicar uma prévia (texture:apply): atualiza o estado sem reler do disco. */
    applied: (kind: 'skin' | 'cape', info: SkinInfo): void => {
      if (kind === 'skin') setSkin(info.dataUrl)
      else setCape(info)
    },
    /** Usa a capa do Mirai ou nenhuma (descarta o arquivo próprio, se houver). */
    useBuiltInCape: async (choice: 'mirai' | 'none'): Promise<void> => {
      await attempt(() => window.mirai.invoke('cape:clear'))
      await saveConfig({ miraiCape: choice === 'mirai' })
      await reloadCape()
    }
  }
}

export function ModelPicker({ model, onChange }: { model: SkinModel; onChange: (model: SkinModel) => void }) {
  const t = useT()
  return (
    <div className="flex gap-2">
      {(['classic', 'slim'] as const).map((m) => (
        <button
          key={m}
          type="button"
          onClick={() => onChange(m)}
          className={`flex-1 rounded-xl border px-3 py-2.5 text-left text-sm transition-all duration-200 hover:-translate-y-px ${model === m ? 'border-accent bg-accent/12 shadow-[0_0_0_3px_rgb(139_123_255/0.12)]' : 'border-line bg-bg/60 hover:border-muted'}`}
        >
          <span className="block font-medium">{t(MODEL_KEY[m])}</span>
          <span className="text-xs text-muted">{m === 'classic' ? t('appearance.arms4') : t('appearance.arms3')}</span>
        </button>
      ))}
    </div>
  )
}

/** Linha "Galeria / Escolher arquivo / Remover" da skin, nas boas-vindas. */
export function SkinActions({ has, onGallery, onPick, onRemove }: { has: boolean; onGallery: () => void; onPick: () => void; onRemove: () => void }) {
  const t = useT()
  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="primary" onClick={onGallery}>
        {t('customize.skinGallery')}
      </Button>
      <Button onClick={onPick}>{has ? t('customize.replaceWithFile') : t('appearance.chooseFile')}</Button>
      {has && (
        <Button variant="ghost" onClick={onRemove}>
          {t('appearance.removeSkin')}
        </Button>
      )}
    </div>
  )
}

type CapeChoice = 'mirai' | 'none' | 'custom'
const CAPE_OPTIONS = [
  { id: 'mirai', label: 'appearance.cape.mirai', hint: 'appearance.cape.miraiHint' },
  { id: 'none', label: 'appearance.cape.none', hint: 'appearance.cape.noneHint' },
  { id: 'custom', label: 'appearance.cape.custom', hint: 'appearance.cape.customHint' }
] as const satisfies readonly { id: CapeChoice; label: string; hint: string }[]

/** Escolha da capa: a do Mirai (padrão), nenhuma ou um arquivo do jogador. */
export function CapePicker({ source, onBuiltIn, onPick }: { source: SkinInfo['source']; onBuiltIn: (choice: 'mirai' | 'none') => void; onPick: () => void }) {
  const current: CapeChoice = source ?? 'none'
  const t = useT()
  return (
    <div className="grid grid-cols-3 gap-2">
      {CAPE_OPTIONS.map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => (o.id === 'custom' ? onPick() : o.id !== current && onBuiltIn(o.id))}
          className={`rounded-xl border px-3 py-2.5 text-left text-sm transition-all duration-200 hover:-translate-y-px ${current === o.id ? 'border-accent bg-accent/12 shadow-[0_0_0_3px_rgb(139_123_255/0.12)]' : 'border-line bg-bg/60 hover:border-muted'}`}
        >
          <span className="block font-medium">{t(o.label)}</span>
          <span className="text-xs text-muted">{o.id === 'custom' && current === 'custom' ? t('appearance.changeFile') : t(o.hint)}</span>
        </button>
      ))}
    </div>
  )
}
