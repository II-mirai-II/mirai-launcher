import { useEffect, useRef, useState } from 'react'
import { isPresetModpack, PRESET } from '@shared/preset'
import type { ServerAccess } from '@shared/types'
import { AccessDialog } from '../components/AccessDialog'
import { Badge, Banner, Button, Card, PageHeader, Select, TaskProgress, Toggle } from '../components/ui'
import { useT } from '../i18n'
import { attempt, useStore } from '../store'

/** Quanto o Jogar espera a checagem do modpack antes de abrir com a versão instalada. */
const PLAY_PACK_CHECK_MS = 15_000

export function Play() {
  const config = useStore((s) => s.config)!
  const instances = useStore((s) => s.instances)
  const java = useStore((s) => s.java)
  const javaReady = useStore((s) => s.javaReady)
  const game = useStore((s) => s.game)
  const logs = useStore((s) => s.logs)
  const tasks = useStore((s) => s.tasks)
  const packCheck = useStore((s) => s.packCheck)
  const defaultMajor = useStore((s) => s.appInfo?.defaultJavaMajor ?? 25)
  const saveConfig = useStore((s) => s.saveConfig)
  const installPack = useStore((s) => s.installPack)
  const checkPack = useStore((s) => s.checkPack)
  const notify = useStore((s) => s.notify)
  const clearLogs = useStore((s) => s.clearLogs)
  const setPage = useStore((s) => s.setPage)
  const t = useT()

  const logRef = useRef<HTMLPreElement>(null)
  const stick = useRef(true)
  const [checkingPack, setCheckingPack] = useState(false)
  /** Só falta a liberação na whitelist: a janela de espera está aberta. */
  const [access, setAccess] = useState<ServerAccess | null>(null)

  const active = instances.find((i) => i.id === config.activeInstanceId)

  // Sem instância ativa (ou a ativa foi removida): seleciona a primeira para o botão Jogar ter alvo.
  useEffect(() => {
    if (!active && instances.length > 0 && !game.running) void saveConfig({ activeInstanceId: instances[0].id })
  }, [active, instances, game.running, saveConfig])

  // Com o modpack do grupo (preset), o botão Jogar instala/atualiza o pack quando preciso e já entra no servidor.
  const groupPack = isPresetModpack(PRESET, config.modpack.repo) ? PRESET : null
  const onPack = groupPack !== null && (!active || active.origin === 'modpack')
  const packAction: 'install' | 'update' | null = !onPack
    ? null
    : packCheck
      ? packCheck.updateAvailable
        ? packCheck.installedVersion
          ? 'update'
          : 'install'
        : null
      : active
        ? null
        : 'install'
  const groupServer = onPack && config.session.mode === 'join' ? (groupPack?.serverAddress ?? null) : null
  const joinServer = groupServer && config.joinOnPlay ? groupServer : undefined

  const launching = Boolean(tasks.launch && !tasks.launch.done)
  const installing = Boolean(tasks.version && !tasks.version.done)
  const syncing = Boolean(tasks.modpack && !tasks.modpack.done)
  const runningThis = game.running && game.instanceId === active?.id

  useEffect(() => {
    const el = logRef.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [logs])

  const onScroll = (): void => {
    const el = logRef.current
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
  }

  /** `offline`: abre no menu do jogo, sem entrar no servidor nem conferir a whitelist. */
  const play = async ({ offline = false } = {}): Promise<void> => {
    setAccess(null)
    // Pack do grupo: confere no GitHub na hora de abrir (o launcher pode estar aberto há horas e o servidor já ter
    // mudado de versão). Versão nova: atualiza antes. Sem resposta: abre com o que está instalado, avisando.
    if (onPack) {
      setCheckingPack(true)
      let fresh
      try {
        fresh = await checkPack({ timeoutMs: PLAY_PACK_CHECK_MS })
      } finally {
        setCheckingPack(false)
      }
      if (fresh === null) {
        if (!active?.installed) {
          notify('error', t('play.packCheckFailedNoPack'))
          return
        }
        notify('info', t('play.packCheckFailed'))
      } else if (fresh.updateAvailable && !(await installPack())) return
    }
    // Depois de instalar, a instância ativa passa a ser a do modpack.
    const target = useStore.getState().config?.activeInstanceId
    if (!target) return
    const missing = await attempt(() =>
      window.mirai.invoke('game:launch', { instanceId: target, joinServer: offline ? undefined : joinServer, checkAccess: groupServer !== null && !offline })
    )
    if (!missing) return
    useStore.setState((s) => ({ tasks: { ...s.tasks, launch: undefined } })) // sem "Concluído": o jogo não abriu
    setAccess(missing)
  }

  const install = async (): Promise<void> => {
    if (!active) return
    await attempt(() => window.mirai.invoke('instances:install', { id: active.id }), t('play.instanceInstalled', { name: active.name }))
    await useStore.getState().refreshInstances()
  }

  return (
    <div>
      <PageHeader title={t('nav.play')} description={t('play.description')} />

      {access && (
        <AccessDialog
          nick={config.nickname}
          access={access}
          onPlay={() => void play()}
          onUseNick={(nickname) => void saveConfig({ nickname }).then((saved) => (saved ? play() : undefined))}
          onOpenAnyway={() => void play({ offline: true })}
          onClose={() => setAccess(null)}
        />
      )}

      {javaReady && java.length === 0 && !onPack && (
        <Banner
          tone="warn"
          action={
            <Button variant="primary" data-sfx="open" onClick={() => setPage('versions')}>
              {t('play.installJava')}
            </Button>
          }
        >
          {t('play.noJava', { major: defaultMajor })}
        </Banner>
      )}

      {packCheck?.updateAvailable && !onPack && (
        <Banner
          action={
            <Button variant="primary" data-sfx="open" onClick={() => setPage('modpack')}>
              {t('play.viewModpack')}
            </Button>
          }
        >
          {packCheck.installedVersion ? t('play.packUpdate', { from: packCheck.installedVersion, to: packCheck.remote.version }) : t('play.packNotInstalled', { name: packCheck.remote.name })}
        </Banner>
      )}

      <Card className="mb-5 p-6">
        {instances.length === 0 && !groupPack ? (
          <div className="py-6 text-center">
            <p className="mb-4 text-muted">{t('play.noInstances')}</p>
            <div className="flex justify-center gap-3">
              <Button variant="primary" data-sfx="open" onClick={() => setPage('versions')}>
                {t('play.createInstance')}
              </Button>
              <Button data-sfx="open" onClick={() => setPage('modpack')}>{t('play.useModpack')}</Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-end justify-between gap-5">
            <div className="min-w-64 flex-1">
              {active || !groupPack ? (
                <>
                  <span className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-muted">{t('play.instance')}</span>
                  <Select value={config.activeInstanceId ?? ''} onChange={(e) => void saveConfig({ activeInstanceId: e.target.value || null })} disabled={game.running}>
                    {!active && <option value="">{t('play.select')}</option>}
                    {instances.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name} — MC {i.minecraft} / NeoForge {i.neoforge}
                      </option>
                    ))}
                  </Select>
                </>
              ) : (
                <>
                  <span className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-muted">{t('nav.modpack')}</span>
                  <p className="text-lg font-semibold">{packCheck?.remote.name ?? t('play.groupPack')}</p>
                </>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
                {t.rich('play.playingAs', { nick: <span className="font-medium text-ink">{config.nickname}</span> })}
                {active && !active.installed && !packAction && <Badge tone="warn">{t('play.notInstalled')}</Badge>}
                {packAction === 'install' && <Badge tone="warn">{t('play.packNotYetInstalled')}</Badge>}
                {packAction === 'update' && packCheck && (
                  <Badge tone="accent">
                    {t('play.updateBadge', { from: packCheck.installedVersion ?? '', to: packCheck.remote.version })}
                  </Badge>
                )}
                {runningThis && <Badge tone="ok">{t(game.opening ? 'play.opening' : 'play.running')}</Badge>}
              </div>
            </div>

            <div className="flex gap-3">
              {runningThis ? (
                <Button variant="danger" className="h-14 rounded-xl px-10 text-base" onClick={() => void window.mirai.invoke('game:stop')}>
                  {t('play.stopGame')}
                </Button>
              ) : packAction ? (
                <Button variant="primary" data-sfx="play" className="h-14 rounded-xl px-10 text-base" onClick={() => void play()} busy={syncing || launching || checkingPack} disabled={game.running || installing}>
                  {packAction === 'install' ? t('play.installAndPlay') : t('play.updateAndPlay')}
                </Button>
              ) : active && !active.installed ? (
                <Button variant="primary" className="h-14 rounded-xl px-10 text-base" onClick={install} busy={installing} disabled={java.length === 0}>
                  {t('java.installShort')}
                </Button>
              ) : (
                <Button variant="primary" data-sfx="play" className="h-14 min-w-48 rounded-xl px-12 text-lg" onClick={() => void play()} busy={launching || syncing || checkingPack} disabled={!active || game.running || installing}>
                  {t('nav.play')}
                </Button>
              )}
            </div>
          </div>
        )}
        {groupServer && (
          <div className="mt-4">
            <Toggle checked={config.joinOnPlay} onChange={(v) => void saveConfig({ joinOnPlay: v })} label={t('play.joinOnPlay')} />
          </div>
        )}
        <div className="mt-4 space-y-3 empty:hidden">
          {runningThis && game.opening && <Banner tone="info">{t('play.openingHint')}</Banner>}
          <TaskProgress event={tasks.modpack} />
          <TaskProgress event={tasks.launch} />
          <TaskProgress event={tasks.version} />
          <TaskProgress event={tasks.java} />
        </div>
      </Card>

      <Card
        title={t('play.console')}
        subtitle={t('play.consoleSubtitle')}
        actions={
          <>
            {active && (
              <>
                <Button variant="ghost" onClick={() => void attempt(() => window.mirai.invoke('app:open', { target: 'instance', instanceId: active.id }))}>
                  {t('play.instanceFolder')}
                </Button>
                <Button variant="ghost" onClick={() => void attempt(() => window.mirai.invoke('app:open', { target: 'logs', instanceId: active.id }))}>
                  {t('play.logs')}
                </Button>
              </>
            )}
            <Button variant="ghost" onClick={clearLogs}>
              {t('gallery.clear')}
            </Button>
          </>
        }
      >
        <pre ref={logRef} onScroll={onScroll} className="selectable h-72 overflow-auto rounded-xl border border-line bg-bg/80 p-3 font-mono text-xs leading-relaxed">
          {logs.length === 0 ? (
            <span className="text-muted">{t('play.consoleEmpty')}</span>
          ) : (
            logs.map((l, i) => (
              <div key={i} className={l.stream === 'stderr' ? 'text-warn' : l.stream === 'launcher' ? 'text-teal' : 'text-ink/90'}>
                {l.line || ' '}
              </div>
            ))
          )}
        </pre>
      </Card>
    </div>
  )
}
