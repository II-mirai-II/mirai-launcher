import { useCallback, useEffect, useState } from 'react'
import { isValidNickname } from '@shared/nickname'
import type { Preset } from '@shared/preset'
import type { SessionTestResult } from '@shared/types'
import logo from '../assets/logo.png'
import { Badge, Button, Card, Field, TextInput } from '../components/ui'
import { useStore } from '../store'

/** Primeira abertura de um launcher com preset: o jogador só escolhe o nick e digita a senha. */
export function Welcome({ preset }: { preset: Preset }) {
  const config = useStore((s) => s.config)!
  const instances = useStore((s) => s.instances)
  const saveConfig = useStore((s) => s.saveConfig)
  const installPack = useStore((s) => s.installPack)
  const setPage = useStore((s) => s.setPage)

  // O nick gerado na instalação ("Dev1234") não conta como escolha.
  const [nickname, setNickname] = useState(/^Dev\d{4}$/.test(config.nickname) ? '' : config.nickname)
  const [password, setPassword] = useState(config.session.joinPassword)
  const [server, setServer] = useState<SessionTestResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const probe = useCallback(async (): Promise<void> => {
    setServer(null)
    setServer(await window.mirai.invoke('session:test', { address: preset.sessionAddress }))
  }, [preset.sessionAddress])

  useEffect(() => {
    void probe()
  }, [probe])

  const reachable = server?.ok === true
  // Só pede senha quando o servidor responde dizendo que exige uma; se ele estiver fora do ar agora,
  // uma senha que falte aparece como erro ao clicar em Jogar e é informada na aba Sessão.
  const showPassword = reachable && Boolean(server?.passwordRequired)
  const passwordMissing = showPassword && !password
  const nickValid = isValidNickname(nickname)

  const finish = async (): Promise<void> => {
    await saveConfig({ onboarded: true })
    setPage('play')
  }

  const start = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    const saved = await saveConfig({ nickname, session: { mode: 'join', joinAddress: preset.sessionAddress, joinPassword: password } })
    if (!saved) {
      setBusy(false)
      return
    }
    // Com o servidor no ar, confere senha e nick já aqui; senão, isso acontece ao clicar em Jogar.
    if (reachable) {
      try {
        await window.mirai.invoke('session:verify')
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
        setBusy(false)
        return
      }
    }
    await finish()
    if (!instances.some((i) => i.origin === 'modpack')) void installPack()
  }

  return (
    <div className="flex h-full items-center justify-center overflow-y-auto p-8">
      <div className="w-full max-w-lg">
        <div className="mb-6 flex items-center gap-4">
          <img src={logo} alt="" className="h-12 w-12" draggable={false} />
          <div>
            <h1 className="text-2xl font-semibold">Bem-vindo ao {preset.name}</h1>
            <p className="mt-1 text-sm text-muted">O modpack, o servidor e as skins já vêm configurados. Só falta você.</p>
          </div>
        </div>

        <Card>
          <div className="space-y-4">
            <Field label="Seu nick no jogo" hint="3 a 16 letras, números ou _. É como os outros jogadores vão te ver.">
              <TextInput value={nickname} maxLength={16} autoFocus onChange={(e) => setNickname(e.target.value)} placeholder="Steve" />
            </Field>
            {showPassword && (
              <Field label="Senha do servidor" hint="Peça ao dono do servidor.">
                <TextInput type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" />
              </Field>
            )}
          </div>

          <div className="mt-4 text-xs">
            {server === null ? (
              <span className="text-muted">Procurando o servidor...</span>
            ) : reachable ? (
              <Badge tone="ok">Servidor encontrado: {server.serverName}</Badge>
            ) : (
              <p className="text-warn">
                Não encontrei o servidor agora. Confira se o Tailscale está ligado e se você aceitou o convite do dono. Dá para continuar mesmo assim.{' '}
                <button type="button" className="underline" onClick={() => void probe()}>
                  Tentar de novo
                </button>
              </p>
            )}
          </div>

          {error && <p className="selectable mt-3 text-sm text-danger">{error}</p>}

          <div className="mt-5 flex items-center justify-between gap-3">
            <Button variant="ghost" onClick={() => void finish()} disabled={busy}>
              Configurar manualmente
            </Button>
            <Button variant="primary" className="px-8" onClick={() => void start()} busy={busy} disabled={!nickValid || passwordMissing || server === null}>
              Começar
            </Button>
          </div>
        </Card>

        <p className="mt-4 text-xs text-muted">Skin e capa você escolhe depois, em Personalizar. O Java e o modpack são instalados sozinhos.</p>
      </div>
    </div>
  )
}
