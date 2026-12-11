import { useEffect, useRef } from 'react'
import { isPresetModpack, PRESET } from '@shared/preset'
import { Badge, Banner, Button, Card, PageHeader, Select, TaskProgress, Toggle } from '../components/ui'
import { attempt, useStore } from '../store'

export function Play() {
  const config = useStore((s) => s.config)!
  const instances = useStore((s) => s.instances)
  const java = useStore((s) => s.java)
  const game = useStore((s) => s.game)
  const logs = useStore((s) => s.logs)
  const tasks = useStore((s) => s.tasks)
  const packCheck = useStore((s) => s.packCheck)
  const defaultMajor = useStore((s) => s.appInfo?.defaultJavaMajor ?? 25)
  const saveConfig = useStore((s) => s.saveConfig)
  const installPack = useStore((s) => s.installPack)
  const clearLogs = useStore((s) => s.clearLogs)
  const setPage = useStore((s) => s.setPage)

  const logRef = useRef<HTMLPreElement>(null)
  const stick = useRef(true)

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

  const play = async (): Promise<void> => {
    if (packAction && !(await installPack())) return
    // Depois de instalar, a instância ativa passa a ser a do modpack.
    const target = useStore.getState().config?.activeInstanceId
    if (!target) return
    await attempt(() => window.mirai.invoke('game:launch', { instanceId: target, joinServer }))
  }

  const install = async (): Promise<void> => {
    if (!active) return
    await attempt(() => window.mirai.invoke('instances:install', { id: active.id }), `"${active.name}" instalada.`)
    await useStore.getState().refreshInstances()
  }

  return (
    <div>
      <PageHeader title="Jogar" description="Escolha a instância e abra o jogo. Sua skin e a dos outros jogadores aparecem automaticamente." />

      {java.length === 0 && !onPack && (
        <Banner
          tone="warn"
          action={
            <Button variant="primary" data-sfx="open" onClick={() => setPage('versions')}>
              Instalar Java
            </Button>
          }
        >
          O Java ainda não está instalado. Instale o Java {defaultMajor} (LTS) para poder instalar e abrir o jogo.
        </Banner>
      )}

      {packCheck?.updateAvailable && !onPack && (
        <Banner
          action={
            <Button variant="primary" data-sfx="open" onClick={() => setPage('modpack')}>
              Ver modpack
            </Button>
          }
        >
          {packCheck.installedVersion ? `Atualização do modpack disponível: ${packCheck.installedVersion} → ${packCheck.remote.version}.` : `O modpack “${packCheck.remote.name}” ainda não foi instalado.`}
        </Banner>
      )}

      <Card className="mb-5 p-6">
        {instances.length === 0 && !groupPack ? (
          <div className="py-6 text-center">
            <p className="mb-4 text-muted">Você ainda não tem nenhuma instância.</p>
            <div className="flex justify-center gap-3">
              <Button variant="primary" data-sfx="open" onClick={() => setPage('versions')}>
                Criar instância
              </Button>
              <Button data-sfx="open" onClick={() => setPage('modpack')}>Usar um modpack</Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-end justify-between gap-5">
            <div className="min-w-64 flex-1">
              {active || !groupPack ? (
                <>
                  <span className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-muted">Instância</span>
                  <Select value={config.activeInstanceId ?? ''} onChange={(e) => void saveConfig({ activeInstanceId: e.target.value || null })} disabled={game.running}>
                    {!active && <option value="">Selecione...</option>}
                    {instances.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name} — MC {i.minecraft} / NeoForge {i.neoforge}
                      </option>
                    ))}
                  </Select>
                </>
              ) : (
                <>
                  <span className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-muted">Modpack</span>
                  <p className="text-lg font-semibold">{packCheck?.remote.name ?? 'Modpack do grupo'}</p>
                </>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
                Jogando como <span className="font-medium text-ink">{config.nickname}</span>
                {active && !active.installed && !packAction && <Badge tone="warn">Não instalada</Badge>}
                {packAction === 'install' && <Badge tone="warn">Ainda não instalado</Badge>}
                {packAction === 'update' && packCheck && (
                  <Badge tone="accent">
                    Atualização {packCheck.installedVersion} → {packCheck.remote.version}
                  </Badge>
                )}
                {runningThis && <Badge tone="ok">Em execução</Badge>}
              </div>
            </div>

            <div className="flex gap-3">
              {runningThis ? (
                <Button variant="danger" className="h-14 rounded-xl px-10 text-base" onClick={() => void window.mirai.invoke('game:stop')}>
                  Encerrar jogo
                </Button>
              ) : packAction ? (
                <Button variant="primary" data-sfx="play" className="h-14 rounded-xl px-10 text-base" onClick={play} busy={syncing || launching} disabled={game.running || installing}>
                  {packAction === 'install' ? 'Instalar e jogar' : 'Atualizar e jogar'}
                </Button>
              ) : active && !active.installed ? (
                <Button variant="primary" className="h-14 rounded-xl px-10 text-base" onClick={install} busy={installing} disabled={java.length === 0}>
                  Instalar
                </Button>
              ) : (
                <Button variant="primary" data-sfx="play" className="h-14 min-w-48 rounded-xl px-12 text-lg" onClick={play} busy={launching || syncing} disabled={!active || game.running || installing}>
                  Jogar
                </Button>
              )}
            </div>
          </div>
        )}
        {groupServer && (
          <div className="mt-4">
            <Toggle checked={config.joinOnPlay} onChange={(v) => void saveConfig({ joinOnPlay: v })} label="Entrar direto no servidor do grupo ao abrir o jogo" />
          </div>
        )}
        <div className="mt-4 space-y-3 empty:hidden">
          <TaskProgress event={tasks.modpack} />
          <TaskProgress event={tasks.launch} />
          <TaskProgress event={tasks.version} />
          <TaskProgress event={tasks.java} />
        </div>
      </Card>

      <Card
        title="Console do jogo"
        subtitle="Saída do Minecraft e do launcher. Útil para diagnosticar problemas."
        actions={
          <>
            {active && (
              <>
                <Button variant="ghost" onClick={() => void attempt(() => window.mirai.invoke('app:open', { target: 'instance', instanceId: active.id }))}>
                  Pasta da instância
                </Button>
                <Button variant="ghost" onClick={() => void attempt(() => window.mirai.invoke('app:open', { target: 'logs', instanceId: active.id }))}>
                  Logs
                </Button>
              </>
            )}
            <Button variant="ghost" onClick={clearLogs}>
              Limpar
            </Button>
          </>
        }
      >
        <pre ref={logRef} onScroll={onScroll} className="selectable h-72 overflow-auto rounded-xl border border-line bg-bg/80 p-3 font-mono text-xs leading-relaxed">
          {logs.length === 0 ? (
            <span className="text-muted">Nada por aqui ainda. Abra o jogo para ver a saída.</span>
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
