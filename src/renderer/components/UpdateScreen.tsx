import { useEffect, useState, type ReactNode } from 'react'
import { releaseNotesUrl } from '@shared/update-flow'
import { useT } from '../i18n'
import { attempt, useStore } from '../store'
import { Button, TaskProgress } from './ui'

const mb = (bytes = 0): string => (bytes / 1024 / 1024).toFixed(1)
/** Depois de quanto tempo a tela de abertura oferece "Continuar sem esperar". */
const OFFER_CONTINUE_MS = 5000

const panel = 'w-full max-w-md rounded-2xl border border-line/80 bg-panel/90 p-7 text-center shadow-[0_16px_60px_-24px_rgb(0_0_0/0.9)] backdrop-blur-md'

type Tone = 'busy' | 'ok' | 'found' | 'quiet'

function StatusRow({ label, tone, text }: { label: string; tone: Tone; text: string }) {
  const mark: Record<Tone, ReactNode> = {
    busy: <span className="h-3 w-3 animate-spin rounded-full border-2 border-accent border-t-transparent" />,
    ok: <span className="text-ok">✓</span>,
    found: <span className="h-2 w-2 rounded-full bg-accent shadow-[0_0_8px_var(--color-accent)]" />,
    quiet: <span className="text-muted">–</span>
  }
  return (
    <div className="flex items-center justify-between gap-6 py-1">
      <span className="text-ink/90">{label}</span>
      <span className={`flex items-center gap-2 ${tone === 'found' ? 'text-accent' : 'text-muted'}`}>
        {text}
        <span className="flex w-3 justify-center">{mark[tone]}</span>
      </span>
    </div>
  )
}

/** Abertura: "Procurando atualizações", com uma linha para o launcher e outra para o modpack. */
export function StartupScreen() {
  const update = useStore((s) => s.update)
  const packCheck = useStore((s) => s.packCheck)
  const packFailed = useStore((s) => s.packCheckFailed)
  const packChecking = useStore((s) => s.packChecking)
  const packCheckedAt = useStore((s) => s.packCheckedAt)
  const repo = useStore((s) => s.config?.modpack.repo)
  const loaded = useStore((s) => s.config !== null)
  const continueStartup = useStore((s) => s.continueStartup)
  const t = useT()
  const [offerContinue, setOfferContinue] = useState(false)

  useEffect(() => {
    const timer = setTimeout(() => setOfferContinue(true), OFFER_CONTINUE_MS)
    return () => clearTimeout(timer)
  }, [])

  const launcher = ((): { tone: Tone; text: string } | null => {
    switch (update?.phase) {
      case 'disabled':
        return null
      case 'none':
        return { tone: 'ok', text: t('startup.current', { version: update.current }) }
      case 'downloading':
      case 'ready':
      case 'installing':
        return { tone: 'found', text: t('startup.found', { version: update.version ?? '' }) }
      case 'error':
        return { tone: 'quiet', text: t('startup.noAnswer') }
      default:
        return { tone: 'busy', text: t('startup.searching') }
    }
  })()

  const pack = ((): { tone: Tone; text: string } | null => {
    if (!loaded || !repo) return null
    if (packChecking || packCheckedAt === 0) return { tone: 'busy', text: t('startup.searching') }
    if (packFailed || !packCheck) return { tone: 'quiet', text: t('startup.noAnswer') }
    if (packCheck.updateAvailable) return { tone: 'found', text: t('startup.found', { version: packCheck.remote.version }) }
    return { tone: 'ok', text: t('startup.current', { version: packCheck.installedVersion ?? packCheck.remote.version }) }
  })()

  return (
    <div data-screen="checando" className="flex h-full flex-col items-center justify-center gap-5 text-sm">
      <div className="flex items-center gap-3 text-muted">
        <span className="h-5 w-5 animate-spin rounded-full border-2 border-accent border-t-transparent" />
        {t('update.checking')}
      </div>
      {(launcher || pack) && (
        <div className="w-72 rounded-xl border border-line/60 bg-panel/60 px-4 py-2 text-xs">
          {launcher && <StatusRow label={t('startup.launcher')} {...launcher} />}
          {pack && <StatusRow label={packCheck?.remote.name ?? t('startup.pack')} {...pack} />}
        </div>
      )}
      <button
        type="button"
        onClick={continueStartup}
        className={`text-xs text-muted underline-offset-2 transition-opacity duration-500 hover:text-ink hover:underline ${offerContinue ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
      >
        {t('startup.continue')}
      </button>
    </div>
  )
}

/**
 * Tela cheia da atualização do launcher: baixando a versão achada ao abrir, chamando o instalador (com o aviso da
 * permissão do Windows quando é instalação para todos) ou, se o Windows negou, as opções de tentar de novo ou depois.
 */
export function UpdateScreen() {
  const update = useStore((s) => s.update)!
  const skip = useStore((s) => s.skipUpdate)
  const t = useT()

  if (update.phase === 'ready') {
    const declined = update.installIssue === 'declined'
    return (
      <div data-screen="launcher-negado" className="relative z-40 flex h-full items-center justify-center px-6">
        <div className={panel}>
          <h1 className="text-lg font-semibold">{declined ? t('update.declinedTitle') : t('update.failedBar', { version: update.version ?? '' })}</h1>
          {declined && <p className="mt-2 text-sm text-muted">{t('update.declinedText', { version: update.version ?? '' })}</p>}
          <div className="mt-6 flex justify-center gap-3">
            <Button variant="primary" onClick={() => void attempt(() => window.mirai.invoke('update:install'))}>
              {t('update.retry')}
            </Button>
            <Button onClick={skip}>{t('update.later')}</Button>
          </div>
        </div>
      </div>
    )
  }

  const installing = update.phase === 'installing'
  const percent = installing ? 100 : Math.max(0, Math.min(100, update.percent ?? 0))

  return (
    <div data-screen={installing ? 'launcher-instalando' : 'launcher-baixando'} className="relative z-40 flex h-full items-center justify-center px-6">
      <div className={panel}>
        <h1 className="text-lg font-semibold">{installing ? t('update.installingTitle', { version: update.version ?? '' }) : t('update.updating')}</h1>
        <p className="mt-1 text-sm text-muted">
          {update.current} → <span className="text-ink">{update.version ?? '...'}</span>
        </p>
        <div className="mt-6 h-2 overflow-hidden rounded-full bg-panel2">
          <div
            className={`h-full rounded-full bg-gradient-to-r from-accent to-accent-strong transition-[width] duration-300 ${installing ? 'animate-pulse' : ''}`}
            style={{ width: `${percent}%` }}
          />
        </div>
        <p className="mt-2 text-xs text-muted">
          {installing
            ? update.elevating
              ? t('update.waitingUac')
              : t('update.installing')
            : update.total
              ? `${t('update.progress', { done: mb(update.transferred), total: mb(update.total) })}${update.bytesPerSecond ? ` · ${mb(update.bytesPerSecond)} MB/s` : ''}`
              : t('update.starting')}
        </p>
        {installing && update.perMachine && (
          <p className="mt-4 rounded-lg border border-accent/40 bg-accent/10 px-3 py-2 text-sm text-accent">{t('update.uacHint')}</p>
        )}
        {!installing && update.installIssue === 'failed' && <p className="mt-3 text-xs text-warn">{t('update.previousFailed')}</p>}
        {!installing && (
          <button type="button" onClick={skip} className="mt-6 text-xs text-muted underline-offset-2 hover:text-ink hover:underline">
            {t('update.skip')}
          </button>
        )}
      </div>
    </div>
  )
}

/** Tela cheia enquanto o modpack é atualizado na abertura, antes do menu. */
export function PackUpdateScreen() {
  const pack = useStore((s) => s.packCheck)
  const task = useStore((s) => s.tasks.modpack)
  const t = useT()

  return (
    <div data-screen="pack" className="relative z-40 flex h-full items-center justify-center px-6">
      <div className={panel}>
        <h1 className="text-lg font-semibold">{t('update.packUpdating', { name: pack?.remote.name ?? '' })}</h1>
        {pack?.installedVersion && (
          <p className="mt-1 text-sm text-muted">
            {pack.installedVersion} → <span className="text-ink">{pack.remote.version}</span>
          </p>
        )}
        <div className="mt-6 text-left">{task ? <TaskProgress event={task} /> : <p className="text-center text-xs text-muted">{t('update.packStarting')}</p>}</div>
      </div>
    </div>
  )
}

const bar =
  'fixed bottom-5 left-5 z-50 flex max-w-[min(90vw,560px)] items-center gap-3 rounded-xl border border-line/80 bg-panel2/90 py-2.5 pr-2.5 pl-4 text-sm shadow-[0_16px_40px_-16px_rgb(0_0_0/0.9)] backdrop-blur-md'

/**
 * Aviso no canto do menu sobre o launcher: baixando uma versão achada com o launcher aberto, pronta para
 * "Atualizar agora" (ou a próxima abertura), uma tentativa que não foi, ou "atualizado" logo depois de atualizar.
 */
export function UpdateBar() {
  const update = useStore((s) => s.update)
  const gameRunning = useStore((s) => s.game.running)
  const t = useT()
  const [appliedHidden, setAppliedHidden] = useState(false)
  const applied = update?.applied

  useEffect(() => {
    if (!applied) return
    const timer = setTimeout(() => setAppliedHidden(true), 20_000)
    return () => clearTimeout(timer)
  }, [applied])

  if (!update) return null

  if (update.phase === 'downloading') {
    return (
      <div className={`${bar} pr-4`}>
        <span className="h-3 w-3 shrink-0 animate-spin rounded-full border-2 border-accent border-t-transparent" />
        <span>{t('update.downloadingBar', { version: update.version ?? '', percent: Math.round(update.percent ?? 0) })}</span>
      </div>
    )
  }

  if (update.phase === 'ready') {
    const issue = update.installIssue
    const message = issue === 'declined' ? 'update.declinedBar' : issue === 'failed' ? 'update.failedBar' : 'update.readyBar'
    return (
      <div className={bar}>
        <span className="min-w-0">
          <span className="block">{t.rich(message, { version: <strong>{update.version}</strong> })}</span>
          {!issue && !update.manualOnly && <span className="block text-xs text-muted">{t('update.readyHint')}</span>}
        </span>
        <Button
          variant="primary"
          disabled={gameRunning}
          title={gameRunning ? t('update.closeGameFirst') : undefined}
          onClick={() => void attempt(() => window.mirai.invoke('update:install'))}
          className="shrink-0 px-3 py-1.5"
        >
          {issue ? t('update.retry') : t('update.updateNow')}
        </Button>
      </div>
    )
  }

  if (applied && !appliedHidden) {
    return (
      <div className={bar}>
        <span className="text-ok">✓</span>
        <span>{t.rich('update.appliedBar', { version: <strong>{applied.to}</strong> })}</span>
        <Button variant="ghost" onClick={() => void attempt(() => window.mirai.invoke('app:openExternal', releaseNotesUrl(applied.to)))} className="shrink-0 px-3 py-1.5">
          {t('update.whatsNew')}
        </Button>
        <button type="button" onClick={() => setAppliedHidden(true)} className="px-1.5 text-muted hover:text-ink" aria-label="OK">
          ×
        </button>
      </div>
    )
  }

  return null
}
