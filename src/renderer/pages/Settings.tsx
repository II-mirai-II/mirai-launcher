import { useState } from 'react'
import { Icon } from '../components/Icon'
import { Button, Card, Field, PageHeader, Toggle } from '../components/ui'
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

export function Settings() {
  const config = useStore((s) => s.config)!
  const appInfo = useStore((s) => s.appInfo)
  const saveConfig = useStore((s) => s.saveConfig)
  const [memory, setMemory] = useState(config.memoryMb)
  const shown = config.memoryAuto ? (appInfo?.autoMemoryMb ?? memory) : memory

  return (
    <div>
      <PageHeader title="Configurações" description="Memória do jogo, comportamento do launcher, sons e Java." />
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
