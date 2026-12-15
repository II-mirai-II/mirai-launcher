import { useEffect, useRef, useState } from 'react'
import { LANGUAGE_LABELS, LANGUAGE_SHORT, LANGUAGES, type Language } from '@shared/i18n'
import { useT } from '../i18n'
import { useStore } from '../store'
import { Icon } from './Icon'

/** Botão de idioma (globo + sigla) com a lista de idiomas. Fica no menu principal e nas boas-vindas. */
export function LanguageSwitcher({ className = '', style }: { className?: string; style?: React.CSSProperties }) {
  const t = useT()
  const saveConfig = useStore((s) => s.saveConfig)
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent): void => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    // Esc fecha a lista sem voltar de página (o App volta ao menu com Esc).
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      setOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [open])

  const choose = (lang: Language): void => {
    setOpen(false)
    if (lang !== t.lang) void saveConfig({ language: lang })
  }

  return (
    <div ref={box} className={`relative ${className}`} style={style}>
      <button
        type="button"
        data-sfx="open"
        data-sfx-hover
        onClick={() => setOpen((v) => !v)}
        title={t('language.choose')}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="menu-button group flex h-11 items-center gap-2 rounded-full border border-line/80 bg-panel/70 px-3.5 text-sm text-muted backdrop-blur-md hover:border-accent/60 hover:text-ink"
      >
        <Icon name="globe" className="h-[18px] w-[18px] transition-transform duration-500 ease-[var(--ease-spring)] group-hover:rotate-[20deg]" />
        {LANGUAGE_SHORT[t.lang]}
      </button>
      {open && (
        <ul
          role="listbox"
          aria-label={t('language.choose')}
          className="animate-page absolute right-0 z-30 mt-2 min-w-40 overflow-hidden rounded-xl border border-line/80 bg-panel2/95 py-1 shadow-[0_16px_40px_-16px_rgb(0_0_0/0.9)] backdrop-blur-md"
        >
          {LANGUAGES.map((lang) => (
            <li key={lang}>
              <button
                type="button"
                role="option"
                aria-selected={lang === t.lang}
                data-sfx="click"
                onClick={() => choose(lang)}
                className={`flex w-full items-center justify-between gap-4 px-4 py-2 text-left text-sm transition-colors hover:bg-accent/15 ${lang === t.lang ? 'text-ink' : 'text-muted'}`}
              >
                {LANGUAGE_LABELS[lang]}
                <span className={`text-xs ${lang === t.lang ? 'text-accent' : 'text-muted/60'}`}>{LANGUAGE_SHORT[lang]}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
