import { useEffect, useState } from 'react'
import { GRAPHICS_TIERS, TIER_LABEL, type GraphicsChoice, type GraphicsTier } from '@shared/graphics'
import type { GraphicsStatus } from '@shared/types'
import { Icon } from '../components/Icon'
import { Badge, Button, Card, Field, PageHeader, Select, Toggle } from '../components/ui'
import { JavaCard } from '../components/JavaCard'
import { setUiVolume, sfx } from '../sound'
import { attempt, useStore } from '../store'

/** Volume dos toques da interface: muda ao vivo enquanto arrasta, grava e toca uma amostra ao soltar. */
function SoundCard() {
  const saved = useStore((s) => s.config?.uiVolume ?? 0.3)
  const saveConfig = useStore((s) => s.saveConfig)
  const [value, setValue] = useState(saved)
  const commit = (v: number): void => {
    setUiVolume(v)
    sfx.open()
    if (v !== saved) void saveConfig({ uiVolume: v })
  }
  const pct = Math.round(value * 100)
  return (
    <Card title="Sons da interface" subtitle="Toques suaves ao clicar e navegar pelo launcher.">
      <div className="flex items-center gap-4">
        <button
          type="button"
          data-sfx="none"
          onClick={() => {
            const next = value > 0 ? 0 : 0.3
            setValue(next)
            commit(next)
          }}
          title={value > 0 ? 'Silenciar' : 'Ativar sons'}
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition-all duration-200 hover:-translate-y-px ${value > 0 ? 'border-accent/50 bg-accent/12 text-accent' : 'border-line bg-bg text-muted'}`}
        >
          <Icon name="volume" className={`h-5 w-5 ${value > 0 ? '' : 'opacity-50'}`} />
        </button>
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={value}
          aria-label="Volume dos sons da interface"
          onChange={(e) => {
            const v = Number(e.target.value)
            setValue(v)
            setUiVolume(v)
          }}
          onMouseUp={() => commit(value)}
          onKeyUp={() => commit(value)}
          className="flex-1"
        />
        <span className="w-12 text-right text-sm tabular-nums text-muted">{pct === 0 ? 'Mudo' : `${pct}%`}</span>
      </div>
    </Card>
  )
}

/** Shader por faixa de PC: mostra o que foi detectado, deixa trocar a faixa e restaurar o recomendado. */
function GraphicsCard() {
  const choice = useStore((s) => s.config?.graphicsTier ?? 'auto')
  const saveConfig = useStore((s) => s.saveConfig)
  const [status, setStatus] = useState<GraphicsStatus | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let alive = true
    void window.mirai
      .invoke('graphics:status')
      .then((s) => alive && setStatus(s))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [choice])

  const describe = (t: GraphicsTier): string => {
    const p = status?.tiers[t]
    if (!p) return ''
    return p.enabled ? `${p.shader}, perfil ${p.profile}` : 'shaders desligados'
  }
  const detected = status?.detected?.tier
  const applied = status?.applied

  return (
    <Card
      title="Gráficos e shaders"
      subtitle="O launcher escolhe o shader pela placa de vídeo, pela RAM e pelo processador deste PC. Vale para o modpack do grupo."
    >
      {!status ? (
        <p className="text-sm text-muted">Analisando o computador...</p>
      ) : !status.packHasGraphics ? (
        <p className="text-sm text-muted">O modpack ativo não traz shaders automáticos (ou ainda não foi instalado).</p>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted">Este computador:</span>
            {detected && <Badge tone="accent">{TIER_LABEL[detected]}</Badge>}
          </div>
          {status.detected && (
            <ul className="space-y-0.5 text-xs text-muted">
              {status.detected.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
              {status.hardware && (
                <li>
                  {(status.hardware.ramMb / 1024).toFixed(0)} GB de RAM · {status.hardware.threads} threads
                </li>
              )}
              {status.detected.hybrid && <li>Notebook com dois vídeos: o jogo é aberto na placa dedicada.</li>}
            </ul>
          )}
          <Field label="Qualidade">
            <Select value={choice} onChange={(e) => void saveConfig({ graphicsTier: e.target.value as GraphicsChoice })}>
              <option value="auto">Automático{detected ? ` (${TIER_LABEL[detected]}: ${describe(detected)})` : ''}</option>
              {GRAPHICS_TIERS.map((t) => (
                <option key={t} value={t}>
                  {TIER_LABEL[t]}: {describe(t)}
                </option>
              ))}
            </Select>
          </Field>
          <p className="text-xs text-muted">
            A escolha vale na próxima vez que o jogo abrir. Se você mudar os shaders dentro do jogo, o launcher respeita e não mexe mais.
          </p>
          {applied && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line px-3 py-2 text-sm">
              <span>
                {applied.customized
                  ? 'Você ajustou os shaders no jogo: o launcher mantém do seu jeito.'
                  : `Em uso: ${applied.enabled ? `${applied.shader}, perfil ${applied.profile}` : 'shaders desligados'} (${TIER_LABEL[applied.tier]}).`}
              </span>
              {applied.customized &&
                (applied.pendingRestore ? (
                  <span className="text-xs text-muted">Volta ao recomendado na próxima abertura.</span>
                ) : (
                  <Button
                    busy={busy}
                    onClick={async () => {
                      setBusy(true)
                      const s = await attempt(() => window.mirai.invoke('graphics:restore'))
                      if (s) setStatus(s)
                      setBusy(false)
                    }}
                  >
                    Restaurar recomendado
                  </Button>
                ))}
            </div>
          )}
        </div>
      )}
    </Card>
  )
}

export function Settings() {
  const config = useStore((s) => s.config)!
  const appInfo = useStore((s) => s.appInfo)
  const saveConfig = useStore((s) => s.saveConfig)
  const [memory, setMemory] = useState(config.memoryMb)
  const shown = config.memoryAuto ? (appInfo?.autoMemoryMb ?? memory) : memory

  return (
    <div>
      <PageHeader title="Configurações" description="Memória e gráficos do jogo, comportamento do launcher, sons e Java." />
      <div className="space-y-5">
        <Card title="Memória do jogo" subtitle="RAM máxima dedicada ao Minecraft. Modpacks grandes costumam pedir 6 GB ou mais.">
          <div className="mb-4">
            <Toggle checked={config.memoryAuto} onChange={(v) => void saveConfig({ memoryAuto: v })} label="Ajustar automaticamente à memória deste computador" />
            {appInfo && (
              <p className="mt-2 text-xs text-muted">
                Este computador tem {(appInfo.totalMemoryMb / 1024).toFixed(1)} GB de RAM.
                {config.memoryAuto ? ` O jogo usará ${(appInfo.autoMemoryMb / 1024).toFixed(0)} GB.` : ''}
              </p>
            )}
          </div>
          <Field label={`${(shown / 1024).toFixed(1)} GB`}>
            <input
              type="range"
              min={1024}
              max={16384}
              step={512}
              value={shown}
              disabled={config.memoryAuto}
              onChange={(e) => setMemory(Number(e.target.value))}
              onMouseUp={() => void saveConfig({ memoryMb: memory })}
              onKeyUp={() => void saveConfig({ memoryMb: memory })}
              className="w-full accent-accent"
            />
          </Field>
        </Card>

        <GraphicsCard />

        <Card title="Durante o jogo">
          <Toggle
            checked={config.trayWhilePlaying}
            onChange={(v) => void saveConfig({ trayWhilePlaying: v })}
            label="Esconder o launcher na bandeja enquanto o jogo estiver aberto"
          />
          <p className="mt-2 text-xs text-muted">Ele volta sozinho quando o jogo fecha. Para abrir antes, clique no ícone ao lado do relógio do Windows.</p>
        </Card>

        <SoundCard />

        <Card title="Versões do NeoForge">
          <Toggle checked={config.showBetas} onChange={(v) => void saveConfig({ showBetas: v })} label="Mostrar versões beta nas listas" />
        </Card>

        <JavaCard />

        <Card title="Dados do launcher">
          <p className="selectable mb-3 break-all text-xs text-muted">{appInfo?.dataDir}</p>
          <Button onClick={() => void attempt(() => window.mirai.invoke('app:open', { target: 'data' }))}>Abrir pasta de dados</Button>
        </Card>
      </div>
    </div>
  )
}
