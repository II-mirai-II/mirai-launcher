import { useEffect, useState } from 'react'
import { SCENES, type Scene } from './shaderImages'
import { Icon } from './Icon'
import { useT } from '../i18n'

const SCENE_KEY = { dia: 'shaders.day', tarde: 'shaders.sunset', noite: 'shaders.night' } as const

interface Side {
  name: string
  image: string | null
}

/**
 * Comparação lado a lado: a mesma cena com dois shaders, e uma divisória que o jogador arrasta (ou move com as setas).
 * `left` é a referência; `right`, o shader que ele está vendo.
 */
export function ShaderStage({ left, right, scene, onScene }: { left: Side; right: Side; scene: Scene; onScene: (s: Scene) => void }) {
  const [split, setSplit] = useState(50)
  const t = useT()
  // Ao trocar de shader, a divisória volta para a esquerda: o que interessa é o novo, inteiro.
  useEffect(() => setSplit(right.image && left.image && left.image !== right.image ? 34 : 0), [right.image, left.image])
  const comparing = left.image !== null && right.image !== null && left.image !== right.image

  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-line/80 bg-bg shadow-[0_24px_60px_-30px_rgb(0_0_0/0.95)]">
      {right.image ? (
        <img key={right.image} src={right.image} alt="" draggable={false} className="animate-fade absolute inset-0 h-full w-full object-cover" />
      ) : (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-gradient-to-br from-panel2 to-bg px-10 text-center">
          <Icon name="shaders" className="h-12 w-12 text-accent/70" />
          <p className="text-lg font-semibold">{right.name}</p>
          <p className="max-w-md text-sm text-muted">{t('shaders.noPreview')}</p>
        </div>
      )}
      {comparing && (
        <>
          <img src={left.image!} alt="" draggable={false} className="absolute inset-0 h-full w-full object-cover" style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }} />
          <div className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-white/90 shadow-[0_0_12px_rgb(0_0_0/0.7)]" style={{ left: `${split}%` }}>
            <span className="absolute top-1/2 left-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-bg shadow-lg">
              <Icon name="compare" className="h-5 w-5" />
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            step={0.5}
            value={split}
            onChange={(e) => setSplit(Number(e.target.value))}
            aria-label={t('shaders.compareSlider', { left: left.name, right: right.name })}
            className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
          />
          <span className={`pointer-events-none absolute top-3 left-3 rounded-full bg-black/60 px-3 py-1 text-xs font-medium text-white backdrop-blur-sm transition-opacity ${split < 12 ? 'opacity-0' : ''}`}>{left.name}</span>
        </>
      )}
      {right.image && (
        <span className={`pointer-events-none absolute top-3 right-3 rounded-full bg-accent/85 px-3 py-1 text-xs font-semibold text-white backdrop-blur-sm transition-opacity ${split > 88 ? 'opacity-0' : ''}`}>{right.name}</span>
      )}
      {right.image && (
        <div role="group" aria-label={t('shaders.scene')} className="absolute bottom-3 left-1/2 flex -translate-x-1/2 gap-1 rounded-full bg-black/60 p-1 backdrop-blur-sm">
          {SCENES.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={s === scene}
              onClick={() => onScene(s)}
              className={`rounded-full px-3.5 py-1 text-xs font-medium transition-colors ${s === scene ? 'bg-white text-bg' : 'text-white/80 hover:text-white'}`}
            >
              {t(SCENE_KEY[s])}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
