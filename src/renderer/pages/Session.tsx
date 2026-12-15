import { useEffect, useMemo, useState } from 'react'
import type { MinecraftNeoForgeGroup } from '@shared/neoforge'
import { DEFAULT_SESSION_PORT, type DedicatedResult, type SessionMode } from '@shared/types'
import { Badge, Banner, Button, Card, Field, PageHeader, Select, TaskProgress, TextInput } from '../components/ui'
import type { MessageKey } from '@shared/i18n'
import { useT } from '../i18n'
import { attempt, useStore } from '../store'

const MODES: { id: SessionMode; title: MessageKey; text: MessageKey }[] = [
  { id: 'solo', title: 'session.solo', text: 'session.soloText' },
  { id: 'host', title: 'session.host', text: 'session.hostText' },
  { id: 'join', title: 'session.join', text: 'session.joinText' }
]

export function Session() {
  const config = useStore((s) => s.config)!
  const status = useStore((s) => s.session)
  const peers = useStore((s) => s.peers)
  const game = useStore((s) => s.game)
  const saveConfig = useStore((s) => s.saveConfig)
  const refreshSession = useStore((s) => s.refreshSession)
  const notify = useStore((s) => s.notify)
  const t = useT()

  const s = config.session
  const [hostName, setHostName] = useState(s.hostName)
  const [hostPort, setHostPort] = useState(String(s.hostPort))
  const [hostPassword, setHostPassword] = useState(s.hostPassword)
  const [joinAddress, setJoinAddress] = useState(s.joinAddress)
  const [joinPassword, setJoinPassword] = useState(s.joinPassword)
  const [joinResult, setJoinResult] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void refreshSession()
  }, [refreshSession])

  // Descoberta de hosts na LAN só enquanto a tela está aberta e no modo "entrar".
  useEffect(() => {
    if (s.mode !== 'join') return
    void window.mirai.invoke('session:discover', { enabled: true })
    return () => {
      void window.mirai.invoke('session:discover', { enabled: false })
    }
  }, [s.mode])

  const setMode = (mode: SessionMode): void => void saveConfig({ session: { mode } })

  const activateHost = async (): Promise<void> => {
    setBusy(true)
    if (await saveConfig({ session: { hostName, hostPort: Number(hostPort), hostPassword } })) {
      const res = await attempt(() => window.mirai.invoke('session:apply'))
      if (res) {
        useStore.setState({ session: res })
        notify('ok', t('session.activeToast'))
      }
    }
    setBusy(false)
  }

  /** Salva, confere se o servidor responde e registra o jogador (valida senha e nick) num passo só. */
  const connect = async (address = joinAddress, password = joinPassword): Promise<void> => {
    setBusy(true)
    setJoinResult(null)
    try {
      if (!(await saveConfig({ session: { joinAddress: address, joinPassword: password } }))) return
      const info = await window.mirai.invoke('session:test', { address })
      if (!info.ok) {
        setJoinResult({ ok: false, text: info.error ?? t('session.noResponse') })
        return
      }
      if (info.passwordRequired && !password) {
        setJoinResult({ ok: false, text: t('session.needsPassword', { name: info.serverName ?? t('session.theServer') }) })
        return
      }
      await window.mirai.invoke('session:verify')
      setJoinResult({ ok: true, text: t('session.connected', { name: info.serverName ?? address }) })
      void refreshSession()
    } catch (err) {
      setJoinResult({ ok: false, text: err instanceof Error ? err.message : String(err) })
    } finally {
      setBusy(false)
    }
  }

  const connectToPeer = (address: string, passwordRequired: boolean): void => {
    setJoinAddress(address)
    setJoinResult(null)
    if (!passwordRequired || joinPassword) void connect(address)
    else setJoinResult({ ok: false, text: t('session.peerNeedsPassword') })
  }

  const hostAddress = status?.running && status.mode === 'host' ? status.apiRoot?.replace('http://', '') : null
  const copyHostAddress = async (): Promise<void> => {
    if (!hostAddress) return
    try {
      await navigator.clipboard.writeText(hostAddress)
      notify('ok', t('session.copied'))
    } catch {
      notify('error', t('session.copyFailed'))
    }
  }

  return (
    <div>
      <PageHeader title={t('session.title')} description={t('session.description')} />

      <div className="mb-5 grid gap-3 md:grid-cols-3">
        {MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => setMode(m.id)}
            disabled={game.running}
            className={`rounded-xl border p-4 text-left transition-colors disabled:opacity-60 ${s.mode === m.id ? 'border-accent bg-accent/10' : 'border-line bg-panel hover:border-muted'}`}
          >
            <span className="block font-semibold">{t(m.title)}</span>
            <span className="mt-1 block text-xs text-muted">{t(m.text)}</span>
          </button>
        ))}
      </div>

      {game.running && <Banner tone="warn">{t('session.gameOpen')}</Banner>}

      {s.mode === 'host' && (
        <Card title={t('session.host')}>
          <div className="grid gap-4 md:grid-cols-3">
            <Field label={t('session.name')}>
              <TextInput value={hostName} maxLength={40} onChange={(e) => setHostName(e.target.value)} />
            </Field>
            <Field label={t('session.port')}>
              <TextInput value={hostPort} inputMode="numeric" onChange={(e) => setHostPort(e.target.value.replace(/\D/g, ''))} />
            </Field>
            <Field label={t('session.passwordOptional')}>
              <TextInput type="password" value={hostPassword} onChange={(e) => setHostPassword(e.target.value)} autoComplete="off" />
            </Field>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button variant="primary" onClick={activateHost} busy={busy} disabled={game.running || !hostPort}>
              {hostAddress ? t('common.save') : t('session.activate')}
            </Button>
            {hostAddress && (
              <>
                <Badge tone="ok">{t('session.activeAt', { address: hostAddress })}</Badge>
                <Button variant="ghost" onClick={() => void copyHostAddress()}>
                  {t('session.copyAddress')}
                </Button>
              </>
            )}
          </div>
          {status && status.lanAddresses.length === 0 && <p className="mt-3 text-xs text-warn">{t('session.noLan')}</p>}
          <ol className="mt-5 list-decimal space-y-1 pl-5 text-xs text-muted">
            <li>{t('session.hostStep1')}</li>
            <li>{t('session.hostStep2')}</li>
            <li>{t('session.hostStep3')}</li>
          </ol>
        </Card>
      )}

      {s.mode === 'join' && (
        <Card title={t('session.join')}>
          <div className="mb-4">
            <span className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-muted">{t('session.foundOnLan')}</span>
            {peers.length === 0 ? (
              <p className="text-sm text-muted">{t('session.searching')}</p>
            ) : (
              <ul className="space-y-2">
                {peers.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 rounded-lg border border-line bg-bg px-3 py-2 text-sm">
                    <div>
                      <span className="font-medium">{p.name}</span>
                      <span className="ml-2 text-xs text-muted">
                        {t('session.peerBy', { nick: p.hostNick, address: `${p.address}:${p.port}` })}
                      </span>
                      {p.passwordRequired && (
                        <span className="ml-2">
                          <Badge tone="warn">{t('session.password')}</Badge>
                        </span>
                      )}
                    </div>
                    <Button onClick={() => connectToPeer(`${p.address}:${p.port}`, p.passwordRequired)} disabled={busy || game.running}>
                      {t('session.connect')}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="grid gap-4 md:grid-cols-[1fr_220px]">
            <Field label={t('session.address')} hint={t('session.addressHint', { port: DEFAULT_SESSION_PORT })}>
              <TextInput
                value={joinAddress}
                onChange={(e) => {
                  setJoinAddress(e.target.value)
                  setJoinResult(null)
                }}
                placeholder={`192.168.0.10:${DEFAULT_SESSION_PORT}`}
              />
            </Field>
            <Field label={t('session.passwordIfAny')}>
              <TextInput type="password" value={joinPassword} onChange={(e) => setJoinPassword(e.target.value)} autoComplete="off" />
            </Field>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button variant="primary" onClick={() => void connect()} busy={busy} disabled={game.running || !joinAddress.trim()}>
              {t('session.connect')}
            </Button>
            {joinResult && <span className={`selectable text-sm ${joinResult.ok ? 'text-ok' : 'text-danger'}`}>{joinResult.text}</span>}
          </div>
        </Card>
      )}

      <div className="mt-5">
        <DedicatedWizard />
      </div>
    </div>
  )
}

function DedicatedWizard() {
  const task = useStore((s) => s.tasks.dedicated)
  const showBetas = useStore((s) => s.config!.showBetas)

  const [groups, setGroups] = useState<MinecraftNeoForgeGroup[]>([])
  const [dir, setDir] = useState('')
  const [mc, setMc] = useState('')
  const [neoforge, setNeoforge] = useState('')
  const [host, setHost] = useState('')
  const [port, setPort] = useState(String(DEFAULT_SESSION_PORT))
  const [result, setResult] = useState<DedicatedResult | null>(null)
  const [open, setOpen] = useState(false)
  const t = useT()

  const busy = Boolean(task && !task.done)

  useEffect(() => {
    if (!open || groups.length > 0) return
    void attempt(() => window.mirai.invoke('versions:list', { includeBeta: showBetas })).then((res) => {
      if (res) {
        setGroups(res.groups)
        setMc(res.groups[0]?.minecraft ?? '')
      }
    })
  }, [open, groups.length, showBetas])

  const group = useMemo(() => groups.find((g) => g.minecraft === mc), [groups, mc])
  useEffect(() => setNeoforge(group?.versions[0]?.version ?? ''), [group])

  const pickDir = async (): Promise<void> => {
    const picked = await attempt(() => window.mirai.invoke('dialog:pickDir', { title: t('dedicated.pickTitle') }))
    if (picked) setDir(picked)
  }

  const create = async (): Promise<void> => {
    setResult(null)
    const res = await attempt(() => window.mirai.invoke('dedicated:create', { dir, minecraft: mc, neoforge, sessionHost: host.trim(), sessionPort: Number(port) }), t('dedicated.created'))
    if (res) setResult(res)
  }

  return (
    <Card
      title={t('dedicated.title')}
      subtitle={t('dedicated.subtitle')}
      actions={
        <Button variant="ghost" onClick={() => setOpen((o) => !o)}>
          {open ? t('common.hide') : t('common.configure')}
        </Button>
      }
    >
      {open && (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="md:col-span-2">
              <Field label={t('dedicated.folder')}>
                <div className="flex gap-2">
                  <TextInput value={dir} readOnly placeholder={t('dedicated.noFolder')} />
                  <Button onClick={pickDir}>{t('common.choose')}</Button>
                </div>
              </Field>
            </div>
            <Field label="Minecraft">
              <Select value={mc} onChange={(e) => setMc(e.target.value)} disabled={busy}>
                {groups.map((g) => (
                  <option key={g.minecraft} value={g.minecraft}>
                    {g.minecraft}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="NeoForge">
              <Select value={neoforge} onChange={(e) => setNeoforge(e.target.value)} disabled={busy}>
                {group?.versions.map((v) => (
                  <option key={v.version} value={v.version}>
                    {v.version}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('dedicated.publicHost')} hint={t('dedicated.publicHostHint')}>
              <TextInput value={host} onChange={(e) => setHost(e.target.value)} placeholder={t('dedicated.hostPlaceholder')} />
            </Field>
            <Field label={t('dedicated.sessionPort')}>
              <TextInput value={port} inputMode="numeric" onChange={(e) => setPort(e.target.value.replace(/\D/g, ''))} />
            </Field>
          </div>
          <div className="mt-4 space-y-3">
            <Button variant="primary" onClick={create} busy={busy} disabled={!dir || !mc || !neoforge || !host.trim() || !port}>
              {t('dedicated.create')}
            </Button>
            <TaskProgress event={task} />
          </div>

          {result && (
            <div className="selectable mt-4 space-y-2 rounded-lg border border-ok/40 bg-ok/10 p-4 text-sm">
              <p className="font-medium text-ok">{t('dedicated.createdAt', { dir: result.dir })}</p>
              <ol className="list-decimal space-y-2 pl-5 text-xs text-muted">
                <li>
                  {t.rich('dedicated.step1', { eula: <span className="font-mono">eula.txt</span>, start: <span className="font-mono">{result.startCommand}</span> })}
                </li>
                <li>
                  {t.rich('dedicated.step2', { cmd: <span className="font-mono text-ink">{result.sessionCommand}</span>, bat: <span className="font-mono">start-session-server.bat</span> })}
                </li>
                <li>
                  {t.rich('dedicated.step3', { start: <span className="font-mono text-ink">{result.startCommand}</span>, port })}
                </li>
                <li>{t('dedicated.step4', { address: `${host || t('dedicated.yourHost')}:${port}` })}</li>
              </ol>
            </div>
          )}
        </>
      )}
    </Card>
  )
}
