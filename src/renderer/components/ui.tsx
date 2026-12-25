import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react'
import type { ProgressEvent } from '@shared/types'
import { useT } from '../i18n'
import { useStore } from '../store'

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost'

const buttonStyles: Record<Variant, string> = {
  primary:
    'bg-gradient-to-b from-accent to-accent-strong text-white shadow-[0_6px_20px_-8px_rgb(139_123_255/0.8)] hover:shadow-[0_10px_28px_-8px_rgb(139_123_255/0.95)] hover:brightness-110 disabled:from-panel2 disabled:to-panel2 disabled:text-muted disabled:shadow-none',
  secondary: 'bg-panel2 text-ink border border-line hover:border-accent/70 hover:bg-[#232840] disabled:text-muted disabled:hover:border-line',
  danger: 'bg-transparent text-danger border border-danger/50 hover:bg-danger/10 disabled:text-muted disabled:border-line',
  ghost: 'bg-transparent text-muted hover:text-ink hover:bg-panel2 disabled:opacity-50'
}

/** Movimento comum a todos os botões: sobe um pouco no hover e afunda ao clicar. */
const motion =
  'transition-[transform,background-color,border-color,box-shadow,color,filter] duration-200 ease-[var(--ease-out-soft)] hover:-translate-y-px active:translate-y-0 active:scale-[0.97] active:duration-75 disabled:translate-y-0 disabled:scale-100'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  busy?: boolean
}

export function Button({ variant = 'secondary', busy, className = '', disabled, children, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      disabled={disabled || busy}
      className={`inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium disabled:cursor-not-allowed ${motion} ${buttonStyles[variant]} ${className}`}
      {...rest}
    >
      {busy && <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />}
      {children}
    </button>
  )
}

export function Card({ title, subtitle, actions, children, className = '' }: { title?: string; subtitle?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-line/80 bg-panel/80 p-5 shadow-[0_10px_40px_-24px_rgb(0_0_0/0.9)] backdrop-blur-md ${className}`}>
      {(title || subtitle || actions) && (
        <header className="mb-4 flex items-start justify-between gap-4">
          <div>
            {title && <h2 className="text-base font-semibold">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-sm text-muted">{subtitle}</p>}
          </div>
          {actions && <div className="flex shrink-0 gap-2">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  )
}

/** Botão de voltar ao menu inicial, ou a `onBack` numa tela interna (Esc faz o mesmo). */
export function BackButton({ onBack, title }: { onBack?: () => void; title?: string }) {
  const setPage = useStore((s) => s.setPage)
  const t = useT()
  return (
    <button
      type="button"
      data-sfx="back"
      onClick={onBack ?? (() => setPage('home'))}
      title={title ?? t('nav.backToMenu')}
      className="group inline-flex h-10 shrink-0 items-center gap-2 rounded-full border border-line bg-panel/80 pr-4 pl-3 text-sm text-muted backdrop-blur-md transition-all duration-200 ease-[var(--ease-out-soft)] hover:-translate-x-0.5 hover:border-accent/60 hover:text-ink active:scale-95"
    >
      <span className="text-base transition-transform duration-200 group-hover:-translate-x-0.5">←</span>
      {t('nav.back')}
    </button>
  )
}

interface PageHeaderProps {
  title: string
  description?: ReactNode
  actions?: ReactNode
  /** Tela interna: para onde o Voltar leva, e o texto dele ao passar o mouse. */
  onBack?: () => void
  backTitle?: string
}

export function PageHeader({ title, description, actions, onBack, backTitle }: PageHeaderProps) {
  return (
    <div className="mb-7 flex items-start gap-5">
      <BackButton onBack={onBack} title={backTitle} />
      <div className="min-w-0 flex-1 pt-0.5">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 gap-2 pt-1">{actions}</div>}
    </div>
  )
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-muted">{label}</span>
      {children}
      {hint && <span className="mt-1.5 block text-xs text-muted">{hint}</span>}
    </label>
  )
}

const inputBase = 'w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink placeholder:text-muted/60 focus:border-accent disabled:opacity-50'

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input type="text" spellCheck={false} {...props} className={`${inputBase} ${props.className ?? ''}`} />
}

export function Select({ children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...rest} className={`${inputBase} ${rest.className ?? ''}`}>
      {children}
    </select>
  )
}

export function Badge({ tone = 'neutral', children }: { tone?: 'neutral' | 'ok' | 'warn' | 'danger' | 'accent'; children: ReactNode }) {
  const tones = {
    neutral: 'bg-panel2 text-muted',
    ok: 'bg-ok/15 text-ok',
    warn: 'bg-warn/15 text-warn',
    danger: 'bg-danger/15 text-danger',
    accent: 'bg-accent/20 text-accent'
  }
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${tones[tone]}`}>{children}</span>
}

export function Banner({ tone = 'info', children, action }: { tone?: 'info' | 'warn' | 'danger'; children: ReactNode; action?: ReactNode }) {
  const tones = {
    info: 'border-accent/40 bg-accent/10',
    warn: 'border-warn/40 bg-warn/10',
    danger: 'border-danger/40 bg-danger/10'
  }
  return (
    <div className={`animate-rise mb-4 flex items-center justify-between gap-4 rounded-xl border px-4 py-3 text-sm backdrop-blur-md ${tones[tone]}`}>
      <div>{children}</div>
      {action}
    </div>
  )
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (value: boolean) => void; label: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-3 text-sm">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span
        aria-hidden
        className="relative h-5 w-9 shrink-0 rounded-full bg-line transition-colors duration-200 peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent after:absolute after:top-0.5 after:left-0.5 after:h-4 after:w-4 after:rounded-full after:bg-white after:shadow-md after:transition-transform after:duration-300 after:ease-[var(--ease-spring)] peer-checked:after:translate-x-4"
      />
      {label}
    </label>
  )
}

function formatBytes(n: number): string {
  if (n >= 1048576) return `${(n / 1048576).toFixed(1)} MB`
  if (n >= 1024) return `${(n / 1024).toFixed(0)} KB`
  return `${n} B`
}

/** Barra de progresso de uma tarefa longa vinda do processo principal. */
export function TaskProgress({ event }: { event?: ProgressEvent }) {
  if (!event) return null
  const failed = Boolean(event.error)
  const determinate = event.total > 0 && !event.done
  const pct = event.done ? 100 : determinate ? Math.min(100, (event.current / event.total) * 100) : 0
  // Downloads em bytes (valores grandes) mostram tamanho; contagens pequenas mostram n/total.
  const counter = determinate ? (event.total > 100_000 ? `${formatBytes(event.current)} / ${formatBytes(event.total)}` : `${event.current} / ${event.total}`) : ''

  return (
    <div className="rounded-lg border border-line bg-bg p-3">
      <div className="mb-2 flex items-center justify-between gap-3 text-xs">
        <span className={`truncate ${failed ? 'text-danger' : 'text-ink'}`}>{event.message}</span>
        <span className="shrink-0 text-muted">{counter}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-panel2">
        <div
          className={`h-full rounded-full transition-all ${failed ? 'bg-danger' : 'bg-accent'} ${!determinate && !event.done ? 'w-1/3 animate-pulse' : ''}`}
          style={determinate || event.done ? { width: `${pct}%` } : undefined}
        />
      </div>
    </div>
  )
}
