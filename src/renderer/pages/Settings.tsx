import { useState, type ReactNode } from 'react'
import { HUD_ITEMS, type HudConfig, type HudItem } from '@shared/hud'
import { LANGUAGE_LABELS, LANGUAGES } from '@shared/i18n'
import { HudPreview } from '../components/HudPreview'
import { Icon, type IconName } from '../components/Icon'
import { JavaCard } from '../components/JavaCard'
import { MenuButton } from '../components/MenuButton'
import { Button, Card, Field, PageHeader, Toggle } from '../components/ui'
import { setUiVolume, sfx } from '../sound'
import { useT, type Translator } from '../i18n'
import { attempt, useStore, type SettingsSection } from '../store'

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

/** Memória do jogo: automática ou no controle. */
function MemorySection() {
  const config = useStore((s) => s.config)!
  const appInfo = useStore((s) => s.appInfo)
  const saveConfig = useStore((s) => s.saveConfig)
  const [memory, setMemory] = useState(config.memoryMb)
  const t = useT()
  const shown = config.memoryAuto ? (appInfo?.autoMemoryMb ?? memory) : memory
  return (
    <Card subtitle={t('settings.memoryHint')}>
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
  )
}

const HUD_ITEM_KEY = { fps: 'hud.fps', uso_cpu: 'hud.cpuUse', temp_cpu: 'hud.cpuTemp', uso_gpu: 'hud.gpuUse', temp_gpu: 'hud.gpuTemp' } as const satisfies Record<HudItem, string>

/** Medidor de FPS: ligar, escolher o que aparece e clicar no lugar da tela. Vale na hora, com o jogo aberto ou não. */
function HudSection() {
  const hud = useStore((s) => s.config!.hud)
  const running = useStore((s) => s.game.running)
  const saveConfig = useStore((s) => s.saveConfig)
  const t = useT()
  const save = (patch: Partial<HudConfig>): void => void saveConfig({ hud: { ...hud, ...patch } })
  const nothing = !HUD_ITEMS.some((k) => hud.show[k])
  return (
    <div className="grid items-start gap-5 md:grid-cols-[1fr_300px]">
      <Card>
        <HudPreview hud={hud} onPosition={(position) => save({ position, enabled: true })} />
        <p className="mt-3 text-xs text-muted">{t('hud.previewHint')}</p>
      </Card>
      <div className="space-y-5">
        <Card>
          <Toggle checked={hud.enabled} onChange={(enabled) => save({ enabled })} label={t('hud.enable')} />
          <p className="mt-2 text-xs text-muted">{t(running ? 'hud.live' : 'hud.nextLaunch')}</p>
        </Card>
        <Card title={t('hud.show')}>
          <div className={`space-y-3 transition-opacity ${hud.enabled ? '' : 'opacity-60'}`}>
            {HUD_ITEMS.map((k) => (
              <Toggle key={k} checked={hud.show[k]} onChange={(v) => save({ show: { ...hud.show, [k]: v } })} label={t(HUD_ITEM_KEY[k])} />
            ))}
          </div>
          {nothing && <p className="mt-3 text-xs text-warn">{t('hud.nothing')}</p>}
          {hud.show.temp_cpu && <p className="mt-4 rounded-lg border border-line/70 bg-bg/60 px-3 py-2 text-xs leading-relaxed text-muted">{t('hud.cpuTempHint')}</p>}
        </Card>
      </div>
    </div>
  )
}

/** Enquanto o jogo está aberto: bandeja do Windows e Discord. */
function PlayingSection() {
  const config = useStore((s) => s.config)!
  const saveConfig = useStore((s) => s.saveConfig)
  const t = useT()
  return (
    <div className="space-y-5">
      <Card>
        <Toggle checked={config.trayWhilePlaying} onChange={(v) => void saveConfig({ trayWhilePlaying: v })} label={t('settings.tray')} />
        <p className="mt-2 text-xs text-muted">{t('settings.trayHint')}</p>
      </Card>
      <Card>
        <Toggle checked={config.discordPresence} onChange={(v) => void saveConfig({ discordPresence: v })} label={t('settings.discord')} />
        <p className="mt-2 text-xs text-muted">{t('settings.discordHint')}</p>
      </Card>
    </div>
  )
}

/** Sons e idioma do launcher. */
function InterfaceSection() {
  const language = useStore((s) => s.config!.language)
  const saveConfig = useStore((s) => s.saveConfig)
  const t = useT()
  return (
    <div className="space-y-5">
      <SoundCard />
      <Card title={t('language.choose')} subtitle={t('settings.languageHint')}>
        <div className="flex gap-2">
          {LANGUAGES.map((l) => (
            <Button key={l} variant={l === language ? 'primary' : 'secondary'} aria-pressed={l === language} onClick={() => void saveConfig({ language: l })}>
              {LANGUAGE_LABELS[l]}
            </Button>
          ))}
        </div>
      </Card>
    </div>
  )
}

/** Java, versões beta e a pasta de dados. */
function AdvancedSection() {
  const config = useStore((s) => s.config)!
  const appInfo = useStore((s) => s.appInfo)
  const saveConfig = useStore((s) => s.saveConfig)
  const t = useT()
  return (
    <div className="space-y-5">
      <JavaCard />
      <Card title={t('settings.neoforge')}>
        <Toggle checked={config.showBetas} onChange={(v) => void saveConfig({ showBetas: v })} label={t('settings.betas')} />
      </Card>
      <Card title={t('settings.data')}>
        <p className="selectable mb-3 break-all text-xs text-muted">{appInfo?.dataDir}</p>
        <Button onClick={() => void attempt(() => window.mirai.invoke('app:open', { target: 'data' }))}>{t('settings.openData')}</Button>
      </Card>
    </div>
  )
}

const SECTIONS = {
  memory: { icon: 'memory', title: 'settings.memory', description: 'settings.memoryPage', view: () => <MemorySection /> },
  hud: { icon: 'gauge', title: 'hud.title', description: 'hud.description', view: () => <HudSection /> },
  playing: { icon: 'screen', title: 'settings.whilePlaying', description: 'settings.playingPage', view: () => <PlayingSection /> },
  interface: { icon: 'volume', title: 'settings.interface', description: 'settings.interfacePage', view: () => <InterfaceSection /> },
  advanced: { icon: 'tools', title: 'settings.advanced', description: 'settings.advancedPage', view: () => <AdvancedSection /> }
} as const satisfies Record<SettingsSection, { icon: IconName; title: string; description: string; view: () => ReactNode }>

/** O valor atual de cada subaba, embaixo do nome no botão. */
function useDetails(t: Translator): Record<SettingsSection, string> {
  const config = useStore((s) => s.config)!
  const autoMb = useStore((s) => s.appInfo?.autoMemoryMb)
  const gb = ((config.memoryAuto ? (autoMb ?? config.memoryMb) : config.memoryMb) / 1024).toFixed(1).replace(/\.0$/, '')
  const { hud } = config
  const items = HUD_ITEMS.filter((k) => hud.show[k]).length
  return {
    memory: t(config.memoryAuto ? 'settings.memoryAutoDetail' : 'settings.memoryDetail', { gb }),
    hud: hud.enabled ? t.plural('hud.detail', items) : t('hud.off'),
    playing: t('settings.playingDetail'),
    interface: t('settings.interfaceDetail', { language: LANGUAGE_LABELS[config.language], volume: Math.round(config.uiVolume * 100) }),
    advanced: t('settings.advancedDetail')
  }
}

/** Configurações: uma lista de botões, como no menu inicial, e uma tela para cada assunto. */
export function Settings() {
  const section = useStore((s) => s.settingsSection)
  const open = useStore((s) => s.setSettingsSection)
  const setPage = useStore((s) => s.setPage)
  const t = useT()
  const details = useDetails(t)

  if (section) {
    const s = SECTIONS[section]
    return (
      <div data-section={section}>
        <PageHeader title={t(s.title)} description={t(s.description)} onBack={() => open(null)} backTitle={t('settings.backTo')} />
        {s.view()}
      </div>
    )
  }
  return (
    <div>
      <PageHeader title={t('nav.settings')} description={t('settings.description')} />
      <nav className="mx-auto mt-10 flex w-full max-w-[460px] flex-col gap-3">
        <MenuButton icon="shaders" label={t('nav.shaders')} detail={t('settings.shadersDetail')} index={0} onClick={() => setPage('shaders')} />
        {(Object.keys(SECTIONS) as SettingsSection[]).map((id, i) => (
          <MenuButton key={id} icon={SECTIONS[id].icon} label={t(SECTIONS[id].title)} detail={details[id]} index={i + 1} onClick={() => open(id)} />
        ))}
      </nav>
    </div>
  )
}
