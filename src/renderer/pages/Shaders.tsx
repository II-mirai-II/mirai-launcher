import { useEffect, useRef, useState } from 'react'
import { GRAPHICS_PRESETS, isGraphicsPreset, PRESET_KEY, reasonText, type GraphicsChoice, type GraphicsPreset } from '@shared/graphics'
import type { FluidityConfig } from '@shared/fluidity'
import { DEFAULT_SHADER } from '@shared/shaders'
import type { GraphicsStatus, ShaderImport, ShaderInfo } from '@shared/types'
import { Icon } from '../components/Icon'
import { ShaderStage } from '../components/ShaderStage'
import { NO_SHADER, shaderImage, type Scene } from '../components/shaderImages'
import { Badge, Banner, Button, Card, PageHeader, Select, TaskProgress, Toggle } from '../components/ui'
import { benchmarkGpu } from '../gpu-benchmark'
import { useT, type Translator } from '../i18n'
import { attempt, useStore } from '../store'

const mb = (bytes: number): string => `${Math.max(1, Math.round(bytes / 1024 / 1024))} MB`

/** FPS estimado de um shader num nível (null = sem medição ou sem shader). */
const fpsOf = (s: ShaderInfo | undefined, level: GraphicsPreset): number | null => (s && level !== 'minimo' ? (s.fit.fps[level] ?? null) : null)

/** 1. Nível de qualidade: automático ou um dos seis, com a estimativa para o shader que está na tela. */
function LevelPicker({ status, viewing, choice, onChoose }: { status: GraphicsStatus; viewing: ShaderInfo | undefined; choice: GraphicsChoice; onChoose: (c: GraphicsChoice) => void }) {
  const t = useT()
  const recommended = viewing?.fit.level ?? status.detected?.preset ?? 'medio'
  const effective = choice === 'auto' ? recommended : choice
  const item = (active: boolean): string =>
    `menu-button group relative flex h-[68px] min-w-0 flex-col items-center justify-center rounded-xl border px-1 text-center backdrop-blur-md ${
      active ? 'border-accent bg-accent/20 text-ink shadow-[0_10px_28px_-14px_rgb(139_123_255/0.9)]' : 'border-line/80 bg-panel/70 hover:border-accent/60 hover:bg-panel2/80'
    }`
  const rd = status.presets[effective]?.renderDistance
  const scale = effective === 'minimo' ? undefined : viewing?.fit.scale[effective]
  return (
    <Card title={t('shaders.levelTitle')} subtitle={t('shaders.levelHint')}>
      <div role="group" aria-label={t('shaders.levelTitle')} className="grid grid-cols-[1.35fr_repeat(6,1fr)] gap-2">
        <button type="button" data-level="auto" aria-pressed={choice === 'auto'} onClick={() => onChoose('auto')} className={item(choice === 'auto')}>
          <span className="text-sm font-semibold">{t('shaders.auto')}</span>
          <span className="text-[11px] text-muted">{t('shaders.autoLevel', { level: t(PRESET_KEY[recommended]) })}</span>
        </button>
        {GRAPHICS_PRESETS.map((p) => {
          const fps = fpsOf(viewing, p)
          return (
            <button key={p} type="button" data-level={p} aria-pressed={choice === p} onClick={() => onChoose(p)} className={item(choice === p)}>
              {p === recommended && (
                <span title={t('shaders.recommendedLevel')} className="absolute top-1.5 right-1.5 text-warn">
                  <Icon name="star" className="h-3 w-3" />
                </span>
              )}
              <span className="text-sm font-semibold">{t(PRESET_KEY[p])}</span>
              <span className="text-[11px] text-muted">{p === 'minimo' ? t('shaders.off') : fps ? t('shaders.fps', { fps }) : '\u00a0'}</span>
            </button>
          )
        })}
      </div>
      <p className="mt-3 text-xs text-muted">
        <Icon name="star" className="mr-1 inline h-3 w-3 align-[-1px] text-warn" />
        {viewing ? t('shaders.levelNote', { shader: viewing.name, level: t(PRESET_KEY[recommended]) }) : t('shaders.levelNotePlain', { level: t(PRESET_KEY[recommended]) })}{' '}
        {rd && t('shaders.levelDistance', { level: t(PRESET_KEY[effective]), rd })}{' '}
        {scale !== undefined && scale < 100 && t('shaders.levelUpscale', { scale })}
      </p>
    </Card>
  )
}

/** Como o shader da tela se comporta neste PC e o botão para usá-lo. */
function ShaderPanel({ shader, status, level, busy, onUse, onImport }: PanelProps) {
  const t = useT()
  const task = useStore((s) => s.tasks.shader)
  const fps = fpsOf(shader, level)
  const recFps = fpsOf(shader, shader.fit.level)
  const selected = status.shader === shader.id
  const inUse = selected && status.applied?.shaderId === shader.id && !status.applied.pendingShader
  const about = shader.about[t.lang] ?? shader.about.pt ?? ''
  const external = (): void => void attempt(() => window.mirai.invoke('app:openExternal', shader.page))

  return (
    <div className="flex min-w-0 flex-col">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-lg font-semibold">{shader.name}</h3>
        {shader.id === DEFAULT_SHADER && <Badge tone="accent">{t('shaders.recommended')}</Badge>}
      </div>
      <button type="button" onClick={external} className="mt-0.5 inline-flex items-center gap-1 self-start text-xs text-muted transition-colors hover:text-accent">
        {t('shaders.by', { author: shader.author })}
        <Icon name="external" className="h-3 w-3" />
      </button>
      {about && <p className="mt-3 text-sm leading-relaxed text-ink/90">{about}</p>}

      <dl className="mt-4 space-y-2 text-sm">
        <div className="flex items-baseline justify-between gap-3 border-t border-line/70 pt-2">
          <dt className="text-muted">{t('shaders.recForYou')}</dt>
          <dd className="font-semibold">{shader.fit.level === 'minimo' ? t('shaders.off') : t(PRESET_KEY[shader.fit.level])}</dd>
        </div>
        {recFps !== null && (
          <div className="flex items-baseline justify-between gap-3 border-t border-line/70 pt-2">
            <dt className="text-muted">{t('shaders.expected', { level: t(PRESET_KEY[level === 'minimo' ? shader.fit.level : level]) })}</dt>
            <dd className="font-semibold">{t('shaders.fps', { fps: fps ?? recFps })}</dd>
          </div>
        )}
        {shader.size > 0 && (
          <div className="flex items-baseline justify-between gap-3 border-t border-line/70 pt-2">
            <dt className="text-muted">{t('shaders.size')}</dt>
            <dd className="font-semibold">{shader.installed ? t('shaders.downloaded') : mb(shader.size)}</dd>
          </div>
        )}
      </dl>
      {shader.fit.heavy && <p className="mt-3 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-xs text-warn">{t('shaders.heavy')}</p>}
      {!shader.fit.measured && <p className="mt-3 text-xs text-muted">{t('shaders.notMeasured')}</p>}

      <div className="mt-auto space-y-2 pt-4">
        {shader.source === 'page' && !shader.installed ? (
          <>
            <p className="text-xs text-muted">{t('shaders.pageHint', { shader: shader.name })}</p>
            <Button variant="primary" className="w-full" busy={busy} data-action="page" onClick={() => onImport('page')}>
              {!busy && <Icon name="download" className="h-4 w-4" />}
              {t('shaders.openPage')}
            </Button>
            <div className="grid grid-cols-2 gap-2">
              <Button disabled={busy} onClick={() => onImport('downloads')}>
                {t('shaders.findDownload')}
              </Button>
              <Button disabled={busy} onClick={() => onImport('file')}>
                {t('shaders.pickFile')}
              </Button>
            </div>
          </>
        ) : inUse || (selected && !status.applied) ? (
          <Button variant="secondary" disabled className="w-full !text-ok">
            <Icon name="check" className="h-4 w-4" />
            {t('shaders.inUse')}
          </Button>
        ) : selected && status.applied?.pendingShader ? (
          <p className="rounded-lg border border-accent/40 bg-accent/10 px-3 py-2 text-center text-sm text-ink">{t('shaders.nextLaunch')}</p>
        ) : (
          <Button variant="primary" className="w-full" busy={busy} data-action="use" onClick={onUse}>
            {!busy && <Icon name={shader.installed ? 'check' : 'download'} className="h-4 w-4" />}
            {shader.installed ? t('shaders.use') : t('shaders.downloadUse', { size: mb(shader.size) })}
          </Button>
        )}
        {busy && <TaskProgress event={task} />}
      </div>
    </div>
  )
}

interface PanelProps {
  shader: ShaderInfo
  status: GraphicsStatus
  level: GraphicsPreset
  busy: boolean
  onUse: () => void
  onImport: (from: ShaderImport) => void
}

/** Miniatura de um shader: a mesma cena do palco, no nível que este PC usaria. */
function ShaderCard({ shader, level, scene, viewing, inUse, onView, t }: { shader: ShaderInfo; level: GraphicsPreset; scene: Scene; viewing: boolean; inUse: boolean; onView: () => void; t: Translator }) {
  const image = shaderImage(shader.id, level, scene)
  const fps = fpsOf(shader, level)
  return (
    <button
      type="button"
      data-shader={shader.id}
      aria-pressed={viewing}
      onClick={onView}
      className={`menu-button group overflow-hidden rounded-xl border text-left ${viewing ? 'border-accent shadow-[0_12px_30px_-14px_rgb(139_123_255/0.9)]' : 'border-line/80 hover:border-accent/60'} bg-panel/80`}
    >
      <span className="relative block aspect-video overflow-hidden bg-gradient-to-br from-panel2 to-bg">
        {image ? (
          <img src={image} alt="" draggable={false} loading="lazy" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" />
        ) : (
          <span className="flex h-full items-center justify-center text-accent/60">
            <Icon name="shaders" className="h-8 w-8" />
          </span>
        )}
        {inUse ? (
          <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-full bg-ok px-2 py-0.5 text-[11px] font-semibold text-bg">
            <Icon name="check" className="h-3 w-3" />
            {t('shaders.inUse')}
          </span>
        ) : (
          shader.id === DEFAULT_SHADER && <span className="absolute top-2 left-2 rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-white">{t('shaders.recommended')}</span>
        )}
      </span>
      <span className="block px-3 py-2">
        <span className="block truncate text-sm font-semibold">{shader.name}</span>
        <span className={`block truncate text-xs ${shader.fit.heavy ? 'text-warn' : 'text-muted'}`}>
          {shader.fit.heavy ? t('shaders.heavyShort') : `${level === 'minimo' ? t('shaders.off') : t(PRESET_KEY[level])}${fps ? ` · ${t('shaders.fps', { fps })}` : ''}`}
        </span>
      </span>
    </button>
  )
}

/** Upscaler e resposta rápida: a sugestão, o FPS de cada tamanho de imagem e a escolha do jogador. */
function FluidityCard({ fluidity, onChange }: { fluidity: NonNullable<GraphicsStatus['fluidity']>; onChange: (patch: Partial<FluidityConfig>) => void }) {
  const t = useT()
  const { config, suggested, options } = fluidity
  const size = (scale: number): string => (scale === 100 ? t('fluidity.full') : t('fluidity.scale', { scale }))
  const choices: Array<{ value: FluidityConfig['upscale']; title: string; detail: string }> = [
    { value: 'auto', title: t('shaders.auto'), detail: size(suggested) },
    // O nível aparece porque, no automático, ele muda com o tamanho: sem o upscaler, pode cair um degrau.
    ...options.map(({ scale, level, fps }) => ({ value: scale, title: scale === 100 ? t('fluidity.off') : t('fluidity.scale', { scale }), detail: fps === null ? '\u00a0' : `${t(PRESET_KEY[level])} · ${t('shaders.fps', { fps })}` }))
  ]
  return (
    <Card title={t('fluidity.title')} subtitle={t('fluidity.hint')}>
      <h3 className="text-sm font-semibold">{t('fluidity.upscaler')}</h3>
      <p className="mt-0.5 max-w-3xl text-xs leading-relaxed text-muted">{t('fluidity.upscalerHint')}</p>
      <div role="group" aria-label={t('fluidity.upscaler')} className="mt-3 grid gap-2" style={{ gridTemplateColumns: `repeat(${choices.length}, minmax(0, 1fr))` }}>
        {choices.map(({ value, title, detail }) => {
          const active = value === config.upscale
          return (
            <button
              key={value}
              type="button"
              data-upscale={value}
              aria-pressed={active}
              onClick={() => onChange({ upscale: value })}
              className={`menu-button relative flex h-[60px] min-w-0 flex-col items-center justify-center rounded-xl border px-1 text-center ${
                active ? 'border-accent bg-accent/20 shadow-[0_10px_28px_-14px_rgb(139_123_255/0.9)]' : 'border-line/80 bg-panel/70 hover:border-accent/60 hover:bg-panel2/80'
              }`}
            >
              {value === suggested && <Icon name="star" className="absolute top-1.5 right-1.5 h-3 w-3 text-warn" />}
              <span className="text-sm font-semibold">{title}</span>
              <span className="text-[11px] text-muted">{detail}</span>
            </button>
          )
        })}
      </div>
      <div className="mt-5 border-t border-line/70 pt-4">
        <Toggle checked={config.response} onChange={(response) => onChange({ response })} label={t('fluidity.response')} />
        <p className="mt-2 max-w-3xl text-xs leading-relaxed text-muted">{t('fluidity.responseHint')}</p>
      </div>
    </Card>
  )
}

/** Por que este nível: o que o launcher leu do PC, a medição de placa desconhecida e o botão de restaurar. */
function Analysis({ status, onStatus }: { status: GraphicsStatus; onStatus: (s: GraphicsStatus) => void }) {
  const [busy, setBusy] = useState(false)
  const [measuring, setMeasuring] = useState(false)
  const [measureFailed, setMeasureFailed] = useState(false)
  const t = useT()
  const { detected, hardware: hw, applied } = status
  if (!detected) return null
  const label = (p: GraphicsPreset): string => t(PRESET_KEY[p])

  const measure = async (): Promise<void> => {
    if (!detected.gpu) return
    setMeasuring(true)
    setMeasureFailed(false)
    const score = await benchmarkGpu().catch(() => null)
    if (score === null) setMeasureFailed(true)
    else {
      const s = await attempt(() => window.mirai.invoke('graphics:benchmark', { gpu: detected.gpu!, score }))
      if (s) onStatus(s)
    }
    setMeasuring(false)
  }

  return (
    <Card title={t('shaders.analysis')} subtitle={t('shaders.analysisHint')}>
      <ul className="space-y-0.5 text-xs text-muted">
        {detected.reasons.map((r, i) => (
          <li key={`${r.key}-${i}`}>{reasonText(r, t)}</li>
        ))}
        {hw && <li>{t('settings.cpuLine', { cpu: hw.cpu || '?', score: detected.scores.cpu })}</li>}
        {hw && <li>{t('settings.ramThreads', { ram: (hw.ramMb / 1024).toFixed(0), threads: hw.threads })}</li>}
        {hw?.display && (
          <li>
            {t('settings.displayLine', { res: `${hw.display.width}×${hw.display.height}`, hz: hw.display.refreshHz })}
            {hw.vrr && ` · ${t(hw.vrr.on ? 'settings.vrrOn' : 'settings.vrrOff', { tech: hw.vrr.tech === 'gsync' ? 'G-Sync' : 'FreeSync' })}`}
          </li>
        )}
        {!detected.reasons.some((r) => r.key === 'hw.goal' || r.key === 'hw.goalClose') && <li>{t('settings.budget', { budget: detected.scores.budget })}</li>}
        {detected.detailPreset !== detected.preset && <li>{t('settings.detailCap', { preset: label(detected.detailPreset) })}</li>}
        {detected.hybrid && <li>{t('settings.hybrid')}</li>}
      </ul>
      {(detected.needsBenchmark || detected.scores.source === 'benchmark') && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line px-3 py-2 text-sm">
          <span className="text-xs text-muted">{measuring ? t('settings.benchmarking') : measureFailed ? t('settings.benchmarkFailed') : t('settings.benchmarkHint')}</span>
          <Button busy={measuring} onClick={() => void measure()}>
            {detected.scores.source === 'benchmark' ? t('settings.benchmarkAgain') : t('settings.benchmark')}
          </Button>
        </div>
      )}
      {applied && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line px-3 py-2 text-sm">
          <span>
            {applied.customized
              ? t('settings.customized', { shader: applied.shader })
              : t('settings.inUse', {
                  what: applied.enabled ? applied.shader : t('settings.shadersOff'),
                  preset: isGraphicsPreset(applied.preset) ? label(applied.preset) : applied.preset
                })}
          </span>
          {applied.pendingRestore ? (
            <span className="text-xs text-muted">{t('settings.restoreNext')}</span>
          ) : (
            <Button
              busy={busy}
              onClick={async () => {
                setBusy(true)
                const s = await attempt(() => window.mirai.invoke('graphics:restore'))
                if (s) onStatus(s)
                setBusy(false)
              }}
            >
              {t('settings.restore')}
            </Button>
          )}
        </div>
      )}
      <p className="mt-3 text-xs text-muted">{t('settings.graphicsNote')}</p>
    </Card>
  )
}

/**
 * Shaders do modpack: o nível de qualidade, os shaders com fotos do mesmo lugar para comparar, a recomendação geral e a
 * de cada um para este PC.
 */
export function Shaders() {
  const choice = useStore((s) => s.config?.graphicsTier ?? 'auto')
  const saveConfig = useStore((s) => s.saveConfig)
  const notify = useStore((s) => s.notify)
  const gameRunning = useStore((s) => s.game.running)
  const [status, setStatus] = useState<GraphicsStatus | null>(null)
  const [viewId, setViewId] = useState<string | null>(null)
  const [compareId, setCompareId] = useState(NO_SHADER)
  const [scene, setScene] = useState<Scene>('dia')
  const [busy, setBusy] = useState(false)
  const stage = useRef<HTMLDivElement>(null)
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

  const header = <PageHeader title={t('nav.shaders')} description={t('shaders.description')} />
  if (!status) {
    return (
      <div>
        {header}
        <p className="text-sm text-muted">{t('settings.analyzing')}</p>
      </div>
    )
  }
  if (!status.packHasGraphics) {
    return (
      <div>
        {header}
        <Card>
          <p className="text-sm text-muted">{t('settings.noPackGraphics')}</p>
        </Card>
      </div>
    )
  }

  const { shaders } = status
  const viewing = shaders.find((s) => s.id === (viewId ?? status.shader)) ?? shaders[0]
  const levelFor = (s: ShaderInfo): GraphicsPreset => (choice === 'auto' ? s.fit.level : choice)
  const general = shaders.find((s) => s.id === DEFAULT_SHADER)
  const generalLevel = general?.fit.level ?? status.detected?.preset ?? 'medio'
  const usingGeneral = choice === 'auto' && status.shader === DEFAULT_SHADER
  const inGame = status.applied
  const pickedInGame = inGame && inGame.customized && !inGame.pendingShader && inGame.shaderId !== status.shader

  const use = async (id: string): Promise<void> => {
    setBusy(true)
    const s = await attempt(() => window.mirai.invoke('shaders:select', { id }))
    if (s) {
      setStatus(s)
      notify('ok', t(gameRunning ? 'shaders.chosenRunning' : 'shaders.chosen', { shader: s.shaders.find((x) => x.id === id)?.name ?? id }))
    }
    setBusy(false)
  }
  const importFile = async (id: string, from: ShaderImport): Promise<void> => {
    setBusy(true)
    const s = await attempt(() => window.mirai.invoke('shaders:import', { id, from }))
    if (s) {
      setStatus(s)
      notify('ok', t('shaders.chosen', { shader: s.shaders.find((x) => x.id === id)?.name ?? id }))
    } else if (s === null && from === 'downloads') notify('info', t('shaders.notFound'))
    setBusy(false)
  }

  const side = (id: string): { name: string; image: string | null } => {
    const s = shaders.find((x) => x.id === id)
    return s ? { name: s.name, image: shaderImage(s.id, levelFor(s), scene) } : { name: t('shaders.none'), image: shaderImage(NO_SHADER, 'minimo', scene) }
  }

  return (
    <div className="space-y-5">
      {header}

      <section className="animate-rise flex flex-wrap items-center gap-4 rounded-2xl border border-accent/50 bg-gradient-to-r from-accent/25 via-accent/12 to-panel/60 p-5 backdrop-blur-md">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent text-white">
          <Icon name="star" className="h-6 w-6" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-muted">{t('shaders.generalTitle')}</p>
          <p className="text-base font-semibold">
            {generalLevel === 'minimo'
              ? t('shaders.generalOff')
              : t('shaders.general', { shader: general?.name ?? status.presets[generalLevel]?.shader ?? '', level: t(PRESET_KEY[generalLevel]) })}
          </p>
          <p className="mt-0.5 text-sm text-muted">
            {generalLevel === 'minimo' ? t('shaders.generalOffHint') : t('shaders.generalHint', { fps: fpsOf(general, generalLevel) ?? '60+' })}
          </p>
        </div>
        {usingGeneral && !pickedInGame ? (
          <Badge tone="ok">{t('shaders.usingRecommended')}</Badge>
        ) : (
          <Button
            variant="primary"
            busy={busy}
            onClick={async () => {
              setViewId(DEFAULT_SHADER)
              if (choice !== 'auto') await saveConfig({ graphicsTier: 'auto' })
              if (general) await use(DEFAULT_SHADER)
            }}
          >
            {t('shaders.useRecommended')}
          </Button>
        )}
      </section>

      {pickedInGame && (
        <Banner
          action={
            <Button busy={busy} onClick={() => void use(status.shader)}>
              {t('shaders.backTo', { shader: shaders.find((s) => s.id === status.shader)?.name ?? '' })}
            </Button>
          }
        >
          {t('shaders.pickedInGame', { shader: inGame.shader })}
        </Banner>
      )}

      <LevelPicker status={status} viewing={viewing} choice={choice} onChoose={(c) => void saveConfig({ graphicsTier: c })} />

      {viewing ? (
        <Card
          title={t('shaders.shaderTitle')}
          subtitle={t('shaders.shaderHint')}
          actions={
            <label className="flex items-center gap-2 text-xs text-muted">
              {t('shaders.compareWith')}
              <Select className="!w-52" value={compareId} onChange={(e) => setCompareId(e.target.value)}>
                <option value={NO_SHADER}>{t('shaders.none')}</option>
                {shaders
                  .filter((s) => shaderImage(s.id, levelFor(s), scene) !== null)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </Select>
            </label>
          }
        >
          <div ref={stage} className="grid scroll-m-4 gap-5 lg:grid-cols-[1fr_280px]">
            <ShaderStage left={side(compareId)} right={side(viewing.id)} scene={scene} onScene={setScene} />
            <ShaderPanel
              shader={viewing}
              status={status}
              level={levelFor(viewing)}
              busy={busy}
              onUse={() => void use(viewing.id)}
              onImport={(from) => void importFile(viewing.id, from)}
            />
          </div>
          <div className="mt-5 grid grid-cols-4 gap-3">
            {shaders.map((s) => (
              <ShaderCard
                key={s.id}
                shader={s}
                level={levelFor(s)}
                scene={scene}
                viewing={s.id === viewing.id}
                inUse={status.shader === s.id && !pickedInGame}
                onView={() => {
                  setViewId(s.id)
                  // Os cartões de baixo ficam longe da foto: ela volta para a tela.
                  stage.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
                }}
                t={t}
              />
            ))}
          </div>
          <p className="mt-4 text-xs text-muted">{t('shaders.fpsNote')}</p>
        </Card>
      ) : (
        <Card>
          <p className="text-sm text-muted">{t('shaders.oldPack')}</p>
        </Card>
      )}

      {status.fluidity && (
        <FluidityCard
          fluidity={status.fluidity}
          onChange={async (patch) => {
            await saveConfig({ fluidity: { ...status.fluidity!.config, ...patch } })
            const s = await attempt(() => window.mirai.invoke('graphics:status'))
            if (s) setStatus(s)
          }}
        />
      )}

      <Analysis status={status} onStatus={setStatus} />
    </div>
  )
}
