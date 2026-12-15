import { useEffect, useState } from 'react'
import { GRAPHICS_TIERS, reasonText, TIER_KEY, type GraphicsChoice, type GraphicsTier } from '@shared/graphics'
import type { GraphicsStatus } from '@shared/types'
import { Icon } from '../components/Icon'
import { Badge, Button, Card, Field, PageHeader, Select, Toggle } from '../components/ui'
import { JavaCard } from '../components/JavaCard'
import { setUiVolume, sfx } from '../sound'
import { useT } from '../i18n'
import { attempt, useStore } from '../store'

/** Volume dos toques da interface: muda ao vivo enquanto arrasta, grava e toca uma amostra ao soltar. */
function SoundCard() {
  const saved = useStore((s) => s.config?.uiVolume ?? 0.3)
  const saveConfig = useStore((s) => s.saveConfig)
  const [value, setValue] = useState(saved)
  const t = useT()
  const commit = (v: number): void => {
    setUiVolume(v)
    sfx.open()
    if (v !== saved) void saveConfig({ uiVolume: v })
  }
  const pct = Math.round(value * 100)
  return (
    <Card title={t('settings.sound')} subtitle={t('settings.soundHint')}>
      <div className="flex items-center gap-4">
        <button
          type="button"
          data-sfx="none"
          onClick={() => {
            const next = value > 0 ? 0 : 0.3
            setValue(next)
            commit(next)
          }}
          title={value > 0 ? t('settings.mute') : t('settings.unmute')}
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
          aria-label={t('settings.volume')}
          onChange={(e) => {
            const v = Number(e.target.value)
            setValue(v)
            setUiVolume(v)
          }}
          onMouseUp={() => commit(value)}
          onKeyUp={() => commit(value)}
          className="flex-1"
        />
        <span className="w-12 text-right text-sm tabular-nums text-muted">{pct === 0 ? t('settings.muted') : `${pct}%`}</span>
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
  const t = useT()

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

  const describe = (tier: GraphicsTier): string => {
    const p = status?.tiers[tier]
    if (!p) return ''
    return p.enabled ? t('settings.shaderProfile', { shader: p.shader, profile: p.profile }) : t('settings.shadersOff')
  }
  const label = (tier: GraphicsTier): string => t(TIER_KEY[tier])
  const detected = status?.detected?.tier
  const applied = status?.applied

  return (
    <Card
      title={t('settings.graphics')}
      subtitle={t('settings.graphicsHint')}
    >
      {!status ? (
        <p className="text-sm text-muted">{t('settings.analyzing')}</p>
      ) : !status.packHasGraphics ? (
        <p className="text-sm text-muted">{t('settings.noPackGraphics')}</p>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted">{t('settings.thisPc')}</span>
            {detected && <Badge tone="accent">{label(detected)}</Badge>}
          </div>
          {status.detected && (
            <ul className="space-y-0.5 text-xs text-muted">
              {status.detected.reasons.map((r) => (
                <li key={r.key}>{reasonText(r, t)}</li>
              ))}
              {status.hardware && (
                <li>
                  {t('settings.ramThreads', { ram: (status.hardware.ramMb / 1024).toFixed(0), threads: status.hardware.threads })}
                </li>
              )}
              {status.detected.hybrid && <li>{t('settings.hybrid')}</li>}
            </ul>
          )}
          <Field label={t('settings.quality')}>
            <Select value={choice} onChange={(e) => void saveConfig({ graphicsTier: e.target.value as GraphicsChoice })}>
              <option value="auto">
                {t('settings.auto')}
                {detected ? ` (${label(detected)}: ${describe(detected)})` : ''}
              </option>
              {GRAPHICS_TIERS.map((tier) => (
                <option key={tier} value={tier}>
                  {label(tier)}: {describe(tier)}
                </option>
              ))}
            </Select>
          </Field>
          <p className="text-xs text-muted">{t('settings.graphicsNote')}</p>
          {applied && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line px-3 py-2 text-sm">
              <span>
                {applied.customized
                  ? t('settings.customized')
                  : t('settings.inUse', {
                      what: applied.enabled ? t('settings.shaderProfile', { shader: applied.shader, profile: applied.profile }) : t('settings.shadersOff'),
                      tier: label(applied.tier)
                    })}
              </span>
              {applied.customized &&
                (applied.pendingRestore ? (
                  <span className="text-xs text-muted">{t('settings.restoreNext')}</span>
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
                    {t('settings.restore')}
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
  const t = useT()
  const shown = config.memoryAuto ? (appInfo?.autoMemoryMb ?? memory) : memory

  return (
    <div>
      <PageHeader title={t('nav.settings')} description={t('settings.description')} />
      <div className="space-y-5">
        <Card title={t('settings.memory')} subtitle={t('settings.memoryHint')}>
          <div className="mb-4">
            <Toggle checked={config.memoryAuto} onChange={(v) => void saveConfig({ memoryAuto: v })} label={t('settings.memoryAuto')} />
            {appInfo && (
              <p className="mt-2 text-xs text-muted">
                {t('settings.memoryTotal', { ram: (appInfo.totalMemoryMb / 1024).toFixed(1) })}
                {config.memoryAuto ? ` ${t('settings.memoryUse', { ram: (appInfo.autoMemoryMb / 1024).toFixed(0) })}` : ''}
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

        <Card title={t('settings.whilePlaying')}>
          <Toggle
            checked={config.trayWhilePlaying}
            onChange={(v) => void saveConfig({ trayWhilePlaying: v })}
            label={t('settings.tray')}
          />
          <p className="mt-2 text-xs text-muted">{t('settings.trayHint')}</p>
        </Card>

        <SoundCard />

        <Card title={t('settings.neoforge')}>
          <Toggle checked={config.showBetas} onChange={(v) => void saveConfig({ showBetas: v })} label={t('settings.betas')} />
        </Card>

        <JavaCard />

        <Card title={t('settings.data')}>
          <p className="selectable mb-3 break-all text-xs text-muted">{appInfo?.dataDir}</p>
          <Button onClick={() => void attempt(() => window.mirai.invoke('app:open', { target: 'data' }))}>{t('settings.openData')}</Button>
        </Card>
      </div>
    </div>
  )
}
