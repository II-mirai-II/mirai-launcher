import { useEffect, useMemo, useState } from 'react'
import type { MinecraftNeoForgeGroup } from '@shared/neoforge'
import { DEFAULT_SESSION_PORT, type DedicatedResult, type SessionMode } from '@shared/types'
import { Badge, Banner, Button, Card, Field, PageHeader, Select, TaskProgress, TextInput } from '../components/ui'
import { attempt, useStore } from '../store'

const MODES: { id: SessionMode; title: string; text: string }[] = [
  { id: 'solo', title: 'Solo', text: 'Só você. Sua skin aparece no jogo, sem expor nada na rede. Nada a configurar.' },
  { id: 'host', title: 'Hospedar na LAN', text: 'Você abre o mundo para LAN e os outros jogadores entram vendo as skins de todos.' },
  { id: 'join', title: 'Entrar numa sessão', text: 'Use a sessão de outro jogador na LAN ou de um servidor dedicado.' }
]

export function Session() {
  const config = useStore((s) => s.config)!
  const status = useStore((s) => s.session)
  const peers = useStore((s) => s.peers)
  const game = useStore((s) => s.game)
  const saveConfig = useStore((s) => s.saveConfig)
  const refreshSession = useStore((s) => s.refreshSession)
  const notify = useStore((s) => s.notify)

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
        notify('ok', 'Sessão ativa. Os outros jogadores já podem te encontrar.')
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
        setJoinResult({ ok: false, text: info.error ?? 'Sem resposta.' })
        return
      }
      if (info.passwordRequired && !password) {
        setJoinResult({ ok: false, text: `${info.serverName ?? 'O servidor'} pede senha: preencha o campo Senha.` })
        return
      }
      await window.mirai.invoke('session:verify')
      setJoinResult({ ok: true, text: `Conectado a ${info.serverName ?? address}. Agora é só clicar em Jogar.` })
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
    else setJoinResult({ ok: false, text: 'Este host pede senha: preencha o campo Senha e clique em Conectar.' })
  }

  const hostAddress = status?.running && status.mode === 'host' ? status.apiRoot?.replace('http://', '') : null
  const copyHostAddress = async (): Promise<void> => {
    if (!hostAddress) return
    try {
      await navigator.clipboard.writeText(hostAddress)
      notify('ok', 'Endereço copiado.')
    } catch {
      notify('error', 'Não foi possível copiar.')
    }
  }

  return (
    <div>
      <PageHeader title="Sessão e skins" description="Para todos verem as skins uns dos outros, todos precisam usar o mesmo servidor de sessão. Escolha como você vai jogar." />

      <div className="mb-5 grid gap-3 md:grid-cols-3">
        {MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => setMode(m.id)}
            disabled={game.running}
            className={`rounded-xl border p-4 text-left transition-colors disabled:opacity-60 ${s.mode === m.id ? 'border-accent bg-accent/10' : 'border-line bg-panel hover:border-muted'}`}
          >
            <span className="block font-semibold">{m.title}</span>
            <span className="mt-1 block text-xs text-muted">{m.text}</span>
          </button>
        ))}
      </div>

      {game.running && <Banner tone="warn">O jogo está aberto. Feche-o para mudar a sessão.</Banner>}

      {s.mode === 'host' && (
        <Card title="Hospedar na LAN">
          <div className="grid gap-4 md:grid-cols-3">
            <Field label="Nome da sessão">
              <TextInput value={hostName} maxLength={40} onChange={(e) => setHostName(e.target.value)} />
            </Field>
            <Field label="Porta">
              <TextInput value={hostPort} inputMode="numeric" onChange={(e) => setHostPort(e.target.value.replace(/\D/g, ''))} />
            </Field>
            <Field label="Senha (opcional)">
              <TextInput type="password" value={hostPassword} onChange={(e) => setHostPassword(e.target.value)} autoComplete="off" />
            </Field>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button variant="primary" onClick={activateHost} busy={busy} disabled={game.running || !hostPort}>
              {hostAddress ? 'Salvar' : 'Ativar sessão'}
            </Button>
            {hostAddress && (
              <>
                <Badge tone="ok">Ativa em {hostAddress}</Badge>
                <Button variant="ghost" onClick={() => void copyHostAddress()}>
                  Copiar endereço
                </Button>
              </>
            )}
          </div>
          {status && status.lanAddresses.length === 0 && <p className="mt-3 text-xs text-warn">Nenhuma rede local detectada. Conecte-se a uma rede para os outros te encontrarem.</p>}
          <ol className="mt-5 list-decimal space-y-1 pl-5 text-xs text-muted">
            <li>Ative a sessão e clique em Jogar. No jogo, abra um mundo e use “Abrir para LAN”.</li>
            <li>Os outros escolhem “Entrar numa sessão” e clicam em você na lista (ou digitam o endereço acima).</li>
            <li>Na primeira vez, o Windows pede permissão no firewall: permita para redes privadas.</li>
          </ol>
        </Card>
      )}

      {s.mode === 'join' && (
        <Card title="Entrar numa sessão">
          <div className="mb-4">
            <span className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-muted">Encontrados na LAN</span>
            {peers.length === 0 ? (
              <p className="text-sm text-muted">Procurando... Ninguém hospedando na sua rede agora.</p>
            ) : (
              <ul className="space-y-2">
                {peers.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 rounded-lg border border-line bg-bg px-3 py-2 text-sm">
                    <div>
                      <span className="font-medium">{p.name}</span>
                      <span className="ml-2 text-xs text-muted">
                        de {p.hostNick} · {p.address}:{p.port}
                      </span>
                      {p.passwordRequired && (
                        <span className="ml-2">
                          <Badge tone="warn">Senha</Badge>
                        </span>
                      )}
                    </div>
                    <Button onClick={() => connectToPeer(`${p.address}:${p.port}`, p.passwordRequired)} disabled={busy || game.running}>
                      Conectar
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="grid gap-4 md:grid-cols-[1fr_220px]">
            <Field label="Endereço do servidor de sessão" hint={`host:porta (a porta padrão é ${DEFAULT_SESSION_PORT}). Serve para LAN, Tailscale ou servidor dedicado.`}>
              <TextInput
                value={joinAddress}
                onChange={(e) => {
                  setJoinAddress(e.target.value)
                  setJoinResult(null)
                }}
                placeholder={`192.168.0.10:${DEFAULT_SESSION_PORT}`}
              />
            </Field>
            <Field label="Senha (se houver)">
              <TextInput type="password" value={joinPassword} onChange={(e) => setJoinPassword(e.target.value)} autoComplete="off" />
            </Field>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button variant="primary" onClick={() => void connect()} busy={busy} disabled={game.running || !joinAddress.trim()}>
              Conectar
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
    const picked = await attempt(() => window.mirai.invoke('dialog:pickDir', { title: 'Pasta do servidor dedicado' }))
    if (picked) setDir(picked)
  }

  const create = async (): Promise<void> => {
    setResult(null)
    const res = await attempt(() => window.mirai.invoke('dedicated:create', { dir, minecraft: mc, neoforge, sessionHost: host.trim(), sessionPort: Number(port) }), 'Servidor dedicado criado.')
    if (res) setResult(res)
  }

  return (
    <Card
      title="Criar servidor dedicado (avançado)"
      subtitle="Monta numa pasta um servidor NeoForge já integrado ao sistema de skins, para jogar com pessoas fora da sua rede."
      actions={
        <Button variant="ghost" onClick={() => setOpen((o) => !o)}>
          {open ? 'Ocultar' : 'Configurar'}
        </Button>
      }
    >
      {open && (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="md:col-span-2">
              <Field label="Pasta do servidor">
                <div className="flex gap-2">
                  <TextInput value={dir} readOnly placeholder="Nenhuma pasta escolhida" />
                  <Button onClick={pickDir}>Escolher...</Button>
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
            <Field label="Endereço público do servidor de sessão" hint="IP ou domínio que os jogadores alcançam (vai dentro das URLs de skin).">
              <TextInput value={host} onChange={(e) => setHost(e.target.value)} placeholder="meu-servidor.exemplo.com" />
            </Field>
            <Field label="Porta do servidor de sessão">
              <TextInput value={port} inputMode="numeric" onChange={(e) => setPort(e.target.value.replace(/\D/g, ''))} />
            </Field>
          </div>
          <div className="mt-4 space-y-3">
            <Button variant="primary" onClick={create} busy={busy} disabled={!dir || !mc || !neoforge || !host.trim() || !port}>
              Criar servidor
            </Button>
            <TaskProgress event={task} />
          </div>

          {result && (
            <div className="selectable mt-4 space-y-2 rounded-lg border border-ok/40 bg-ok/10 p-4 text-sm">
              <p className="font-medium text-ok">Servidor criado em {result.dir}</p>
              <ol className="list-decimal space-y-2 pl-5 text-xs text-muted">
                <li>
                  Leia e aceite o EULA da Mojang (<span className="font-mono">eula.txt</span>, depois de rodar <span className="font-mono">{result.startCommand}</span> uma vez). Essa decisão é sua.
                </li>
                <li>
                  Inicie o servidor de sessão (requer Node.js 20+): <span className="font-mono text-ink">{result.sessionCommand}</span>, ou use <span className="font-mono">start-session-server.bat</span>.
                </li>
                <li>
                  Inicie o servidor do Minecraft com <span className="font-mono text-ink">{result.startCommand}</span>. Libere as portas {port} (sessão) e 25565 (jogo) no firewall.
                </li>
                <li>Cada jogador: aba Sessão → “Entrar numa sessão”, endereço {host || 'seu-host'}:{port}; depois adiciona o servidor em Multijogador.</li>
              </ol>
            </div>
          )}
        </>
      )}
    </Card>
  )
}
