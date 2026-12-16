import { create } from 'zustand'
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

export type Page = 'home' | 'play' | 'versions' | 'modpack' | 'customize' | 'session' | 'settings' | 'credits'

export interface Toast {
  id: number
  kind: 'ok' | 'error' | 'info'
  message: string
}

const MAX_LOG_LINES = 2000

interface State {
  ready: boolean
  page: Page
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
  packCheck: PackCheckResult | null
  toasts: Toast[]
  /** Atualização do próprio launcher. */
  update: UpdateState | null
  /** A versão nova foi achada na abertura: a tela de atualização bloqueia até instalar. */
  updateBlocking: boolean
  /** O jogador escolheu seguir sem esperar a atualização da abertura. */
  updateSkipped: boolean
  skipUpdate: () => void
  /** O modpack está sendo atualizado na abertura: a tela de atualização do pack fica na frente até terminar. */
  packStartup: boolean

  setPage: (page: Page) => void
  init: () => Promise<void>
  notify: (kind: Toast['kind'], message: string) => void
  dismissToast: (id: number) => void
  clearLogs: () => void
  refreshConfig: () => Promise<void>
  refreshInstances: () => Promise<void>
  refreshJava: () => Promise<void>
  refreshSession: () => Promise<void>
  checkPackSilently: () => Promise<void>
  /** Instala/atualiza o modpack configurado e recarrega instâncias, config e verificação. */
  installPack: () => Promise<PackSyncResult | undefined>
  saveConfig: (patch: ConfigPatch) => Promise<boolean>
}

let toastId = 0
let initialized = false

export const useStore = create<State>((set, get) => ({
  ready: false,
  page: 'home',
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
  toasts: [],
  update: null,
  updateBlocking: false,
  updateSkipped: false,
  packStartup: false,

  skipUpdate: () => {
    set({ updateSkipped: true })
    void window.mirai.invoke('update:skip').catch(() => undefined)
    // O launcher novo fica para quando fechar; o modpack, conferido na abertura, ainda é atualizado agora.
    void updatePackAtStartup()
  },

  setPage: (page) => set({ page }),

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
    const repo = get().config?.modpack.repo
    if (!repo) {
      set({ packCheck: null })
      return
    }
    try {
      set({ packCheck: await window.mirai.invoke('modpack:check') })
    } catch {
      set({ packCheck: null }) // offline ou repositório inacessível: não incomoda o usuário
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
    window.mirai.on('game:state', (game) => set({ game }))
    window.mirai.on('session:peers', (peers) => set({ peers }))
    window.mirai.on('update:state', (update) => set({ update }))

    // Abertura: com a config na mão, a tela fica em "Procurando atualizações" enquanto confere, em paralelo, o
    // launcher (Releases do GitHub, no máximo 10 s: ver updater.ts) e o modpack. Launcher novo: a tela de
    // atualização assume, instala e reabre, e o modpack é conferido na próxima abertura. Senão, modpack novo já
    // instalado antes: atualiza ali mesmo, antes do menu. A lista de Java ("java -version" em cada runtime) segue
    // em segundo plano: não depende da internet e não precisa segurar a tela.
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

    const [update] = await Promise.all([
      window.mirai.invoke('update:startup').catch(() => null), // sem atualizador (desenvolvimento) ou falha: segue
      get().checkPackSilently()
    ])
    const launcherUpdate = update !== null && (update.phase === 'downloading' || update.phase === 'installing')
    if (update) set({ update })
    set({ ready: true, updateBlocking: launcherUpdate })
    if (!launcherUpdate) await updatePackAtStartup()
  }
}))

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
