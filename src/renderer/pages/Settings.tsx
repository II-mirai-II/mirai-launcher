import { useState } from 'react'
import { Button, Card, Field, PageHeader, Toggle } from '../components/ui'
import { JavaCard } from '../components/JavaCard'
import { attempt, useStore } from '../store'

export function Settings() {
  const config = useStore((s) => s.config)!
  const appInfo = useStore((s) => s.appInfo)
  const saveConfig = useStore((s) => s.saveConfig)
  const [memory, setMemory] = useState(config.memoryMb)
  const shown = config.memoryAuto ? (appInfo?.autoMemoryMb ?? memory) : memory

  return (
    <div>
      <PageHeader title="Configurações" />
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
