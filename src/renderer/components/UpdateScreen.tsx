import { useT } from '../i18n'
import { attempt, useStore } from '../store'
import { Button, TaskProgress } from './ui'

const mb = (bytes = 0): string => (bytes / 1024 / 1024).toFixed(1)

/** Tela cheia enquanto o launcher baixa e instala a versão nova encontrada ao abrir. */
export function UpdateScreen() {
  const update = useStore((s) => s.update)!
  const skip = useStore((s) => s.skipUpdate)
  const t = useT()
  const installing = update.phase === 'installing'
  const percent = installing ? 100 : Math.max(0, Math.min(100, update.percent ?? 0))

  return (
    <div className="relative z-40 flex h-full items-center justify-center px-6">
      <div className="w-full max-w-md rounded-2xl border border-line/80 bg-panel/90 p-7 text-center shadow-[0_16px_60px_-24px_rgb(0_0_0/0.9)] backdrop-blur-md">
        <h1 className="text-lg font-semibold">{installing ? t('update.reopening') : t('update.updating')}</h1>
        <p className="mt-1 text-sm text-muted">
          {update.current} → <span className="text-ink">{update.version ?? '...'}</span>
        </p>
        <div className="mt-6 h-2 overflow-hidden rounded-full bg-panel2">
          <div className="h-full rounded-full bg-gradient-to-r from-accent to-accent-strong transition-[width] duration-300" style={{ width: `${percent}%` }} />
        </div>
        <p className="mt-2 text-xs text-muted">
          {installing
            ? t('update.installing')
            : update.total
              ? `${t('update.progress', { done: mb(update.transferred), total: mb(update.total) })}${update.bytesPerSecond ? ` · ${mb(update.bytesPerSecond)} MB/s` : ''}`
              : t('update.starting')}
        </p>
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
    <div className="relative z-40 flex h-full items-center justify-center px-6">
      <div className="w-full max-w-md rounded-2xl border border-line/80 bg-panel/90 p-7 text-center shadow-[0_16px_60px_-24px_rgb(0_0_0/0.9)] backdrop-blur-md">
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

/** Aviso discreto quando a versão nova foi baixada com o launcher em uso: entra ao fechar ou agora. */
export function UpdateReadyBar() {
  const update = useStore((s) => s.update)
  const gameRunning = useStore((s) => s.game.running)
  const t = useT()
  if (update?.phase !== 'ready') return null
  return (
    <div className="fixed bottom-5 left-5 z-50 flex max-w-[90vw] items-center gap-3 rounded-xl border border-line/80 bg-panel2/90 py-2.5 pr-2.5 pl-4 text-sm shadow-[0_16px_40px_-16px_rgb(0_0_0/0.9)] backdrop-blur-md">
      <span>{t.rich('update.readyBar', { version: <strong>{update.version}</strong> })}</span>
      <Button
        variant="primary"
        disabled={gameRunning}
        title={gameRunning ? t('update.closeGameFirst') : undefined}
        onClick={() => void attempt(() => window.mirai.invoke('update:install'))}
        className="px-3 py-1.5"
      >
        {t('update.restartNow')}
      </Button>
    </div>
  )
}
