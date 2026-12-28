import { useEffect, useState } from 'react'
import { PRESET_KEY } from '@shared/graphics'
import { kmOf, sameView, type HorizonConfig, type HorizonFit, type HorizonLimit } from '@shared/horizon'
import type { HorizonOption, HorizonStatus } from '@shared/types'
import { horizonImage } from '../components/horizonImages'
import { Icon } from '../components/Icon'
import { ShaderStage } from '../components/ShaderStage'
import type { Scene } from '../components/shaderImages'
import { Badge, Banner, Button, Card, PageHeader, TaskProgress } from '../components/ui'
import { useT, type Translator } from '../i18n'
import { attempt, useStore } from '../store'

const mb = (bytes: number): string => (bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1024 / 1024))} MB`)

const LIMIT_SHORT = { gpu: 'horizons.heavy', cpu: 'horizons.heavyCpu', vram: 'horizons.lowVram', ram: 'horizons.lowRam' } as const satisfies Record<HorizonLimit, string>
const LIMIT_LONG = { gpu: 'horizons.limitGpu', cpu: 'horizons.limitCpu', vram: 'horizons.limitVram', ram: 'horizons.limitRam' } as const satisfies Record<HorizonLimit, string>

const pairText = (fit: HorizonFit, t: Translator, own = false): string => t(own ? 'horizons.pairOwn' : 'horizons.pair', { km: kmOf(fit.distance), quality: t(`horizons.${fit.quality}`) })

/** Uma linha de opções: cada botão mostra o FPS esperado se o resto ficar como está. */
function Options<T extends string | number>(props: { title: string; hint: string; name: string; options: HorizonOption<T>[]; value: T; best: T; label: (v: T) => string; onPick: (v: T) => void }) {
  const t = useT()
  return (
    <div className="border-t border-line/70 pt-4 first:border-0 first:pt-0">
      <h3 className="text-sm font-semibold">{props.title}</h3>
      <p className="mt-0.5 max-w-3xl text-xs leading-relaxed text-muted">{props.hint}</p>
      <div role="group" aria-label={props.title} className="mt-3 grid gap-2" style={{ gridTemplateColumns: `repeat(${props.options.length}, minmax(0, 1fr))` }}>
        {props.options.map(({ value, fps, limits }) => {
          const active = value === props.value
          return (
            <button
              key={value}
              type="button"
              data-option={`${props.name}-${value}`}
              aria-pressed={active}
              title={limits.length ? limits.map((l) => t(LIMIT_SHORT[l])).join(' · ') : undefined}
              onClick={() => props.onPick(value)}
              className={`menu-button relative flex h-[60px] min-w-0 flex-col items-center justify-center rounded-xl border px-1 text-center ${
                active ? 'border-accent bg-accent/20 shadow-[0_10px_28px_-14px_rgb(139_123_255/0.9)]' : 'border-line/80 bg-panel/70 hover:border-accent/60 hover:bg-panel2/80'
              }`}
            >
              {value === props.best && <Icon name="star" className="absolute top-1.5 right-1.5 h-3 w-3 text-warn" />}
              <span className="text-sm font-semibold">{props.label(value)}</span>
              <span className={`text-[11px] ${limits.length ? 'text-warn' : 'text-muted'}`}>{fps === null ? '\u00a0' : t('shaders.fps', { fps })}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** Horizontes: ligar e configurar o mod que desenha o terreno distante, com a sugestão para este PC. */
export function Horizons() {
  const running = useStore((s) => s.game.running)
  const task = useStore((s) => s.tasks.horizon)
  const notify = useStore((s) => s.notify)
  const [status, setStatus] = useState<HorizonStatus | null>(null)
  const [scene, setScene] = useState<Scene>('dia')
  const [busy, setBusy] = useState(false)
  const t = useT()

  // Relê ao abrir a página e quando o jogo fecha: o mapa cresceu, e a distância pode ter mudado lá dentro.
  useEffect(() => {
    let alive = true
    void window.mirai
      .invoke('horizon:status')
      .then((s) => alive && setStatus(s))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [running])

  const header = <PageHeader title={t('nav.horizons')} description={t('horizons.description')} />
  if (!status) {
    return (
      <div>
        {header}
        <p className="text-sm text-muted">{t('settings.analyzing')}</p>
      </div>
    )
  }
  const { mod, config, best, now, fps, off } = status
  if (!mod || !best || !now) {
    return (
      <div>
        {header}
        <Card>
          <p className="text-sm text-muted">{t('horizons.oldPack')}</p>
        </Card>
      </div>
    )
  }

  const change = async (patch: Partial<HorizonConfig>): Promise<boolean> => {
    setBusy(true)
    const s = await attempt(() => window.mirai.invoke('horizon:set', patch))
    if (s) setStatus(s)
    setBusy(false)
    return Boolean(s)
  }
  const toggle = async (enabled: boolean, patch: Partial<HorizonConfig> = {}): Promise<void> => {
    if (await change({ enabled, ...patch })) notify('ok', t(enabled ? (running ? 'horizons.turnedOnRunning' : 'horizons.turnedOn') : running ? 'horizons.turnedOffRunning' : 'horizons.turnedOff'))
  }
  /** Mexer numa opção passa a valer o que o jogador escolheu; voltar ao que é sugerido volta a seguir a sugestão. */
  const pick = (patch: Partial<Pick<HorizonConfig, 'distance' | 'quality' | 'renderDistance'>>): void => {
    const next = { distance: now.distance, quality: now.quality, renderDistance: now.renderDistance, ...patch }
    void change({ ...next, auto: sameView(next, best) && next.renderDistance === best.renderDistance })
  }

  const shown = config.auto ? best : now
  const shownFps = config.auto ? fps.best : fps.now
  const fits = shown.limits.length === 0
  const levelText = (level: HorizonFit['level']): string => (status.shader && level !== 'minimo' ? t('horizons.graphicsValue', { shader: status.shader, level: t(PRESET_KEY[level]) }) : t('horizons.graphicsPlain', { level: t(PRESET_KEY[level]) }))
  const rows: Array<[string, string]> = [
    [t('horizons.near'), shown.renderDistance === off.renderDistance ? t('horizons.nearValue', { rd: shown.renderDistance }) : t('horizons.nearChange', { rd: shown.renderDistance, off: off.renderDistance })],
    [t('horizons.graphics'), levelText(shown.level)],
    ...(shown.scale < 100 || off.scale < 100 ? ([[t('horizons.image'), shown.scale < 100 ? t('horizons.imageValue', { scale: shown.scale }) : t('horizons.imageFull')]] as Array<[string, string]>) : []),
    ...(status.fog ? ([[t('horizons.fog'), t('horizons.fogValue')]] as Array<[string, string]>) : []),
    ...(shownFps === null || fps.off === null ? [] : ([[t('horizons.expectedOn'), t('shaders.fps', { fps: shownFps })], [t('horizons.expectedOff'), t('shaders.fps', { fps: fps.off })]] as Array<[string, string]>))
  ]

  return (
    <div className="space-y-5">
      {header}

      <section className="animate-rise flex flex-wrap items-center gap-4 rounded-2xl border border-accent/50 bg-gradient-to-r from-accent/25 via-accent/12 to-panel/60 p-5 backdrop-blur-md">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent text-white">
          <Icon name={config.auto ? 'star' : 'horizon'} className="h-6 w-6" />
        </span>
        <div className="min-w-0 flex-1">
          {config.auto && <p className="text-xs font-medium text-muted">{t('horizons.recTitle')}</p>}
          <p className="text-base font-semibold">{config.auto && !fits && !config.enabled ? t('horizons.recOff') : pairText(shown, t, !config.auto)}</p>
          <p className="mt-0.5 text-sm text-muted">
            {fits ? shownFps !== null && fps.off !== null && t('horizons.recHint', { on: shownFps, off: fps.off }) : shown.limits.map((l) => t(LIMIT_LONG[l], { on: shownFps ?? '?' })).join(' ')}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {config.enabled && <Badge tone="ok">{t('horizons.isOn')}</Badge>}
          {!config.auto && (
            <Button disabled={busy} onClick={() => void change({ auto: true })}>
              {t('horizons.useRecommended')}
            </Button>
          )}
          {config.enabled ? (
            <Button busy={busy} data-action="off" onClick={() => void toggle(false)}>
              {t('horizons.disable')}
            </Button>
          ) : (
            <Button variant={fits ? 'primary' : 'secondary'} busy={busy} data-action="on" onClick={() => void toggle(true)}>
              {!busy && <Icon name={status.installed ? 'check' : 'download'} className="h-4 w-4" />}
              {fits ? (status.installed ? t('horizons.enable') : t('horizons.download', { size: mb(mod.size) })) : t('horizons.enableAnyway')}
            </Button>
          )}
        </div>
        {busy && !status.installed && task && !task.done && (
          <div className="w-full">
            <TaskProgress event={task} />
          </div>
        )}
      </section>

      {running && <Banner>{t('horizons.nextLaunch')}</Banner>}
      {status.inGame !== null && !running && (
        <Banner
          tone="warn"
          action={
            <Button disabled={busy} onClick={() => void change({})}>
              {t('horizons.backTo', { expected: now.renderDistance })}
            </Button>
          }
        >
          {t('horizons.inGame', { rd: status.inGame, expected: now.renderDistance })}
        </Banner>
      )}

      <Card>
        <div className="grid gap-5 lg:grid-cols-[1fr_280px]">
          <ShaderStage
            left={{ name: t('horizons.without'), image: horizonImage(null, scene) }}
            right={{ name: t('horizons.with'), image: horizonImage(now.quality, scene) }}
            scene={scene}
            onScene={setScene}
          />
          <div className="flex min-w-0 flex-col">
            <h2 className="text-lg font-semibold">{pairText(shown, t)}</h2>
            <dl className="mt-3 space-y-2 text-sm">
              {rows.map(([term, value]) => (
                <div key={term} className="flex items-baseline justify-between gap-3 border-t border-line/70 pt-2">
                  <dt className="text-muted">{term}</dt>
                  <dd className="text-right font-semibold">{value}</dd>
                </div>
              ))}
            </dl>
            {shown.level !== off.level && <p className="mt-3 rounded-lg border border-accent/40 bg-accent/10 px-3 py-2 text-xs">{t('horizons.levelDown', { from: t(PRESET_KEY[off.level]), to: t(PRESET_KEY[shown.level]) })}</p>}
            <button
              type="button"
              onClick={() => void attempt(() => window.mirai.invoke('app:openExternal', mod.page))}
              className="mt-auto inline-flex items-center gap-1 self-start pt-4 text-left text-xs text-muted transition-colors hover:text-accent"
            >
              {t('horizons.by', { mod: `${mod.name} ${mod.version}`, author: mod.author })}
              <Icon name="external" className="h-3 w-3 shrink-0" />
            </button>
          </div>
        </div>
      </Card>

      <Card title={t('horizons.customTitle')} subtitle={t('horizons.customHint')}>
        <div className="space-y-5">
          <Options
            name="distance"
            title={t('horizons.distance')}
            hint={t('horizons.distanceHint', { km: mod.mapKm })}
            options={status.options.distance}
            value={now.distance}
            best={best.distance}
            label={(v) => t('horizons.km', { km: kmOf(v) })}
            onPick={(distance) => pick({ distance })}
          />
          <Options
            name="near"
            title={t('horizons.near')}
            hint={t('horizons.nearHint')}
            options={status.options.renderDistance}
            value={now.renderDistance}
            best={best.renderDistance}
            label={String}
            onPick={(renderDistance) => pick({ renderDistance })}
          />
          <Options
            name="quality"
            title={t('horizons.quality')}
            hint={t('horizons.qualityHint')}
            options={status.options.quality}
            value={now.quality}
            best={best.quality}
            label={(v) => t(`horizons.${v}`)}
            onPick={(quality) => pick({ quality })}
          />
          <p className="text-xs text-muted">{t('shaders.fpsNote')}</p>
        </div>
      </Card>

      <Card title={t('horizons.mapTitle')} subtitle={t('horizons.mapHint')}>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line px-3 py-2 text-sm">
          <span>{status.mapBytes ? t('horizons.mapSize', { size: mb(status.mapBytes) }) : t('horizons.mapEmpty')}</span>
          <Button
            disabled={busy || running || !status.mapBytes}
            onClick={async () => {
              const s = await attempt(() => window.mirai.invoke('horizon:clear-map'))
              if (!s) return
              setStatus(s)
              notify('ok', t('horizons.mapCleared'))
            }}
          >
            {t('horizons.mapClear')}
          </Button>
        </div>
      </Card>
    </div>
  )
}
