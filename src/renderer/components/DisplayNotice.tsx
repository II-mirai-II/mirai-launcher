import { useEffect, useRef, type ReactNode } from 'react'
import type { DisplayNotice as Notice } from '@shared/display'
import type { MessageKey, Params } from '@shared/i18n'
import { useT } from '../i18n'

const TECH = { gsync: 'G-Sync', freesync: 'FreeSync' } as const

/** Passo a passo para ligar, com os nomes que o painel de cada fabricante usa. */
const STEPS: Record<Notice['tech'], MessageKey[]> = {
  gsync: ['vrr.gsyncStep1', 'vrr.gsyncStep2', 'vrr.gsyncStep3', 'vrr.gsyncStep4'],
  freesync: ['vrr.freesyncStep1', 'vrr.freesyncStep2', 'vrr.freesyncStep3']
}

function Change({ title, children }: { title: string; children: ReactNode }) {
  return (
    <li className="rounded-lg border border-line/70 bg-bg/60 px-4 py-2.5">
      <strong className="block font-semibold text-ink">{title}</strong>
      <span className="mt-0.5 block text-muted">{children}</span>
    </li>
  )
}

/**
 * Janela do menu sobre o G-Sync/FreeSync: ligado (o que o launcher ajustou no jogo) ou desligado (como ligar). Só fecha
 * no X, de propósito: Esc e clique fora não contam, para o aviso não sumir sem ser lido.
 */
export function DisplayNotice({ notice, onClose }: { notice: Notice; onClose: () => void }) {
  const translate = useT()
  // Hífen que não quebra: "G-SYNC" fica inteiro na mesma linha.
  const t = (key: MessageKey, params?: Params): string => translate(key, params).replace(/G-S/g, 'G\u2011S')
  const closeRef = useRef<HTMLButtonElement>(null)
  useEffect(() => closeRef.current?.focus(), [notice.id])

  const on = notice.kind === 'on'
  const p = {
    tech: TECH[notice.tech],
    hz: notice.hz,
    fps: notice.fps,
    monitor: notice.monitor ? `${notice.monitor}, ${notice.hz} Hz` : `${notice.hz} Hz`
  }

  return (
    <div data-screen={`vrr-${notice.kind}`} className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 px-6 py-3">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="vrr-title"
        className="animate-rise relative flex max-h-full w-full max-w-xl flex-col rounded-2xl border border-line bg-panel shadow-[0_24px_80px_-24px_rgb(0_0_0/0.95)]"
      >
        <button
          ref={closeRef}
          type="button"
          data-sfx="back"
          onClick={onClose}
          aria-label={t('vrr.close')}
          title={t('vrr.close')}
          className="absolute top-4 right-4 flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-panel2 text-ink transition-colors hover:border-accent/70 hover:bg-[#232840]"
        >
          <svg aria-hidden viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            <path d="M3 3l10 10M13 3L3 13" />
          </svg>
        </button>

        <div className="selectable overflow-y-auto p-6 text-sm leading-normal">
          <h1 id="vrr-title" className="pr-12 text-lg leading-snug font-semibold text-balance">
            {t(on ? 'vrr.onTitle' : 'vrr.offTitle', p)}
          </h1>
          <p className="mt-2 text-ink/90">{t(on ? 'vrr.onText' : 'vrr.offText', p)}</p>

          {on ? (
            <>
              <h2 className="mt-4 mb-2 font-semibold">{t('vrr.changes')}</h2>
              <ul className="space-y-2">
                <Change title={t('vrr.fpsTitle', p)}>{t('vrr.fpsText', p)}</Change>
                <Change title={t('vrr.queueTitle')}>{t('vrr.queueText')}</Change>
                {notice.fullscreen && <Change title={t('vrr.fullscreenTitle')}>{t('vrr.fullscreenText', p)}</Change>}
              </ul>
              <p className="mt-4 text-muted">{t('vrr.onKeep', p)}</p>
            </>
          ) : (
            <>
              <h2 className="mt-4 mb-2 font-semibold">{t('vrr.howTo')}</h2>
              <ol className="space-y-2">
                {STEPS[notice.tech].map((key, i) => (
                  <li key={key} className="flex gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent/20 text-xs font-semibold text-accent">{i + 1}</span>
                    <span className="text-ink/90">{t(key)}</span>
                  </li>
                ))}
              </ol>
              <p className="mt-4 rounded-lg border border-accent/40 bg-accent/10 px-4 py-2.5 text-ink">{t('vrr.offHelp')}</p>
              <p className="mt-4 text-muted">{t('vrr.offAfter', p)}</p>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
