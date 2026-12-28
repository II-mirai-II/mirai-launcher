import { useEffect, useRef, useState, type FormEvent } from 'react'
import { MAX_CRASH_MESSAGE, type CrashFileKind, type CrashInfo, type CrashPackage, type CrashReason } from '@shared/crash'
import type { MessageKey } from '@shared/i18n'
import { useT } from '../i18n'
import { sfx } from '../sound'
import { attempt } from '../store'
import { Button } from './ui'

const REASONS: Record<CrashReason, MessageKey> = {
  game: 'game.outOfMemory',
  system: 'game.systemOutOfMemory',
  driver: 'crash.driver',
  report: 'crash.report',
  unknown: 'crash.unknown'
}
const FILES: Record<CrashFileKind, MessageKey> = {
  report: 'crash.fileReport',
  log: 'crash.fileLog',
  graphics: 'crash.fileGraphics',
  summary: 'crash.fileSummary'
}
const ORDER: CrashFileKind[] = ['report', 'log', 'graphics', 'summary']

/** ask: o que houve. ready: tudo anexado, falta o Enter. sent e manual: entregue, ou o arquivo copiado para o Discord. */
type Step = 'ask' | 'ready' | 'sent' | 'manual'

/** O jogo fechou por causa de um erro: diz o motivo e manda os registros para quem cuida do modpack. */
export function CrashDialog({ crash, onClose }: { crash: CrashInfo; onClose: () => void }) {
  const t = useT()
  const ref = useRef<HTMLDialogElement>(null)
  const [step, setStep] = useState<Step>('ask')
  const [files, setFiles] = useState<CrashPackage | null>(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  // Sem foco em botão nenhum: quem estava digitando no chat quando o jogo fechou não manda nada com um Enter perdido.
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    dialog.showModal()
    dialog.focus()
    return () => dialog.close()
  }, [])

  const work = async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true)
    const result = await attempt(fn)
    setBusy(false)
    return result
  }

  const prepare = async (): Promise<void> => {
    const ready = await work(() => window.mirai.invoke('crash:prepare'))
    if (!ready) return
    setFiles(ready)
    setStep('ready')
  }

  const send = async (e?: FormEvent): Promise<void> => {
    e?.preventDefault()
    if (busy) return
    const delivery = await work(() => window.mirai.invoke('crash:send', { message }))
    if (!delivery) return
    setStep(delivery.via === 'server' ? 'sent' : 'manual')
    if (delivery.via === 'server') sfx.success()
  }

  const showFiles = (): void => void attempt(() => window.mirai.invoke('crash:files'))
  const TITLES: Record<Step, MessageKey> = { ask: 'crash.title', ready: 'crash.readyTitle', sent: 'crash.sentTitle', manual: 'crash.manualTitle' }

  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      data-screen={`erro-${step}`}
      aria-labelledby="crash-title"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.preventDefault()
        if (!busy) onClose()
      }}
      onCancel={(e) => {
        // O Esc tratado pelo navegador (foco fora dos campos) só esconderia a janela, sem o launcher saber.
        e.preventDefault()
        if (!busy) onClose()
      }}
      className="animate-rise m-auto w-full max-w-xl rounded-2xl border border-line bg-panel p-6 text-sm leading-normal text-ink outline-none! shadow-[0_24px_80px_-24px_rgb(0_0_0/0.95)] backdrop:bg-black/60"
    >
      <h1 id="crash-title" className="text-lg leading-snug font-semibold text-balance">
        {t(TITLES[step])}
      </h1>

      {step === 'ask' && (
        <>
          <p className="mt-2 text-muted">{t(REASONS[crash.reason])}</p>
          {crash.detail && <p className="selectable mt-4 max-h-24 overflow-y-auto rounded-lg border border-line bg-bg px-3 py-2 font-mono text-xs break-words text-muted">{crash.detail}</p>}
          <p className="mt-4">{t(crash.canSend ? 'crash.ask' : 'crash.askFiles')}</p>
          <div className="mt-6 flex flex-wrap justify-end gap-3">
            <Button variant="ghost" data-sfx="back" onClick={onClose}>
              {t('crash.close')}
            </Button>
            {crash.canSend ? (
              <Button variant="primary" busy={busy} onClick={() => void prepare()}>
                {t('crash.send')}
              </Button>
            ) : (
              <Button onClick={showFiles}>{t('crash.showFiles')}</Button>
            )}
          </div>
        </>
      )}

      {step === 'ready' && (
        <form onSubmit={(e) => void send(e)}>
          <p className="mt-2 text-muted">{t('crash.readyText', { size: size(files?.bytes ?? 0) })}</p>
          <ul className="mt-3 grid gap-1.5">
            {ORDER.filter((kind) => files?.kinds.includes(kind)).map((kind) => (
              <li key={kind} className="flex items-baseline gap-2.5">
                <span aria-hidden className="text-ok">
                  ✓
                </span>
                {t(FILES[kind])}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted">{t('crash.privacy')}</p>
          <label className="mt-5 block">
            <span className="mb-1.5 block font-medium">{t('crash.message')}</span>
            <textarea
              autoFocus
              rows={2}
              maxLength={MAX_CRASH_MESSAGE}
              value={message}
              disabled={busy}
              placeholder={t('crash.messageHint')}
              onChange={(e) => setMessage(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) void send(e)
              }}
              className="w-full resize-none rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink placeholder:text-muted/60 focus:border-accent disabled:opacity-50"
            />
          </label>
          <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
            <Button variant="ghost" className="mr-auto" disabled={busy} onClick={showFiles}>
              {t('crash.showFiles')}
            </Button>
            <Button variant="ghost" data-sfx="back" disabled={busy} onClick={onClose}>
              {t('crash.cancel')}
            </Button>
            <Button type="submit" variant="primary" busy={busy}>
              {t(busy ? 'crash.sending' : 'crash.sendNow')}
            </Button>
          </div>
        </form>
      )}

      {step === 'sent' && (
        <>
          <p role="status" className="mt-2 text-muted">
            {t('crash.sentText')}
          </p>
          <div className="mt-6 flex justify-end">
            <Button autoFocus variant="primary" data-sfx="back" onClick={onClose}>
              {t('crash.close')}
            </Button>
          </div>
        </>
      )}

      {step === 'manual' && (
        <>
          <p className="mt-2 text-muted">{t('crash.manualText')}</p>
          <ol className="mt-3 grid list-decimal gap-1.5 pl-5">
            <li>{t('crash.manual1')}</li>
            <li>{t('crash.manual2')}</li>
            <li>{t('crash.manual3')}</li>
          </ol>
          <div className="mt-6 flex flex-wrap justify-end gap-3">
            <Button variant="ghost" className="mr-auto" onClick={showFiles}>
              {t('crash.showFiles')}
            </Button>
            <Button variant="ghost" data-sfx="back" onClick={onClose}>
              {t('crash.close')}
            </Button>
            <Button variant="primary" onClick={() => void attempt(() => window.mirai.invoke('crash:chat'))}>
              {t('crash.openChat')}
            </Button>
          </div>
        </>
      )}
    </dialog>
  )
}

const size = (bytes: number): string => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)
