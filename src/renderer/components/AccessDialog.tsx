import { useEffect, useRef, useState } from 'react'
import type { ServerAccess } from '@shared/types'
import { useT } from '../i18n'
import { sfx } from '../sound'
import { Button } from './ui'

/** De quanto em quanto tempo o launcher pergunta se o jogador já foi liberado. */
const POLL_MS = 8000

interface Props {
  nick: string
  access: ServerAccess
  /** Já liberado: começa o Jogar de novo. */
  onPlay: () => void
  /** Troca para o nick que está liberado e joga. */
  onUseNick: (nick: string) => void
  /** Abre o jogo no menu, sem entrar no servidor. */
  onOpenAnyway: () => void
  onClose: () => void
}

/**
 * Está tudo pronto e só falta a liberação na whitelist do servidor. Fica aberto perguntando, e vira "liberado" na hora.
 * Se o nick já está liberado com outras maiúsculas, oferece trocar para ele.
 */
export function AccessDialog({ nick, access, onPlay, onUseNick, onOpenAnyway, onClose }: Props) {
  const t = useT()
  const ref = useRef<HTMLDialogElement>(null)
  const [current, setCurrent] = useState(access)
  const { allowedAs } = current
  const released = current.status === 'allowed'
  const waiting = !released && !allowedAs

  // <dialog> modal do navegador: prende o foco e deixa o resto da tela inerte.
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    dialog.showModal()
    // Sem botão principal, o foco fica na janela: no "Fechar", um Enter sem querer desistiria da espera.
    ;(dialog.querySelector<HTMLElement>('[data-main]') ?? dialog).focus()
    return () => dialog.close()
  }, [])

  useEffect(() => {
    if (!waiting) return
    const timer = setInterval(() => {
      void window.mirai
        .invoke('game:access')
        .then((next) => {
          if (next.status !== 'unknown') setCurrent(next) // sem resposta (servidor dormindo, internet): segue esperando
        })
        .catch(() => undefined)
    }, POLL_MS)
    return () => clearInterval(timer)
  }, [waiting])

  useEffect(() => {
    if (!released) return
    sfx.success()
    void window.mirai.invoke('app:attention').catch(() => undefined)
  }, [released])

  const strong = (text: string) => <strong className="font-semibold text-ink">{text}</strong>

  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      data-screen={released ? 'acesso-liberado' : allowedAs ? 'acesso-maiusculas' : 'acesso-esperando'}
      aria-labelledby="access-title"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.preventDefault() // senão o Esc também voltaria ao menu inicial
        onClose()
      }}
      className="animate-rise m-auto w-full max-w-lg rounded-2xl border border-line bg-panel p-6 text-sm leading-normal text-ink outline-none! shadow-[0_24px_80px_-24px_rgb(0_0_0/0.95)] backdrop:bg-black/60"
    >
      <h1 id="access-title" className="text-lg leading-snug font-semibold text-balance">
        {t(released ? 'access.releasedTitle' : allowedAs ? 'access.caseTitle' : 'access.title')}
      </h1>
      <p className="mt-2 text-muted">
        {released
          ? t.rich('access.releasedText', { nick: strong(nick) })
          : allowedAs
            ? t.rich('access.caseText', { nick: strong(nick), allowed: strong(allowedAs) })
            : t.rich('access.text', { nick: strong(nick) })}
      </p>
      {waiting && (
        <p role="status" className="mt-4 flex items-center gap-3 rounded-lg border border-accent/40 bg-accent/10 px-4 py-3">
          <span aria-hidden className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-accent border-t-transparent" />
          {t('access.waiting')}
        </p>
      )}
      <div className="mt-6 flex flex-wrap justify-end gap-3">
        <Button variant="ghost" data-sfx="back" onClick={onClose}>
          {t('access.close')}
        </Button>
        {waiting && (
          <Button data-sfx="play" onClick={onOpenAnyway}>
            {t('access.openAnyway')}
          </Button>
        )}
        {released && (
          <Button autoFocus variant="primary" data-sfx="play" onClick={onPlay}>
            {t('nav.play')}
          </Button>
        )}
        {!released && allowedAs && (
          <Button data-main variant="primary" data-sfx="play" onClick={() => onUseNick(allowedAs)}>
            {t('access.useNick', { nick: allowedAs })}
          </Button>
        )}
      </div>
    </dialog>
  )
}
