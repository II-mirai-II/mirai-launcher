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

  skipUpdate: () => {
    set({ updateSkipped: true })
    void window.mirai.invoke('update:skip').catch(() => undefined)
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
  refreshJava: async () => set({ java: await window.mirai.invoke('java:list') }),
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
      const parts = [`${res.downloaded} baixado(s)`, res.removed > 0 ? `${res.removed} removido(s)` : null].filter(Boolean)
      get().notify('ok', `Modpack v${res.version} pronto: ${parts.join(', ')}.`)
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

    // Antes de liberar a tela: se houver launcher novo, a tela de atualização assume daqui.
    try {
      const update = await window.mirai.invoke('update:startup')
      set({ update, updateBlocking: update.phase === 'downloading' || update.phase === 'installing' })
    } catch {
      // sem atualizador (desenvolvimento) ou falha: segue normal
    }

    try {
      const [appInfo, config, instances, java, game] = await Promise.all([
        window.mirai.invoke('app:info'),
        window.mirai.invoke('config:get'),
        window.mirai.invoke('instances:list'),
        window.mirai.invoke('java:list'),
        window.mirai.invoke('game:state')
      ])
      set({ appInfo, config, instances, java, game, ready: true })
      void get().checkPackSilently()
    } catch (err) {
      get().notify('error', `Falha ao iniciar: ${err instanceof Error ? err.message : err}`)
    }
  }
}))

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
