import { create } from 'zustand'
import type { CrashInfo } from '@shared/crash'
import type { DisplayNotice } from '@shared/display'
import type {
  AppConfig,
  AppInfo,
  ConfigPatch,
  DiscoveredHost,
  GameLogLine,
  GameState,
  InstanceView,
  JavaRuntimeInfo,
  PackCheckResult,
  PackSyncResult,
  ProgressEvent,
  SessionStatus,
  TaskKind,
  UpdateState
} from '@shared/types'
import { tNow } from './i18n'
import { sfx } from './sound'

export type Page = 'home' | 'play' | 'versions' | 'modpack' | 'customize' | 'shaders' | 'horizons' | 'session' | 'settings' | 'credits'
/** Subabas das Configurações. */
export type SettingsSection = 'memory' | 'hud' | 'playing' | 'interface' | 'advanced'

export interface Toast {
  id: number
  kind: 'ok' | 'error' | 'info'
  message: string
}

const MAX_LOG_LINES = 2000
/** Quanto a tela de abertura espera a checagem do modpack (a do launcher tem o prazo dela, no main). */
const STARTUP_PACK_WAIT_MS = 20_000
/** O modpack é conferido de novo no menu quando a última checagem passa disso (e ao voltar para a janela). */
const PACK_RECHECK_MS = 30 * 60 * 1000
/**
 * Intervalo mínimo entre leituras do monitor ao voltar para a janela. Curto com o G-Sync/FreeSync desligado: é quando o
 * jogador sai para ligar e volta esperando o launcher perceber.
 */
const DISPLAY_RECHECK_MS = { off: 5_000, other: 5 * 60 * 1000 }

interface State {
  ready: boolean
  page: Page
  /** Subaba aberta nas Configurações (null = a lista delas). */
  settingsSection: SettingsSection | null
  appInfo: AppInfo | null
  config: AppConfig | null
  instances: InstanceView[]
  java: JavaRuntimeInfo[]
  /** A lista de Java chega depois da tela liberada; antes disso, "nenhum Java" ainda não quer dizer nada. */
  javaReady: boolean
  game: GameState
  logs: GameLogLine[]
  tasks: Partial<Record<TaskKind, ProgressEvent>>
  peers: DiscoveredHost[]
  session: SessionStatus | null
  /** Última checagem do modpack que respondeu (continua valendo se a seguinte falhar). */
  packCheck: PackCheckResult | null
  /** A checagem mais recente do modpack não respondeu (sem internet, GitHub fora ou lento). */
  packCheckFailed: boolean
  packChecking: boolean
  packCheckedAt: number
  toasts: Toast[]
  /** Atualização do próprio launcher. */
  update: UpdateState | null
  /** A versão nova foi achada na abertura: a tela de atualização bloqueia até instalar. */
  updateBlocking: boolean
  /** O jogador escolheu seguir sem esperar a atualização da abertura. */
  updateSkipped: boolean
  skipUpdate: () => void
  /** "Continuar sem esperar" na tela de abertura: o menu abre e as checagens seguem em segundo plano. */
  continueStartup: () => void
  /** O modpack está sendo atualizado na abertura: a tela de atualização do pack fica na frente até terminar. */
  packStartup: boolean
  /** Aviso de G-Sync/FreeSync no menu; fica até o jogador fechar. */
  displayNotice: DisplayNotice | null
  /** Lê o monitor e ajusta o jogo. `force` ignora o intervalo entre leituras. */
  checkDisplay: (force?: boolean) => Promise<void>
  closeDisplayNotice: () => void
  /** O jogo fechou por causa de um erro: a janela que oferece mandar o relato. */
  crash: CrashInfo | null
  closeCrash: () => void

  setPage: (page: Page) => void
  setSettingsSection: (section: SettingsSection | null) => void
  init: () => Promise<void>
  notify: (kind: Toast['kind'], message: string) => void
  dismissToast: (id: number) => void
  clearLogs: () => void
  refreshConfig: () => Promise<void>
  refreshInstances: () => Promise<void>
  refreshJava: () => Promise<void>
  refreshSession: () => Promise<void>
  checkPackSilently: () => Promise<void>
  /** Confere o modpack no GitHub. null = não respondeu (dentro de timeoutMs, se dado). */
  checkPack: (opts?: { timeoutMs?: number }) => Promise<PackCheckResult | null>
  /** Instala/atualiza o modpack configurado e recarrega instâncias, config e verificação. */
  installPack: () => Promise<PackSyncResult | undefined>
  saveConfig: (patch: ConfigPatch) => Promise<boolean>
}

let toastId = 0
let initialized = false
/** Libera a tela de abertura ("Continuar sem esperar"). */
let releaseStartup: (() => void) | null = null
/** Checagem do modpack em andamento: quem pedir de novo espera a mesma. */
let packInFlight: Promise<PackCheckResult> | null = null
let displayNextCheck = 0
let displayChecking = false

function withTimeout<T>(promise: Promise<T>, ms?: number): Promise<T> {
  if (!ms) return promise
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms)
    promise.then(
      (v) => {
        clearTimeout(timer)
        resolve(v)
      },
      (e: unknown) => {
        clearTimeout(timer)
        reject(e instanceof Error ? e : new Error(String(e)))
      }
    )
  })
}

export const useStore = create<State>((set, get) => ({
  ready: false,
  page: 'home',
  settingsSection: null,
  appInfo: null,
  config: null,
  instances: [],
  java: [],
  javaReady: false,
  game: { running: false, instanceId: null, pid: null },
  logs: [],
  tasks: {},
  peers: [],
  session: null,
  packCheck: null,
  packCheckFailed: false,
  packChecking: false,
  packCheckedAt: 0,
  toasts: [],
  update: null,
  updateBlocking: false,
  updateSkipped: false,
  packStartup: false,
  displayNotice: null,
  crash: null,
  closeCrash: () => set({ crash: null }),

  checkDisplay: async (force) => {
    if (displayChecking || (!force && Date.now() < displayNextCheck)) return
    displayChecking = true
    try {
      const { notice, fpsChanged, vrr } = await window.mirai.invoke('display:check')
      displayNextCheck = Date.now() + (vrr === 'off' ? DISPLAY_RECHECK_MS.off : DISPLAY_RECHECK_MS.other)
      // Sem aviso novo, o que está aberto fica: só o X fecha. A exceção é o "desligado" depois que o jogador ligou.
      if (notice) set({ displayNotice: notice })
      else if (vrr === 'on' && get().displayNotice?.kind === 'off') set({ displayNotice: null })
      if (fpsChanged) get().notify('info', tNow('display.fpsChanged', fpsChanged))
    } catch {
      displayNextCheck = Date.now() + DISPLAY_RECHECK_MS.other // sem o ajuste o jogo abre igual
    } finally {
      displayChecking = false
    }
  },
  closeDisplayNotice: () => {
    const notice = get().displayNotice
    if (!notice) return
    set({ displayNotice: null })
    void window.mirai.invoke('display:dismiss', { id: notice.id }).catch(() => undefined)
  },

  skipUpdate: () => {
    set({ updateSkipped: true })
    void window.mirai.invoke('update:skip').catch(() => undefined)
    // O launcher novo fica para o aviso no menu (ou a próxima abertura); o modpack, conferido na abertura, ainda
    // é atualizado agora.
    void updatePackAtStartup()
  },

  continueStartup: () => {
    void window.mirai.invoke('update:skip').catch(() => undefined)
    releaseStartup?.()
  },

  setPage: (page) => set({ page, settingsSection: null }),
  setSettingsSection: (settingsSection) => set({ settingsSection }),

  notify: (kind, message) => {
    const id = ++toastId
    set((s) => ({ toasts: [...s.toasts, { id, kind, message }] }))
    if (kind === 'ok') sfx.success()
    else if (kind === 'error') sfx.error()
    setTimeout(() => get().dismissToast(id), kind === 'error' ? 9000 : 4000)
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  clearLogs: () => set({ logs: [] }),

  refreshConfig: async () => set({ config: await window.mirai.invoke('config:get') }),
  refreshInstances: async () => set({ instances: await window.mirai.invoke('instances:list') }),
  refreshJava: async () => set({ java: await window.mirai.invoke('java:list'), javaReady: true }),
  refreshSession: async () => set({ session: await window.mirai.invoke('session:status') }),

  checkPackSilently: async () => {
    await get().checkPack()
  },

  checkPack: async (opts) => {
    if (!get().config?.modpack.repo) {
      set({ packCheck: null, packCheckFailed: false })
      return null
    }
    let inFlight = packInFlight
    if (!inFlight) {
      set({ packChecking: true })
      const started = window.mirai.invoke('modpack:check')
      inFlight = packInFlight = started
      started.then(
        (packCheck) => set({ packCheck, packCheckFailed: false, packChecking: false, packCheckedAt: Date.now() }),
        // Offline ou repositório inacessível: fica a última resposta boa, e o menu avisa sem atrapalhar.
        () => set({ packCheckFailed: true, packChecking: false, packCheckedAt: Date.now() })
      )
      void started
        .finally(() => {
          if (packInFlight === started) packInFlight = null
        })
        .catch(() => undefined)
    }
    try {
      return await withTimeout(inFlight, opts?.timeoutMs)
    } catch {
      set({ packCheckFailed: true })
      return null
    }
  },

  installPack: async () => {
    const res = await attempt(() => window.mirai.invoke('modpack:sync'))
    if (res) {
      const parts = [tNow('pack.downloaded', { count: res.downloaded }), res.removed > 0 ? tNow('pack.removed', { count: res.removed }) : null].filter(Boolean)
      get().notify('ok', tNow('pack.ready', { version: res.version, parts: parts.join(', ') }))
    }
    await Promise.all([get().refreshInstances(), get().refreshConfig()])
    await get().checkPackSilently()
    return res
  },

  saveConfig: async (patch) => {
    try {
      set({ config: await window.mirai.invoke('config:set', patch) })
      return true
    } catch (err) {
      get().notify('error', err instanceof Error ? err.message : String(err))
      return false
    }
  },

  init: async () => {
    if (initialized) return
    initialized = true

    window.mirai.on('task:progress', (event) => {
      set((s) => ({ tasks: { ...s.tasks, [event.kind]: event } }))
      if (event.done) {
        void get().refreshInstances()
        void get().refreshJava()
        setTimeout(() => {
          set((s) => {
            const current = s.tasks[event.kind]
            if (!current?.done) return s
            const { [event.kind]: _removed, ...rest } = s.tasks
            return { tasks: rest }
          })
        }, 4000)
      }
    })
    window.mirai.on('game:log', (line) =>
      set((s) => ({ logs: s.logs.length >= MAX_LOG_LINES ? [...s.logs.slice(-MAX_LOG_LINES + 200), line] : [...s.logs, line] }))
    )
    window.mirai.on('game:state', (game) => set(game.running ? { game, crash: null } : { game }))
    window.mirai.on('game:crash', (crash) => {
      set({ crash })
      sfx.error()
    })
    window.mirai.on('session:peers', (peers) => set({ peers }))
    window.mirai.on('update:state', (update) => set({ update }))

    // Abertura: com a config na mão, a tela fica em "Procurando atualizações" enquanto confere, em paralelo, o
    // launcher (Releases do GitHub; prazo de 20 s no main, ver updater.ts) e o modpack (mesmo prazo aqui), cada um
    // com a sua linha de status. Launcher novo: a tela de atualização assume, instala e o instalador reabre o
    // launcher, que confere o modpack nessa abertura. Senão, modpack novo já instalado antes: atualiza ali mesmo,
    // antes do menu. "Continuar sem esperar" libera o menu na hora (as checagens seguem e viram avisos no menu).
    // A lista de Java ("java -version" em cada runtime) segue em segundo plano: não depende da internet.
    try {
      const [appInfo, config, instances, game] = await Promise.all([
        window.mirai.invoke('app:info'),
        window.mirai.invoke('config:get'),
        window.mirai.invoke('instances:list'),
        window.mirai.invoke('game:state')
      ])
      set({ appInfo, config, instances, game })
    } catch (err) {
      get().notify('error', tNow('app.startFailed', { error: err instanceof Error ? err.message : String(err) }))
      return
    }
    void get().refreshJava()

    const skipped = new Promise<'skip'>((resolve) => {
      releaseStartup = () => resolve('skip')
    })
    const checks = Promise.all([
      window.mirai
        .invoke('update:startup')
        .then((update) => set({ update }))
        .catch(() => undefined), // sem atualizador (desenvolvimento) ou falha: segue
      get().checkPack({ timeoutMs: STARTUP_PACK_WAIT_MS })
    ]).then(() => 'done' as const)
    const outcome = await Promise.race([checks, skipped])
    releaseStartup = null
    startPackRechecks()

    if (outcome === 'skip') {
      packStartupDone = true // quem pulou não fica preso na tela do modpack; o Jogar confere antes de abrir
      set({ ready: true, updateSkipped: true })
      return
    }
    const update = get().update
    const launcherUpdate = update !== null && (update.phase === 'downloading' || update.phase === 'installing')
    set({ ready: true, updateBlocking: launcherUpdate })
    if (!launcherUpdate) await updatePackAtStartup()
  }
}))

/** Confere o modpack de novo no menu: a cada 30 min e ao voltar para a janela depois disso. */
function startPackRechecks(): void {
  const maybe = (): void => {
    const s = useStore.getState()
    if (!s.config?.onboarded || !s.config.modpack.repo || s.packStartup) return
    if (s.tasks.modpack && !s.tasks.modpack.done) return
    if (Date.now() - s.packCheckedAt < PACK_RECHECK_MS) return
    void s.checkPack()
  }
  setInterval(maybe, 5 * 60 * 1000)
  window.addEventListener('focus', maybe)
}

let packStartupDone = false

/**
 * Modpack da abertura: se o pack já estava instalado e o GitHub tem versão nova (ou faltam arquivos), atualiza
 * antes de mostrar o menu. Primeira instalação fica com a tela de boas-vindas; com o jogo aberto, nada é tocado.
 */
async function updatePackAtStartup(): Promise<void> {
  if (packStartupDone) return
  packStartupDone = true
  const s = useStore.getState()
  const pack = s.packCheck
  if (!s.config?.onboarded || !pack?.updateAvailable || pack.installedVersion === null || s.game.running) return
  useStore.setState({ packStartup: true })
  try {
    await s.installPack() // erros viram toast; o botão Jogar tenta de novo
  } finally {
    useStore.setState({ packStartup: false })
  }
}

/** Executa uma ação do main mostrando erros como toast. Devolve undefined em caso de falha. */
export async function attempt<T>(fn: () => Promise<T>, successMessage?: string): Promise<T | undefined> {
  try {
    const result = await fn()
    if (successMessage) useStore.getState().notify('ok', successMessage)
    return result
  } catch (err) {
    useStore.getState().notify('error', err instanceof Error ? err.message : String(err))
    return undefined
  }
}
