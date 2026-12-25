import type { CSSProperties, ReactNode } from 'react'
import { Icon, type IconName } from './Icon'

interface MenuButtonProps {
  icon: IconName
  label: string
  detail?: ReactNode
  /** Posição na lista: escalona a entrada e a flutuação. */
  index: number
  primary?: boolean
  compact?: boolean
  badge?: ReactNode
  onClick: () => void
}

/** Botão do menu inicial, usado também nas Configurações: ícone, nome e, embaixo, o valor atual. */
export function MenuButton({ icon, label, detail, index, primary = false, compact = false, badge, onClick }: MenuButtonProps) {
  return (
    // Três camadas de movimento: entrada (escalonada), flutuação contínua e o hover do próprio botão.
    <div className="animate-rise" style={{ animationDelay: `${120 + index * 70}ms` }}>
      <div className="animate-float" style={{ animationDelay: `${-index * 1.1}s` } as CSSProperties}>
        <button
          type="button"
          data-sfx="open"
          data-sfx-hover
          onClick={onClick}
          className={`menu-button group flex w-full items-center gap-4 rounded-2xl border text-left backdrop-blur-md ${
            primary
              ? 'h-[72px] border-accent/60 bg-gradient-to-r from-accent/90 via-[#7a68f5]/90 to-[#5f4de0]/90 px-5 text-white shadow-[0_14px_40px_-14px_rgb(139_123_255/0.9)] hover:border-white/40 hover:shadow-[0_20px_50px_-12px_rgb(139_123_255/1)]'
              : `${compact ? 'h-14 px-4' : 'h-[60px] px-5'} border-line/80 bg-panel/70 text-ink shadow-[0_10px_30px_-18px_rgb(0_0_0/0.9)] hover:border-accent/60 hover:bg-panel2/80 hover:shadow-[0_14px_36px_-16px_rgb(139_123_255/0.55)]`
          }`}
        >
          <span
            className={`flex shrink-0 items-center justify-center rounded-xl transition-transform duration-300 ease-[var(--ease-spring)] group-hover:scale-110 ${
              primary ? 'h-11 w-11 bg-white/15' : compact ? 'h-8 w-8 bg-accent/12 text-accent' : 'h-9 w-9 bg-accent/12 text-accent'
            }`}
          >
            <Icon name={icon} className={primary ? 'h-6 w-6' : 'h-[18px] w-[18px]'} />
          </span>
          <span className="min-w-0 flex-1">
            <span className={`block font-semibold ${primary ? 'text-lg' : compact ? 'text-sm' : 'text-[15px]'}`}>{label}</span>
            {detail && <span className={`block truncate text-xs ${primary ? 'text-white/75' : 'text-muted'}`}>{detail}</span>}
          </span>
          {badge}
          <Icon
            name="chevron"
            className={`h-4 w-4 shrink-0 -translate-x-1 opacity-0 transition-all duration-300 group-hover:translate-x-0 group-hover:opacity-70 ${compact ? 'hidden' : ''}`}
          />
        </button>
      </div>
    </div>
  )
}
