import { HUD_POSITIONS, type HudConfig, type HudPosition } from '@shared/hud'
import { NO_SHADER, shaderImage } from './shaderImages'
import { useT } from '../i18n'

const PLACE: Record<HudPosition, string> = {
  'cima-esquerda': 'top-3 left-3',
  'cima-centro': 'top-3 left-1/2 -translate-x-1/2',
  'cima-direita': 'top-3 right-3',
  'baixo-esquerda': 'bottom-3 left-3',
  'baixo-direita': 'bottom-3 right-3'
}
const POSITION_KEY = {
  'cima-esquerda': 'hud.topLeft',
  'cima-centro': 'hud.topCenter',
  'cima-direita': 'hud.topRight',
  'baixo-esquerda': 'hud.bottomLeft',
  'baixo-direita': 'hud.bottomRight'
} as const

/** O medidor como o jogo desenha: uma linha, com números de exemplo e as mesmas cores do mod. */
function Meter({ hud }: { hud: HudConfig }) {
  const { show } = hud
  const part = (label: string, use: string | null, temp: string | null) =>
    (use || temp) && (
      <span key={label} className="flex items-center gap-1.5">
        <span className="text-[#9aa3bc]">{label}</span>
        {use && <span className="text-[#f2f4fa]">{use}</span>}
        {temp && <span className="text-[#f2f4fa]">{temp}</span>}
      </span>
    )
  const parts = [
    show.fps && (
      <span key="fps" className="flex items-center gap-1.5">
        <span className="text-[#7be3a8]">144</span>
        <span className="text-[#9aa3bc]">FPS</span>
      </span>
    ),
    part('CPU', show.uso_cpu ? '32%' : null, show.temp_cpu ? '61°C' : null),
    part('GPU', show.uso_gpu ? '87%' : null, show.temp_gpu ? '68°C' : null)
  ].filter(Boolean)
  if (!parts.length) return null
  return (
    <span className="flex items-center divide-x divide-white/20 rounded-[3px] border-t border-white/20 bg-[#0b0d14]/70 py-1 font-mono text-[13px] leading-none font-semibold whitespace-nowrap tabular-nums [&>*]:px-2">
      {parts}
    </span>
  )
}

/** Prévia do medidor sobre uma foto do jogo; clicar num dos cinco pontos muda o lugar dele. */
export function HudPreview({ hud, onPosition }: { hud: HudConfig; onPosition: (p: HudPosition) => void }) {
  const t = useT()
  const image = shaderImage('complementary', 'alto', 'dia') ?? shaderImage(NO_SHADER, 'minimo', 'dia')
  return (
    <div role="group" aria-label={t('hud.position')} className="relative aspect-video w-full overflow-hidden rounded-xl border border-line/80 bg-gradient-to-br from-panel2 to-bg">
      {image && <img src={image} alt="" draggable={false} className={`h-full w-full object-cover transition-[filter] duration-300 ${hud.enabled ? '' : 'brightness-50 grayscale'}`} />}
      {/* Onde o minimapa do pack fica, para a escolha do lugar não ser uma surpresa. */}
      <span aria-hidden className="absolute top-2 left-2 flex aspect-square w-[13%] items-end justify-center rounded-full border border-white/40 bg-black/35 pb-[2.5%] text-[10px] text-white/75">
        {t('hud.minimap')}
      </span>
      {HUD_POSITIONS.map((p) => {
        const active = hud.position === p
        return (
          <button
            key={p}
            type="button"
            data-position={p}
            aria-pressed={active}
            aria-label={t(POSITION_KEY[p])}
            title={t(POSITION_KEY[p])}
            onClick={() => onPosition(p)}
            className={`absolute ${PLACE[p]} rounded-md transition-all duration-200 ${
              active ? '' : 'flex h-7 w-24 items-center justify-center border border-dashed border-white/60 bg-black/50 text-white/90 hover:border-white hover:bg-black/65 hover:text-white'
            }`}
          >
            {active ? <Meter hud={hud} /> : <span className="text-[11px]">{t('hud.here')}</span>}
          </button>
        )
      })}
    </div>
  )
}
